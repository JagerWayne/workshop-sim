import * as THREE from 'three';
import { LEN, SLICES, BAR_R, MIN_R, LATHE_TOOLS } from './config.js';
import { scene, mesh, metal, overlay, swapGeo, heatMaterial, paint, emitSparks } from './scene.js';
import { latheTarget } from './levels.js';
import { heatColor } from './scoring.js';

const SEGMENTS = 48;
// One ring per run of equal slices, not per slice. `slices` receives the slice each profile point came from.
// A run also ends where `key` changes (heatmap colour); radii closer than `step` are merged.
function barGeo(radii, { offset = 0, step = 0, key = () => 0, slices = [] } = {}) {
  const dz = LEN / SLICES, pts = [new THREE.Vector2(0, 0)];
  slices.push(0);
  for (let i = 0, from = 0; i < SLICES; i++) {
    if (i + 1 < SLICES && Math.abs(radii[i + 1] - radii[from]) <= step && key(i + 1) === key(from)) continue;
    pts.push(new THREE.Vector2(radii[from] + offset, from * dz), new THREE.Vector2(radii[from] + offset, (i + 1) * dz));
    slices.push(from, from);
    from = i + 1;
  }
  pts.push(new THREE.Vector2(0, LEN));
  slices.push(SLICES - 1);
  return new THREE.LatheGeometry(pts, SEGMENTS);
}

export class LatheEngine {
  radii = new Float32Array(SLICES);
  targetRadii = new Float32Array(SLICES);
  toolKey = 'rough';
  rpm = 800;
  // hooks: { toast(msg), sound(name), changed() }
  constructor(hooks) {
    this.hooks = hooks;
    this.group = new THREE.Group();
    this.group.position.x = -3.2;
    this.chuckGroup = new THREE.Group();
    const drum = mesh(new THREE.CylinderGeometry(1.75, 1.75, .6, 40), metal(0x475569), this.chuckGroup);
    drum.rotation.z = Math.PI / 2;
    drum.position.x = -.6;
    for (let k = 0; k < 3; k++) {
      const a = k * Math.PI * 2 / 3;
      const jaw = mesh(new THREE.BoxGeometry(.6, .45, .35), metal(0x94a3b8), this.chuckGroup);
      jaw.position.set(-.05, Math.cos(a) * 1.7, Math.sin(a) * 1.7);
      jaw.rotation.x = a;
    }
    this.stockPivot = new THREE.Group();
    this.stockMaterial = metal(0xcbd5e1, { flatShading: true });
    this.heat = heatMaterial();
    this.stockMesh = mesh(new THREE.BufferGeometry(), this.stockMaterial, this.stockPivot);
    this.targetMesh = overlay(this.stockPivot);
    this.stockMesh.rotation.z = this.targetMesh.rotation.z = -Math.PI / 2;
    this.carriage = new THREE.Group(); // origin = cutting tip
    this.insert = mesh(new THREE.BoxGeometry(1, .12, .3), metal(0xf59e0b), this.carriage);
    this.insert.position.z = .15;
    mesh(new THREE.BoxGeometry(.4, .35, 1.4), metal(0x334155), this.carriage).position.z = 1;
    this.group.add(this.chuckGroup, this.stockPivot, this.carriage);
    scene.add(this.group);
    this.selectTool('rough');
  }
  selectTool(k) {
    this.toolKey = k;
    this.insert.scale.x = LATHE_TOOLS[k].width;
    this.insert.material.color.set(LATHE_TOOLS[k].color);
  }
  load(level) {
    this.tolerance = level.tolerance;
    this.targetRadii = latheTarget(level);
    swapGeo(this.targetMesh, barGeo(this.targetRadii, { offset: .015, step: .02 }));
    this.reset();
  }
  reset() {
    this.radii.fill(BAR_R);
    this.toolZ = 7.5; this.toolX = 2;
    this.crashes = 0; this.crashed = false;
    this.showHeat(false);
  }
  showHeat(on) {
    this.heated = on;
    this.stockMesh.material = on ? this.heat : this.stockMaterial;
    this.dirty = true;
  }
  // Sweeps in small increments so a 1 mm step cannot jump over material.
  move(dz, dx) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dz), Math.abs(dx)) / .05));
    for (let s = 0; s < n; s++) {
      this.toolZ = Math.max(0, Math.min(LEN, this.toolZ + dz / n));
      this.toolX = Math.max(MIN_R, Math.min(2.2, this.toolX + dx / n));
      this.cut();
    }
  }
  crash(msg) {
    if (this.crashed) return; // one crash per contact, not one per frame
    this.crashed = true;
    this.crashes++;
    this.hooks.sound('crash');
    emitSparks(this.group.position.x + this.toolZ, 0, this.toolX, 20, 0xef4444);
    this.hooks.toast(`Crash ${this.crashes}: ${msg}. Pay is reduced; Reset Stock clears it.`);
  }
  cut() {
    const tool = LATHE_TOOLS[this.toolKey], half = tool.width / 2;
    let depth = 0, under = 0;
    for (let i = 0; i < SLICES; i++) {
      if (Math.abs((i + .5) * LEN / SLICES - this.toolZ) > half) continue;
      under = Math.max(under, this.radii[i]);
      if (this.toolX >= this.radii[i] - 1e-6) continue;
      depth = Math.max(depth, this.radii[i] - this.toolX);
    }
    if (this.toolX > under + .02) this.crashed = false; // clear of the stock
    if (!depth) return;
    if (this.rpm <= 50) return this.crash('tool hit stationary stock');
    if (depth > tool.maxDoc + 1e-6) return this.crash(`depth of cut ${depth.toFixed(2)} exceeds ${tool.maxDoc}`);
    for (let i = 0; i < SLICES; i++) {
      if (Math.abs((i + .5) * LEN / SLICES - this.toolZ) <= half && this.toolX < this.radii[i]) this.radii[i] = Math.max(MIN_R, this.toolX);
    }
    if (this.heated) this.showHeat(false);
    this.dirty = true;
    this.hooks.sound('cut');
    emitSparks(this.group.position.x + this.toolZ, 0, this.toolX, 3, 0xfbbf24);
  }
  rebuild() {
    const slices = [], color = i => heatColor(this.radii[i], this.targetRadii[i], this.tolerance);
    const geo = barGeo(this.radii, { slices, key: this.heated ? color : undefined });
    if (this.heated) paint(geo, v => color(slices[v % slices.length]));
    swapGeo(this.stockMesh, geo);
    this.dirty = false;
  }
  step(dt) {
    const spin = this.rpm / 60 * Math.PI * 2 * dt * .25; // slowed so the spin reads on screen
    this.stockPivot.rotation.x += spin;
    this.chuckGroup.rotation.x += spin;
    this.carriage.position.set(this.toolZ, 0, this.toolX);
    if (this.rpm > 50) this.cut(); // RPM may be raised while the tool sits inside the stock
    if (this.dirty) this.rebuild();
  }
}
