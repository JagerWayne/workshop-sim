// 3-axis mill and its G-code runner. Positions are G-code (x, y, z); toWorld is the only mapping to the scene.
import * as THREE from 'three';
import { RES, TOP, SAFE, MILL_TOOLS } from './config.js';
import { scene, mesh, metal, overlay, swapGeo, heatMaterial, paint, emitSparks } from './scene.js';
import { makeMove, cutHeights, cellPos } from './paths.js';
import { millTarget } from './levels.js';
import { heatColor } from './scoring.js';

// Seen from the default camera, +X is right and +Y is away from you, like a CNC top view.
export const toWorld = (p, lift = 0) => new THREE.Vector3(p.x, p.z + lift, -p.y);

const N = RES + 2; // one extra ring folds down to the table and forms the side walls
const cell = v => Math.max(0, Math.min(RES - 1, v - 1));
const vertexCell = v => (RES - 1 - cell(Math.floor(v / N))) * RES + cell(v % N); // grid rows run +y -> -y

function blockGeo() {
  const geo = new THREE.PlaneGeometry(1, 1, N - 1, N - 1), p = geo.attributes.position;
  for (let v = 0; v < p.count; v++) p.setXYZ(v, cellPos(cell(v % N)), 0, cellPos(cell(Math.floor(v / N))));
  return geo;
}
function setHeights(geo, heights, offset = 0) {
  const p = geo.attributes.position;
  for (let v = 0; v < p.count; v++) {
    const ix = v % N, iy = Math.floor(v / N), edge = !ix || !iy || ix === N - 1 || iy === N - 1;
    p.setY(v, edge ? 0 : heights[vertexCell(v)] + offset);
  }
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

export class CncMillEngine {
  heights = new Float32Array(RES * RES);
  targetHeights = new Float32Array(RES * RES);
  constructor(hooks) {
    this.hooks = hooks;
    this.group = new THREE.Group();
    this.stockMaterial = metal(0xcbd5e1, { flatShading: true });
    this.heat = heatMaterial();
    this.stockMesh = mesh(blockGeo(), this.stockMaterial, this.group);
    this.targetMesh = overlay(this.group);
    swapGeo(this.targetMesh, blockGeo());
    this.targetMesh.material.opacity = .07; // the fine grid makes a much denser wireframe than the lathe's
    mesh(new THREE.BoxGeometry(7, .2, 7), metal(0x334155), this.group).position.y = -.11;
    this.spindleGroup = new THREE.Group(); // origin = endmill tip
    this.bit = mesh(new THREE.CylinderGeometry(1, 1, 1, 24), metal(0x38bdf8), this.spindleGroup);
    this.bit.position.y = .5;
    mesh(new THREE.CylinderGeometry(.6, .45, 1.2, 24), metal(0x475569), this.spindleGroup).position.y = 1.6;
    this.path = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x4ade80 }));
    this.group.add(this.spindleGroup, this.path);
    scene.add(this.group);
    this.reset();
  }
  selectTool(id) {
    this.toolId = id;
    this.bit.scale.set(MILL_TOOLS[id].r, 1, MILL_TOOLS[id].r);
    this.bit.material.color.set(MILL_TOOLS[id].color);
  }
  moveTo(p) { this.pos = p; this.spindleGroup.position.copy(toWorld(p)); }
  load(level) {
    this.tolerance = level.tolerance;
    this.targetHeights = millTarget(level);
    setHeights(this.targetMesh.geometry, this.targetHeights, .015);
    this.reset();
  }
  reset() {
    this.heights.fill(TOP);
    this.spindleOn = false;
    this.crashes = 0;
    this.selectTool('T1');
    this.moveTo({ x: 0, y: 0, z: SAFE });
    this.showHeat(false);
  }
  showHeat(on) {
    this.heated = on;
    this.stockMesh.material = on ? this.heat : this.stockMaterial;
    if (on) paint(this.stockMesh.geometry, v => heatColor(this.heights[vertexCell(v)], this.targetHeights[vertexCell(v)], this.tolerance));
    this.dirty = true;
  }
  crash(msg) {
    this.crashes++;
    this.hooks.sound('crash');
    emitSparks(...toWorld(this.pos).toArray(), 20, 0xef4444);
    this.hooks.toast(`Crash ${this.crashes}: ${msg}. Pay is reduced; Reset Stock clears it.`);
  }
  step() {
    if (this.dirty) { setHeights(this.stockMesh.geometry, this.heights); this.dirty = false; }
  }
}

export class GCodeSimulator {
  program = [];
  constructor(mill) { this.mill = mill; this.rewind(); }
  rewind() { this.pc = 0; this.move = null; this.running = false; }
  drawPath() {
    let pos = { x: 0, y: 0, z: SAFE };
    const pts = [];
    for (const b of this.program) {
      if (b.x === undefined) continue;
      const move = makeMove(pos, b);
      if (!move) break;
      for (let s = 0; s <= 24; s++) pts.push(toWorld(move.at(s / 24), .08));
      pos = move.at(1);
    }
    swapGeo(this.mill.path, new THREE.BufferGeometry().setFromPoints(pts));
  }
  // Executes non-motion blocks; returns false at end of program or on an impossible arc.
  begin() {
    const b = this.program[this.pc], mill = this.mill;
    if (!b) { this.running = false; return false; }
    if (b.cmd[0] === 'T') mill.selectTool(b.cmd);
    else if (b.cmd === 'M03') mill.spindleOn = true;
    else if (b.cmd === 'M05') mill.spindleOn = false;
    else {
      const move = makeMove(mill.pos, b);
      if (!move) {
        this.running = false;
        mill.hooks.toast(`${b.cmd}: R ${b.r} cannot reach that point (needs a different X/Y and R of at least half the distance)`);
        return false;
      }
      this.move = { ...move, done: 0, rapid: b.cmd === 'G00', hit: false, speed: b.cmd === 'G00' ? 3.2 : 1.4 };
      return true;
    }
    this.pc++;
    return true;
  }
  // Cuts every 0.04 along the travelled stretch, so Step and Run remove the same material.
  advance(dist) {
    const m = this.move, mill = this.mill, end = Math.min(m.len, m.done + dist);
    const n = Math.max(1, Math.ceil((end - m.done) / .04));
    for (let s = 1; s <= n; s++) {
      mill.moveTo(m.at(m.len ? (m.done + (end - m.done) * s / n) / m.len : 1));
      const { x, y, z } = mill.pos, tool = MILL_TOOLS[mill.toolId];
      if (z >= TOP) continue;
      // probe on a copy first when the spindle is off, so a stopped cutter removes nothing
      const depth = cutHeights(mill.spindleOn ? mill.heights : mill.heights.slice(), x, y, z, tool.r);
      if (!depth) continue;
      if (mill.spindleOn) {
        mill.dirty = true;
        if (mill.heated) mill.showHeat(false);
        mill.hooks.sound('cut');
        emitSparks(...toWorld(mill.pos).toArray(), 1, 0xfbbf24);
      }
      const why = !mill.spindleOn ? 'spindle is off (add M03)' : m.rapid ? 'rapid (G00) through stock'
        : depth > tool.maxDoc + 1e-6 ? `${mill.toolId} depth of cut ${depth.toFixed(2)} exceeds ${tool.maxDoc}` : '';
      if (why && !m.hit) { m.hit = true; mill.crash(why); } // once per block
    }
    m.done = end;
    if (m.done >= m.len) { this.move = null; this.pc++; }
  }
  stepOnce() {
    this.running = false;
    if (!this.move && !this.begin()) return;
    if (this.move) this.advance(Infinity);
  }
  tick(dt) {
    if (!this.running) return;
    if (!this.move && !this.begin()) return;
    if (this.move) this.advance(this.move.speed * dt);
  }
}
