import * as THREE from 'three';
import { LEN, SLICES, BAR_R, MIN_R, LATHE_TOOLS, CHUCK_Z, CHUCK_R, KNURL_PRESS, KNURL_RPM, THREAD_RPM, THREAD_DEPTH, mm } from './config.js';
import { scene, mesh, metal, overlay, swapGeo, heatMaterial, paint, emitSparks } from './scene.js';
import { latheTarget } from './levels.js';
import { heatColor } from './scoring.js';

const DZ = LEN / SLICES;
const sliceZ = i => (i + .5) * DZ;
// slice indices whose centre lies within z ± half
const span = (z, half) => [Math.max(0, Math.ceil((z - half) / DZ - .5 - 1e-6)), Math.min(SLICES - 1, Math.floor((z + half) / DZ - .5 + 1e-6))];

// Surface of revolution from the slice data. Shoulders get doubled rings (hard edge); tapers share rings (smooth).
// Threaded slices are displaced by angle as well as z, which makes a true helix.
function barGeo(radii, { depth, pitch, offset = 0, segments = 96, key = () => 0, slices = [] } = {}) {
  const rows = [];
  const add = (z, i, r = radii[i] + offset) => {
    rows.push([z, r, depth?.[i] || 0, pitch?.[i] / 10 || 0]);
    slices.push(i);
  };
  const corner = (z, i, r) => { add(z, i, r); add(z, i, r); };
  corner(0, 0, 0);
  for (let i = 0, from = 0; i < SLICES; i++) {
    const threaded = depth?.[from] > 0;
    if (!threaded && i + 1 < SLICES && !(depth?.[i + 1] > 0) && Math.abs(radii[i + 1] - radii[from]) < 1e-4 && key(i + 1) === key(from)) continue;
    const hard = j => j < 0 || j >= SLICES || Math.abs(radii[j] - radii[from]) > .02 || key(j) !== key(from);
    if (threaded) {
      add(from * DZ, from);
      if (!(depth[i + 1] > 0) || Math.abs(radii[i + 1] - radii[i]) > 1e-4 || key(i + 1) !== key(i)) add((i + 1) * DZ, from);
    }
    else if (i === from && !hard(from - 1) && !hard(i + 1)) add(sliceZ(from), from);
    else { corner(from * DZ, from); corner((i + 1) * DZ, from); }
    from = i + 1;
  }
  corner(LEN, SLICES - 1, 0);

  const cols = segments + 1, pos = new Float32Array(rows.length * cols * 3), index = [];
  rows.forEach(([z, r, d, p], k) => {
    for (let s = 0; s < cols; s++) {
      const a = s / segments * Math.PI * 2;
      const rr = d && r ? r - d * Math.abs(2 * ((((z / p - s / segments) % 1) + 1) % 1) - 1) : r;
      pos.set([rr * Math.sin(a), z, rr * Math.cos(a)], (k * cols + s) * 3);
      if (k && s) {
        const c = k * cols + s, a0 = c - cols - 1;
        index.push(a0, c - 1, c - cols, c - 1, c, c - cols);
      }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

function knurlTexture() {
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), g = c.getContext('2d');
  g.fillStyle = '#cbd5e1'; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#1e293b'; g.lineWidth = 11;
  for (let x = -64; x <= 128; x += 32) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 64, 64); g.moveTo(x, 64); g.lineTo(x + 64, 0); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class LatheEngine {
  radii = new Float32Array(SLICES);
  targetRadii = new Float32Array(SLICES);
  pitch = new Float32Array(SLICES);       // thread pitch in mm, 0 = no thread
  threadDepth = new Float32Array(SLICES); // cm
  knurl = new Uint8Array(SLICES);
  toolKey = 'rough';
  rpm = 800;
  coolant = false;
  // hooks: { toast(msg), sound(name) }
  constructor(hooks) {
    this.hooks = hooks;
    this.group = new THREE.Group();
    this.group.position.x = -3.2;
    this.chuckGroup = new THREE.Group();
    const drum = mesh(new THREE.CylinderGeometry(1.75, 1.75, .6, 40), metal(0x475569), this.chuckGroup);
    drum.rotation.z = Math.PI / 2;
    drum.position.x = -1.1;
    for (let k = 0; k < 3; k++) {
      const a = k * Math.PI * 2 / 3;
      const jaw = mesh(new THREE.BoxGeometry(.6, .45, .35), metal(0x94a3b8), this.chuckGroup);
      jaw.position.set(CHUCK_Z - .3, Math.cos(a) * 1.7, Math.sin(a) * 1.7);
      jaw.rotation.x = a;
    }
    this.stockPivot = new THREE.Group();
    this.stockMaterial = metal(0xcbd5e1);
    this.heatMat = heatMaterial();
    this.knurlMat = new THREE.MeshStandardMaterial({ map: knurlTexture(), metalness: .4, roughness: .5 });
    const stub = mesh(new THREE.CylinderGeometry(BAR_R, BAR_R, .8, 96), this.stockMaterial, this.stockPivot);
    stub.rotation.z = Math.PI / 2;
    stub.position.x = -.4; // the gripped end; never cut
    this.stockMesh = mesh(new THREE.BufferGeometry(), this.stockMaterial, this.stockPivot);
    this.knurls = new THREE.Group();
    this.stockPivot.add(this.knurls);
    this.targetMesh = overlay(this.stockPivot);
    this.stockMesh.rotation.z = this.targetMesh.rotation.z = -Math.PI / 2;
    this.carriage = new THREE.Group(); // origin = cutting tip
    this.toolParts = new THREE.Group(); // swapped on tool change; anything else on the carriage stays
    this.carriage.add(this.toolParts);
    this.group.add(this.chuckGroup, this.stockPivot, this.carriage);
    scene.add(this.group);
    this.reset();
    this.buildTool();
  }
  // Mesh and collision use the same numbers from LATHE_TOOLS.
  buildTool() {
    const t = LATHE_TOOLS[this.toolKey];
    for (const m of [...this.toolParts.children]) { m.geometry.dispose(); m.material.dispose(); this.toolParts.remove(m); }
    const box = (w, h, from, to, color) => { mesh(new THREE.BoxGeometry(w, h, to - from), metal(color), this.toolParts).position.z = (from + to) / 2; };
    if (t.kind === 'knurl') {
      const wheel = mesh(new THREE.CylinderGeometry(.2, .2, t.width, 24), metal(t.color), this.toolParts);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.z = .2;
      box(.2, .2, .2, t.reach, 0x64748b);
    } else if (t.kind === 'thread') {
      const tip = mesh(new THREE.ConeGeometry(t.width / 2, .25, 4), metal(t.color), this.toolParts);
      tip.rotation.x = -Math.PI / 2;
      tip.position.z = .125;
      box(t.width, .14, .25, t.reach, 0x94a3b8);
    } else {
      const head = Math.min(.3, t.reach);
      box(t.width, .12, 0, head, t.color);
      if (t.reach > head) box(t.width * .9, .12, head, t.reach, 0x94a3b8); // parting blade, thinner than its insert
    }
    box(t.block, .35, t.reach, 2.6, 0x334155); // shank runs back into the tool post, which starts 1.75 behind the tip
    mesh(new THREE.CylinderGeometry(.05, .08, .6, 8), metal(0x2563eb), this.toolParts).position.set(0, .55, .45); // coolant nozzle
  }
  selectTool(k) {
    this.stopCycle();
    const old = this.toolKey;
    this.toolKey = k;
    const t = LATHE_TOOLS[k];
    if (this.overlaps(t, this.toolZ, this.toolX)) {
      this.toolKey = old;
      this.hooks.toast('Back the tool away from the part before changing tools.');
      return false;
    }
    this.buildTool();
    return true;
  }
  hitsChuck(t, z, x) {
    return (z - t.width / 2 < CHUCK_Z && x < CHUCK_R) || (z - t.block / 2 < CHUCK_Z && x + t.reach < CHUCK_R);
  }
  overlaps(t, z, x) {
    const under = (half, reach) => {
      const [lo, hi] = span(z, half);
      for (let i = lo; i <= hi; i++) if (this.radii[i] > x + reach + 1e-6) return true;
      return false;
    };
    return this.hitsChuck(t, z, x) || under(t.width / 2, 0) || under(t.block / 2, t.reach);
  }
  load(level) {
    this.tolerance = level.tolerance;
    this.targetRadii = latheTarget(level);
    swapGeo(this.targetMesh, barGeo(this.targetRadii, { offset: .015, segments: 40 }));
    this.reset();
  }
  reset() {
    this.radii.fill(BAR_R);
    this.pitch.fill(0); this.threadDepth.fill(0); this.knurl.fill(0);
    this.toolZ = 7.5; this.toolX = 2;
    this.crashes = 0; this.crashed = false;
    this.heat = 0; this.idle = 0;
    this.stopZ = 0; this.feed = null; this.cycle = null;
    this.showHeat(false);
  }
  showHeat(on) {
    this.heated = on;
    this.stockMesh.material = on ? this.heatMat : this.stockMaterial;
    this.dirty = true;
  }
  crash(msg) {
    if (this.crashed) return; // one crash per contact, not one per substep
    this.crashed = true;
    this.crashes++;
    this.hooks.sound('crash');
    emitSparks(this.group.position.x + this.toolZ, 0, this.toolX, 20, 0xef4444);
    this.hooks.toast(`Crash ${this.crashes}: ${msg}. Pay is reduced; Reset Stock clears it.`);
  }
  // Why the tool may not be at (z, x), or null. A blocked move never happens, so the tool cannot clip the part.
  blocker(z, x) {
    const t = LATHE_TOOLS[this.toolKey];
    if (this.hitsChuck(t, z, x)) return { why: 'tool hit the chuck' };
    let depth = 0;
    const [lo, hi] = span(z, t.width / 2);
    for (let i = lo; i <= hi; i++) depth = Math.max(depth, this.radii[i] - x);
    const [blo, bhi] = span(z, t.block / 2);
    for (let i = blo; i <= bhi; i++) if (this.radii[i] > x + t.reach + 1e-6) return { why: 'tool holder hit the part' };
    if (depth <= 1e-6 || (z === this.toolZ && x > this.toolX)) return { depth: 0 };
    const why = t.kind === 'thread' ? 'the threading tool only cuts with the Thread cycle'
      : this.rpm <= 50 ? 'tool hit stationary stock'
      : t.kind === 'knurl' && depth > KNURL_PRESS + 1e-6 ? `knurl pressed more than ${mm(KNURL_PRESS)} mm`
      : t.kind === 'knurl' && this.rpm > KNURL_RPM ? `knurling needs ${KNURL_RPM} RPM or less`
      : t.kind !== 'knurl' && depth > t.maxDoc + 1e-6 ? `depth of cut ${mm(depth)} mm exceeds ${mm(t.maxDoc)} mm`
      : '';
    return why ? { why } : { depth };
  }
  // Sweeps in small substeps. Returns false if something stopped the tool short.
  move(dz, dx) {
    const t = LATHE_TOOLS[this.toolKey];
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dz), Math.abs(dx)) / .02));
    for (let s = 0; s < n; s++) {
      const z = Math.max(-.5, Math.min(LEN + .6, this.toolZ + dz / n));
      const x = Math.max(MIN_R, Math.min(2.2, this.toolX + dx / n));
      const hit = this.blocker(z, x);
      if (hit.why) { this.crash(hit.why); return false; }
      const dist = Math.hypot(z - this.toolZ, x - this.toolX);
      this.toolZ = z; this.toolX = x;
      const marked = t.kind === 'knurl' && this.rpm > 50 && this.press(x);
      if (hit.depth && t.kind !== 'knurl') this.cut(x, t, hit.depth, dist);
      if (dx > 0 || (!hit.depth && !marked)) this.crashed = false;
    }
    return true;
  }
  press(x) {
    const [lo, hi] = span(this.toolZ, LATHE_TOOLS.knurl.width / 2);
    let touched = false;
    for (let i = lo; i <= hi; i++) {
      if (this.radii[i] < x - 1e-6 || this.rpm > KNURL_RPM) continue;
      touched = true;
      if (!this.knurl[i]) { if (this.heated) this.showHeat(false); this.knurl[i] = 1; this.dirty = true; }
    }
    return touched;
  }
  cut(x, t, depth, dist) {
    const [lo, hi] = span(this.toolZ, t.width / 2);
    for (let i = lo; i <= hi; i++) {
      if (this.radii[i] <= x) continue;
      this.radii[i] = x;
      this.pitch[i] = this.threadDepth[i] = this.knurl[i] = 0;
    }
    if (this.heated) this.showHeat(false);
    this.dirty = true;
    this.idle = 0;
    this.heat += dist * (this.rpm / 1000) * (.2 + depth / t.maxDoc) * (this.coolant ? .03 : .12);
    this.hooks.sound('cut');
    emitSparks(this.group.position.x + this.toolZ, 0, this.toolX, this.coolant ? 1 : 3, 0xfbbf24);
    if (this.heat >= 1) {
      this.heat = .6;
      this.crashed = false;
      this.feed = null;
      this.crash('tool overheated. Turn coolant on, or slow down');
    }
  }

  /* ---------- power feed and threading ---------- */
  stopCycle() {
    if (this.cycle) this.toolX = this.cycle.x0;
    this.cycle = this.feed = null;
  }
  // rate in mm per revolution; runs from the current Z to stopZ
  startFeed(rate) {
    this.stopCycle();
    if (this.rpm <= 50) return this.hooks.toast('Start the spindle before engaging the feed.');
    if (Math.abs(this.stopZ - this.toolZ) < .001) return this.hooks.toast('Move away from the stop position first.');
    this.feed = { rate };
  }
  startThread(pitch) {
    this.stopCycle();
    const no = msg => this.hooks.toast(msg);
    if (this.toolKey !== 'thread') return no('Select the threading tool first.');
    if (this.rpm <= 50 || this.rpm > THREAD_RPM) return no(`Thread at 100 to ${THREAD_RPM} RPM.`);
    const z0 = this.stopZ, z1 = this.toolZ;
    if (z1 <= z0 + .1) return no('Set the stop nearer the chuck, then move to the start of the thread.');
    if (z0 - LATHE_TOOLS.thread.block / 2 < CHUCK_Z) return no('The stop is too close to the chuck.');
    const half = LATHE_TOOLS.thread.width / 2, [lo, hi] = [span(z0, half)[0], span(z1, half)[1]];
    let min = 9, max = 0;
    for (let i = lo; i <= hi; i++) { min = Math.min(min, this.radii[i]); max = Math.max(max, this.radii[i]); }
    if (max - min > .01) return no('Turn one constant diameter between the start and the stop first.');
    if (this.toolX < max) return no('Back the tool out to the part surface or further before threading.');
    this.cycle = { z0, z1, x0: this.toolX, major: max, pitch, full: THREAD_DEPTH * pitch / 10, pass: 1, cutting: true };
    this.toolX = max;
  }
  runThread(dt) {
    const c = this.cycle;
    const depth = c.full * Math.sqrt(c.pass / 5); // five passes of roughly equal chip area
    if (!c.cutting) { // retract and rapid back
      this.toolX = c.x0 + .1;
      this.toolZ = Math.min(c.z1, this.toolZ + 8 * dt);
      if (this.toolZ >= c.z1) c.cutting = true;
      return;
    }
    const from = this.toolZ, to = Math.max(c.z0, from - c.pitch / 10 * this.rpm / 60 * dt); // lead screw: one pitch per rev
    this.toolZ = to;
    this.toolX = c.major - depth;
    const lo = Math.max(0, Math.ceil(to / DZ - .5)), hi = Math.min(SLICES - 1, Math.floor(from / DZ));
    for (let i = lo; i <= hi; i++) {
      this.threadDepth[i] = this.pitch[i] === c.pitch ? Math.max(this.threadDepth[i], depth) : depth;
      this.pitch[i] = c.pitch;
      this.knurl[i] = 0;
    }
    if (hi >= lo) {
      if (this.heated) this.showHeat(false);
      this.dirty = true;
      this.hooks.sound('cut');
      emitSparks(this.group.position.x + to, 0, this.toolX, 2, 0xfbbf24);
    }
    if (to > c.z0) return;
    if (++c.pass > 5) {
      this.hooks.toast(`Thread cut: ${c.pitch} mm pitch.`);
      this.toolZ = c.z1;
      this.stopCycle();
    } else c.cutting = false;
  }
  // share of the slices in [z0, z1] that carry the feature
  has(f) {
    const [lo, hi] = [Math.ceil(f.z0 / DZ), Math.floor(f.z1 / DZ) - 1];
    let ok = 0;
    for (let i = lo; i <= hi; i++) {
      if (Math.abs(this.radii[i] - this.targetRadii[i]) > this.tolerance) continue;
      ok += f.type === 'knurl' ? this.knurl[i] : this.pitch[i] === f.pitch && this.threadDepth[i] >= THREAD_DEPTH * f.pitch / 10 * .98;
    }
    return ok / (hi - lo + 1) >= .9;
  }
  // what the measuring tools touch
  surface(z) {
    if (z < 0 || z > LEN) return { r: 0, depth: 0, pitch: 0 };
    const i = Math.min(SLICES - 1, Math.floor(z / DZ));
    return { r: this.radii[i], depth: this.threadDepth[i], pitch: this.pitch[i] };
  }

  rebuild() {
    const slices = [], color = i => heatColor(this.radii[i], this.targetRadii[i], this.tolerance);
    const geo = barGeo(this.radii, { depth: this.threadDepth, pitch: this.pitch, slices, key: this.heated ? color : undefined });
    if (this.heated) paint(geo, v => color(slices[Math.floor(v / 97)]));
    swapGeo(this.stockMesh, geo);
    for (const m of [...this.knurls.children]) { m.geometry.dispose(); this.knurls.remove(m); }
    for (let i = 0, from = -1; !this.heated && i <= SLICES; i++) {
      const same = i < SLICES && this.knurl[i] && from >= 0 && Math.abs(this.radii[i] - this.radii[from]) < .005;
      if (from >= 0 && !same) {
        const r = this.radii[from] + .006, len = (i - from) * DZ;
        const g = new THREE.CylinderGeometry(r, r, len, 96, 1, true), uv = g.attributes.uv;
        for (let v = 0; v < uv.count; v++) uv.setXY(v, uv.getX(v) * Math.round(r * 2 * Math.PI / .28), uv.getY(v) * len / .28);
        const m = mesh(g, this.knurlMat, this.knurls);
        m.rotation.z = -Math.PI / 2;
        m.position.x = from * DZ + len / 2;
        from = -1;
      }
      if (from < 0 && i < SLICES && this.knurl[i]) from = i;
    }
    this.dirty = false;
  }
  step(dt) {
    const spin = this.rpm / 60 * Math.PI * 2 * dt * .25; // slowed so the spin reads on screen
    this.stockPivot.rotation.x += spin;
    this.chuckGroup.rotation.x += spin;
    if (this.cycle) this.rpm > 50 ? this.runThread(dt) : this.stopCycle();
    if (this.feed) {
      const t = LATHE_TOOLS[this.toolKey], jaws = this.toolX + t.reach < CHUCK_R ? Math.max(t.width, t.block) : t.width;
      const stop = Math.max(this.stopZ, this.toolX < CHUCK_R ? CHUCK_Z + jaws / 2 : -.5);
      const left = stop - this.toolZ, travel = this.feed.rate / 10 * this.rpm / 60 * dt;
      const ok = this.move(Math.sign(left) * Math.min(Math.abs(left), travel), 0);
      if (!ok || this.rpm <= 50 || Math.abs(stop - this.toolZ) < 1e-4) this.feed = null;
    }
    this.idle += dt;
    if (this.idle > .4) this.heat = Math.max(0, this.heat - dt * (this.coolant ? .6 : .2));
    this.carriage.position.set(this.toolZ, 0, this.toolX);
    if (this.coolant && this.rpm > 50) emitSparks(this.group.position.x + this.toolZ, .3, this.toolX + .15, 1, 0x60a5fa);
    if (this.dirty) this.rebuild();
  }
}
