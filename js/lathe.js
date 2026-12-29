import { paintMaterial, rectRadius } from './modelimport.js';
import * as THREE from 'three';
import { LEN, SLICES, BAR_R, K, DZ, setStock, tailSupport, CENTRE_R, LATHE_TOOLS, CHUCK_Z, CHUCK_BODY_R, CHUCK_JAW_R, CHUCK_OFF_R, KNURL_PRESS, KNURL_RPM, KNURL_DESIGNS, KNURL_PITCHES, THREAD_RPM, THREAD_DEPTH, POST, ANGLE_MAX, mm, setToolSize, sizeOf } from './config.js';
import { scene, mesh, metal, overlay, swapGeo, heatMaterial, paint, emitSparks } from './scene.js';
import { latheTarget, latheBoreTarget } from './levels.js';
import { heatColor } from './scoring.js';
import { createStock } from './stockshape.js';
import { woodMaterial, setWood } from './wood.js';
import { createChuck } from './chuck.js';
import { createFinish, finishMaterial, GRITS, markFor, COATS } from './finish.js';
import { carve, feedLimit, drillTip, drillState, setDrillState, restOnSurface, HAND_TOOLS, WALL_MIN } from './handtools.js';
import { drillCheck, drillCut, drillCutting, boreCheck, boreCut, topOf } from './holes.js';
import { buildLatheTool } from './lathemodels.js';
import { shellGeometry } from './hollow.js';
import { DATA, plain } from './data.js';
import { setMaterials, materialFor, materialOf, isMaterial, rpmCap as materialRpmCap, surfaceRoughness, chatter as ringing, addWear, loadFactor, wearOf, newWear } from './realism.js';

const JAW_OPEN = .1; // view cm a loose jaw stands off the stock (its screw at 0)
// Tool kinds: outside (turning, facing, threads, knurls), drill (on the axis, from the free end) and boring (in the bore).
const kindOf = t => (t.kind === 'drill' || t.kind === 'boring' ? t.kind : 'outside');
const isInside = t => kindOf(t) !== 'outside';

// Wood stock: a turning wood runs at lower speed, loads the tool far less, heats little and throws no sparks.
// The numbers of each stock material (steel, wood, aluminium, brass) come from data/materials.json through realism.js.
export const WOOD = plain(DATA.materials.wood); // data/materials.json: wood grain look (tone, seed); its speed, load and heat are in stock
setMaterials(DATA.materials.stock, DATA.materials.wood);

// Undo and save (snapshot/restore below). Every engine field is either saved here or listed in ENGINE_UNSAVED with the
// reason; selftest.js fails on a field in neither list, so a new field cannot silently miss undo.
export const ENGINE_SAVED = ['radii', 'bore', 'pitch', 'threadDepth', 'knurl', 'finish', 'bar', 'toolKey', 'angle', 'toolZ', 'toolX',
  'offsetCm', 'off', 'offDir', 'indexed', 'indexRad', 'clamp', 'chuckAxis', 'jawN', 'barGroup', 'center', 'parted', 'shaped',
  'touched', 'heat', 'free', 'material', 'wear', 'steady', 'faceplate'];
const SCENE = 'drawn by the engine: rebuilt from the saved numbers';
export const ENGINE_UNSAVED = {
  targetRadii: 'the order\'s target, set by load()', targetBore: 'the order\'s bore target, set by load()', tolerance: 'the order\'s tolerance, set by load()',
  section: 'stock identity, set by setStock()', model: 'stock identity, set by setStock()', paint: 'stock identity, set by setStock()',
  paintMat: 'stock identity, set by setStock()', supported: 'stock identity, set by setStock()', long: 'stock identity, set by setStock()',
  knurlDesign: 'the wheel\'s setting, not a cut', knurlPitch: 'the wheel\'s setting, not a cut',
  rpm: 'the spindle is a machine setting, not a cut', coolant: 'a machine setting, not a cut', stopZ: 'the feed stop, a setting',
  crashes: 'kept on purpose: undo never erases the pay penalty (the save record keeps it)', crashed: 'the crash flag, reset by each move',
  strain: 'a reading that decays', idle: 'a timer', buildWait: 'a timer for rebuilds', dirty: 'a redraw flag (restore sets it)',
  ring: 'the chatter of the last cut: a reading, set again by each cut',
  heated: 'the heat map, turned off by restore', cutaway: 'the see-inside view, a view setting',
  offcut: 'the cut-off piece: undo asks first, then drops it', cycle: 'stopped before a restore', feed: 'stopped before a restore',
  shape: 'the tool outline, built by buildTool()', faces: 'the jaw faces, built by updateJaws()', liner: SCENE, fin: SCENE, metalMats: SCENE,
  woodStub: SCENE, woodStock: SCENE, stockMaterial: SCENE, heatMat: SCENE, linerMat: SCENE, knurlMats: SCENE,
  group: SCENE, chuckGroup: 'spin and jaws: the spin is visual, the jaws follow the saved clamp', stockScale: SCENE, stockPivot: 'spin, a visual turn',
  stub: SCENE, stockMesh: SCENE, knurls: SCENE, targetMesh: SCENE, carriage: SCENE, toolParts: SCENE, chuck: 'the chuck model, set by setChuck()',
  hooks: 'the callbacks from the app',
  steadyMesh: SCENE, plateMesh: SCENE,
};

// Engine values are real cm. The machine is drawn at native size, so the stock is drawn at 1/K and every
// position handed to the view is divided by K (see view() below). Collision outlines are native x K.
const sliceZ = i => (i + .5) * DZ;
// slice indices whose centre lies within z ± half
const span = (z, half) => [Math.max(0, Math.ceil((z - half) / DZ - .5 - 1e-6)), Math.min(SLICES - 1, Math.floor((z + half) / DZ - .5 + 1e-6))];

// Tool outlines are convex polygons of [axial, radial] offsets from the tip, turned by the holder angle.
const rect = (half, from, to) => [[-half, from], [half, from], [half, to], [-half, to]];
const edgeOf = t => t.edge || rect(t.width / 2, 0, t.reach);
// smallest other coordinate of the polygon over the part where coordinate `a` is at most `lim`
function lowest(poly, a, lim) {
  let m = Infinity;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    if (p[a] < lim) m = Math.min(m, p[1 - a]);
    if ((p[a] < lim) !== (q[a] < lim)) m = Math.min(m, p[1 - a] + (q[1 - a] - p[1 - a]) * (lim - p[a]) / (q[a] - p[a]));
  });
  return m;
}
// lowest radial point of the polygon in the axial column dz
function column(poly, dz) {
  let m = Infinity;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], run = q[0] - p[0];
    if (Math.abs(p[0] - dz) <= DZ / 2) m = Math.min(m, p[1]); // a sharp corner inside this slice still cuts it
    if (dz < Math.min(p[0], q[0]) - 1e-6 || dz > Math.max(p[0], q[0]) + 1e-6) return;
    m = Math.min(m, Math.abs(run) < 1e-9 ? Math.min(p[1], q[1]) : p[1] + (q[1] - p[1]) * Math.max(0, Math.min(1, (dz - p[0]) / run)));
  });
  return m;
}
// the faces past height y along the axis: with a zero-radius gap there, that is the whole cut-off piece
const beyondOf = (g, y) => solidOnly(g, i => g.attributes.position.getY(i) > y);
// Drops the faces lying wholly on the axis (where a parted piece used to be) and the points only they used.
function solidOnly(g, keep = () => true) {
  const p = g.attributes.position, index = g.index?.array ?? Uint32Array.from({ length: p.count }, (_, i) => i);
  const onAxis = i => Math.hypot(p.getX(i), p.getZ(i)) < 1e-3;
  const id = new Int32Array(p.count).fill(-1), used = [], kept = [];
  for (let t = 0; t < index.length; t += 3) {
    const tri = [index[t], index[t + 1], index[t + 2]];
    if (!tri.every(keep) || (tri.every(onAxis) && tri.some(i => p.getY(i) > 1e-3))) continue;
    for (const i of tri) { if (id[i] < 0) { id[i] = used.length; used.push(i); } kept.push(id[i]); }
  }
  if (kept.length === index.length) return g;
  for (const [name, a] of Object.entries(g.attributes)) {
    const out = new a.array.constructor(used.length * a.itemSize);
    used.forEach((v, k) => out.set(a.array.subarray(v * a.itemSize, (v + 1) * a.itemSize), k * a.itemSize));
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize, a.normalized));
  }
  g.setIndex(new THREE.BufferAttribute(Uint32Array.from(kept), 1));
  return g;
}
function shapeOf(t, degrees) {
  const c = Math.cos(degrees * Math.PI / 180), s = Math.sin(degrees * Math.PI / 180);
  const turn = poly => poly.map(([z, x]) => [(z * c + x * s) * K, (x * c - z * s) * K]); // real cm = native x K
  const polys = [turn(edgeOf(t)), turn(rect(t.block / 2, t.reach, 2.6)), turn(rect(.6, POST - .6, POST + .6))];
  const shift = -Math.min(...polys[0].map(v => v[1])); // the lowest point of the edge stays at the X reading
  const [edge, ...holders] = polys.map(poly => poly.map(([z, x]) => [z, x + shift]));
  return { edge, holders, shift };
}
// slices under a polygon standing at z, with the radial offset of its underside at each
function* under(poly, z) {
  const zs = poly.map(v => v[0]), lo = z + Math.min(...zs), hi = z + Math.max(...zs);
  const [from, to] = span((lo + hi) / 2, (hi - lo) / 2);
  for (let i = from; i <= to; i++) yield [i, column(poly, Math.max(Math.min(...zs), Math.min(Math.max(...zs), sliceZ(i) - z)))];
}

// Surface of revolution from the slice data. Shoulders get doubled rings (hard edge); tapers share rings (smooth).
// Threaded slices are displaced by angle as well as z, which makes a true helix.
// knurl teeth for exports, cm deep. Each slice stores 0 (none) or a code for its design and pitch (see knurlCode).
// On screen the knurl is only a texture (knurlTexture), scaled from the same pitch.
const KNURL_DEPTH = .025;
const tri = t => Math.abs(2 * (t - Math.floor(t)) - 1);
const knurlCode = (design, pitch) => {
  const d = KNURL_DESIGNS.findIndex(x => x.id === design), p = KNURL_PITCHES.indexOf(pitch);
  return d < 0 || p < 0 ? 0 : 1 + d * KNURL_PITCHES.length + p;
};
const knurlSpec = code => { // { design, pitch in cm } or null
  if (!code) return null;
  const c = code - 1, n = KNURL_PITCHES.length;
  return { design: KNURL_DESIGNS[Math.floor(c / n)].id, pitch: KNURL_PITCHES[c % n] / 10 };
};
// groove depth 0..1 at y = along the bar in pitches, x = round the bar in teeth (both spirals for the diamond)
const knurlProfile = (design, y, x) => {
  if (design === 'straight') return tri(x);
  if (design === 'left') return tri(y + x);
  if (design === 'right') return tri(y - x);
  return Math.max(tri(y + x), tri(y - x));
};

function barGeo(radii, { depth, pitch, knurl, offset = 0, segments = 96, key = () => 0, slices = [] } = {}) {
  const rows = [];
  const add = (z, i, r = radii[i] + offset) => {
    const kn = knurlSpec(knurl?.[i]), teeth = kn && !depth?.[i] ? Math.round(2 * Math.PI * r / kn.pitch) : 0; // teeth round the bar
    rows.push([z, r, depth?.[i] || 0, pitch?.[i] / 10 || 0, teeth, kn]);
    slices.push(i);
  };
  const corner = (z, i, r) => { add(z, i, r); add(z, i, r); };
  corner(0, 0, 0);
  for (let i = 0, from = 0; i < SLICES; i++) {
    const threaded = depth?.[from] > 0;
    if (knurl?.[from] && !threaded) { // a knurl run: a row every eighth of a pitch so the teeth are real, then on to its end
      let end = from;
      while (end + 1 < SLICES && knurl[end + 1] === knurl[from] && Math.abs(radii[end + 1] - radii[from]) < 1e-4) end++;
      const step = knurlSpec(knurl[from]).pitch / 8;
      for (let z = from * DZ; z < (end + 1) * DZ - 1e-9; z += step) add(z, from);
      add((end + 1) * DZ, from);
      i = end; from = end + 1;
      continue;
    }
    if (!threaded && i + 1 < SLICES && knurl?.[i + 1] === knurl?.[from] && !(depth?.[i + 1] > 0) && Math.abs(radii[i + 1] - radii[from]) < 1e-4 && key(i + 1) === key(from)) continue;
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

  // typed arrays and precomputed angles: a long bar has thousands of rows, so no allocation per vertex
  const cols = segments + 1, pos = new Float32Array(rows.length * cols * 3);
  const index = new Uint32Array(6 * segments * Math.max(0, rows.length - 1));
  const sinA = Float64Array.from({ length: cols }, (_, s) => Math.sin(s / segments * Math.PI * 2));
  const cosA = Float64Array.from({ length: cols }, (_, s) => Math.cos(s / segments * Math.PI * 2));
  let t = 0;
  rows.forEach(([z, r, d, p, teeth, kn], k) => {
    for (let s = 0; s < cols; s++) {
      const rr = !r ? r : d ? r - d * tri(z / p - s / segments) : teeth ? r - KNURL_DEPTH * knurlProfile(kn.design, z / kn.pitch, s / segments * teeth) : r;
      const o = (k * cols + s) * 3;
      pos[o] = rr * sinA[s]; pos[o + 1] = z; pos[o + 2] = rr * cosA[s];
      if (k && s) {
        const c = k * cols + s, a0 = c - cols - 1;
        index[t++] = a0; index[t++] = c - cols; index[t++] = c - 1; // anticlockwise seen from outside
        index[t++] = c - 1; index[t++] = c - cols; index[t++] = c;
      }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeVertexNormals();
  return geo;
}

// one tile of the knurl look on screen, repeated over the bar: the grooves of each design
function knurlTexture(design, fill = "#cbd5e1") {
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), g = c.getContext('2d');
  g.fillStyle = fill; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#1e293b'; g.lineWidth = 11;
  g.beginPath();
  if (design === 'straight') { g.moveTo(32, 0); g.lineTo(32, 64); } // along the bar
  else for (let x = -64; x <= 128; x += 32) {
    if (design !== 'right') { g.moveTo(x, 0); g.lineTo(x + 64, 64); }
    if (design !== 'left') { g.moveTo(x, 64); g.lineTo(x + 64, 0); }
  }
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// steady rest and bowl blank numbers: machines.json lathe.steady (native cm, drawn with K) and stock.json bowl (stock cm)
const STEADY = DATA.machines.lathe.steady, BOWL = DATA.stock.bowl;
const steadyHalf = () => STEADY.width * K / 2;             // half its band along the bar (engine cm)
const steadyRing = () => BAR_R + STEADY.reach * K;          // its fingers' outer radius (engine cm)
// where its centre may sit (engine cm): clear of the chuck jaws and of the tailstock centre
const steadyRange = () => [STEADY.fromChuck * K + steadyHalf(), LEN - STEADY.fromEnd * K - steadyHalf()];
// the fingers stop a tool at (z, x) that is in their band and inside their ring. A tool already inside the ring may move
// away along the bar or out from the bar (z0, x0 are where it is now), so a tool left there is never stuck. Pass x0 = ring to turn that off.
const steadyBlocks = (steady, z, x, z0, x0, half) => steady !== null && Math.abs(z - steady) < steadyHalf() + half && x < steadyRing()
  && !(x0 < steadyRing() && (Math.abs(z - steady) > Math.abs(z0 - steady) + 1e-9 || x >= x0 - 1e-9));

export class LatheEngine {
  radii = new Float32Array(SLICES);
  targetRadii = new Float32Array(SLICES);
  pitch = new Float32Array(SLICES);       // thread pitch in mm, 0 = no thread
  threadDepth = new Float32Array(SLICES); // cm
  knurl = new Uint8Array(SLICES); // per slice: 0 = none, else knurlCode(design, pitch)
  knurlDesign = 'diamond';        // the look and tooth pitch (mm) the wheel cuts from now on
  knurlPitch = 2;
  toolKey = 'rough';
  bar = null;          // stockshape grid once the part is off-centre, indexed or cut that way
  shaped = false;     // true once the grid has taken a cut: threads and knurls stop, and the part cannot be cleared by hand
  offsetCm = 0;       // signed offset of the bar axis from the spindle, cm
  off = { e: 0, dir: 0 }; // the same for the grid: distance and direction
  indexed = false;    // spindle held by the index: flats can be driven
  indexRad = 0;
  angle = 0; // holder angle, degrees
  strain = 0; // load on the tool for the warning lights, 1 = at its limit
  rpm = 800;
  coolant = false;
  buildWait = 0;  // seconds until the stock mesh may be rebuilt again
  long = false;   // long free bar: cut as the chunked grid, so threads and knurls are not offered on it
  material = 'steel'; // free-mode stock material id (data/materials.json stock); wood is 'wood'
  wear = newWear();   // tool wear per tool key, 0..1 (realism only, see realism.js)
  ring = 0;       // chatter of the last cut, 0..1 (realism only)
  metalMats = new Map(); // one plain metal per stock material (its colour), made when first used
  free = false;   // free mode: nothing is paid, so the crash text leaves the pay out
  chuck = null;   // chuck.js model: 3-jaw self-centring or 4-jaw independent
  jawN = 0;
  faces = [];     // radial distance of each jaw's gripping face from the spindle axis, view units
  clamp = null;   // jaw screw positions 0 (loose) to 1 (tight); null = all tight
  chuckAxis = null; // the chucked offset [y, z] cm, kept by reset() until the stock changes
  offDir = [-1, 0]; // direction the panel OFFSET row slides the bar axis in (the chucked direction once set)
  touched = false;  // the stock has been cut, pressed or threaded: free-mode chucking needs uncut stock
  cutaway = false; // hollow parts: the see-inside wedge is drawn
  // set by setStock, load, cuts or the view: declared here so every field exists from the start (undo's field check)
  section = null; model = null; paint = null; paintMat = null; supported = false; tolerance = 0;
  steady = null;   // free stock: the steady rest's centre along the bar (engine cm), or null for none (setSteady)
  faceplate = false; // a bowl blank on a faceplate: no jaws, no tailstock, a floor under the bore (setStock)
  steadyMesh = null; plateMesh = null; // drawn by drawSteady() and drawFaceplate()
  offcut = null; liner = null; cycle = null; feed = null; dirty = false; heated = false;
  // hooks: { toast(msg), sound(name) }
  constructor(hooks) {
    this.hooks = hooks;
    this.group = new THREE.Group();
    this.group.position.x = -3.2;
    this.chuckGroup = new THREE.Group();
    // the spindle nose between the headstock face and the chuck body (chuck.js starts at CHUCK_Z)
    mesh(new THREE.CylinderGeometry(1.05, 1.05, .36, 40).rotateZ(Math.PI / 2).translate(-1.22, 0, 0), metal(0x475569), this.chuckGroup); // x -1.4..-1.04
    // the stock is drawn at 1/K so a big bar fits the native machine; stockPivot spins inside it
    this.stockScale = new THREE.Group();
    this.stockPivot = new THREE.Group();
    this.stockScale.add(this.stockPivot);
    this.barGroup = new THREE.Group(); // the bar's own axis: offset from the spindle when the part is off-centre
    this.stockPivot.add(this.barGroup);
    this.stockMaterial = this.metalFor('steel');
    this.heatMat = heatMaterial();
    this.linerMat = new THREE.MeshBasicMaterial({ color: 0x1b120a, transparent: true, opacity: .62, side: THREE.DoubleSide, depthWrite: false });
    this.knurlMats = new Map(); // screen material per knurl code, made when first cut
    this.stub = mesh(new THREE.BufferGeometry(), this.stockMaterial, this.barGroup);
    this.stub.rotation.z = Math.PI / 2;
    this.stub.position.x = -.4; // the gripped end; never cut
    this.stockMesh = mesh(new THREE.BufferGeometry(), this.stockMaterial, this.barGroup);
    this.knurls = new THREE.Group();
    this.barGroup.add(this.knurls);
    this.targetMesh = overlay(this.barGroup);
    this.stockMesh.rotation.z = this.targetMesh.rotation.z = -Math.PI / 2;
    this.carriage = new THREE.Group(); // origin = cutting tip, in view units
    this.toolParts = new THREE.Group(); // swapped on tool change; anything else on the carriage stays
    this.carriage.add(this.toolParts);
    this.group.add(this.chuckGroup, this.stockScale, this.carriage);
    scene.add(this.group);
    this.setChuck(3);
    this.allocate();
    this.reset();
    this.buildTool();
  }
  // arrays and stub follow the stock size; called at start-up and by setStock
  allocate() {
    this.radii = new Float32Array(SLICES);
    this.targetRadii = new Float32Array(SLICES);
    this.targetBore = new Float32Array(SLICES); // inside diameter wanted, cm (0 = no hole)
    this.pitch = new Float32Array(SLICES);
    this.threadDepth = new Float32Array(SLICES);
    this.knurl = new Uint8Array(SLICES);
    this.bore = new Float32Array(SLICES);   // inner radius per slice (cm), 0 = solid: hand tools only
    this.finish = createFinish(SLICES);     // roughness per slice, outside and inside
    this.stockScale.scale.setScalar(1 / K);
    // the gripped end runs from the drum face to the bar start, so it stays in the jaws at any scale (0.8 view cm)
    const sec = this.section; // the stub turns its local +y onto the axis, so x stays across the width
    swapGeo(this.stub, sec ? new THREE.BoxGeometry(2 * sec[0], .8 * K, 2 * sec[1]) : new THREE.CylinderGeometry(BAR_R, BAR_R, .8 * K, 96));
    this.stub.position.x = -.4 * K;
    // the material's look: wood grain (wood.js), or the metal of its colour. The grain axis follows each geometry: barGeo runs along Y, the grid along X
    this.woodStub ??= woodMaterial();
    this.woodStock ??= woodMaterial();
    if (this.wood) setWood(this.woodStub, { axis: 'y', radius: BAR_R, tone: WOOD.tone, seed: WOOD.seed, plank: this.faceplate });
    const base = this.wood ? this.woodStock : this.metalFor(this.material);
    this.stub.material = this.wood ? this.woodStub : base;
    // the finish shades the stock (imported colours keep their own paint)
    this.fin?.dispose();
    this.fin = finishMaterial(base, this.finish, LEN, 'y');
    this.stockMaterial = this.fin; // setStock swaps in imported paint after this
    this.stockMesh.material = this.heated ? this.heatMat : this.stockMaterial;
  }
  // a plain metal in the colour of a stock material (cached per material)
  metalFor(id) {
    if (!this.metalMats.has(id)) this.metalMats.set(id, metal(materialFor(id).color));
    return this.metalMats.get(id);
  }
  // the material's row in realism.js: its speeds, loads and whether it sparks
  get mat() { return materialFor(this.material); }
  get wood() { return this.material === 'wood'; } // wood grain, and the wood look of the chips
  get sparks() { return this.mat.sparks; }
  // the empty start: a bare chuck, no stock on it
  setEmpty(on) { this.barGroup.visible = !on; }
  bored() { for (let i = 0; i < this.bore.length; i++) if (this.bore[i] > 0) return true; return false; }
  // which grain axis the stock geometry runs along right now (round bar: Y; grid bar: X)
  woodAxis(axis) {
    if (this.wood) setWood(this.woodStock, { axis, radius: BAR_R, tone: WOOD.tone, seed: WOOD.seed, plank: this.faceplate });
  }
  // Flat jaw faces, each perpendicular to its own direction: a jaw touches the bar where the bar's extreme point lies
  // along it, so the face sits at (bar axis . direction + bar radius) plus the opening of a loose screw.
  updateJaws() {
    if (!this.chuck) return;
    const n = this.jawN, c = this.barGroup.position, cy = c.y / K, cz = c.z / K;
    this.faces = Array.from({ length: n }, (_, k) => {
      const a = 2 * Math.PI * k / n, gap = (1 - (this.clamp?.[k] ?? 1)) * JAW_OPEN;
      return cy * Math.cos(a) + cz * Math.sin(a) + this.sectionR(a) / K + gap;
    });
    this.chuck.setJaws(this.faces);
  }
  // 3 or 4 jaws: swaps the chuck model (chuck.js); the stock's jaws are set again
  setChuck(n) {
    if (this.chuck && this.jawN === n) return;
    this.chuck?.group.removeFromParent();
    this.chuck?.dispose();
    this.chuck = createChuck(n);
    this.jawN = n;
    this.chuck.group.position.x = CHUCK_Z; // jaw tips sit at the chuck end of the bar
    this.chuckGroup.add(this.chuck.group);
    this.updateJaws();
  }
  // the chuck turns with the stock (both about the bar axis)
  spinTo(rad) { this.chuckGroup.rotation.x = this.stockPivot.rotation.x = rad; }
  // chucking: the bar axis and the jaws show a clamp state without building the stock grid
  // the stock's own surface at angle a, cm
  sectionR(a) { return this.section ? rectRadius(this.section, a) : BAR_R; }
  showClamp(y, z, clamp) {
    this.clamp = clamp;
    this.barGroup.position.set(0, y, z);
    this.updateJaws();
  }
  // the most the bar axis may sit from the spindle: the chuck holds the bar and the spindle stays inside it
  offLimit() { return Math.max(0, Math.min(CHUCK_OFF_R * K - BAR_R - .15 * K, .6 * BAR_R)); }
  // the bar axis at (y, z) cm from the spindle axis, any direction. Off-centre stock builds the grid; centred round stock does not.
  setAxis(y, z, keepDir = false) {
    const lim = this.offLimit(), m = Math.hypot(y, z);
    if (m > lim) { y *= lim / m; z *= lim / m; }
    const e = Math.hypot(y, z);
    if (!keepDir && e) this.offDir = [y / e, z / e];
    this.stopCycle();
    if (!e && !this.bar) {
      this.barGroup.position.set(0, 0, 0); this.off = { e: 0, dir: 0 }; this.offsetCm = 0;
      this.updateJaws();
      return true;
    }
    this.ensureBar();
    this.barGroup.position.set(0, y, z);
    this.off = { e, dir: Math.atan2(-z, -y) }; // the spindle axis seen from the bar axis
    this.offsetCm = y * this.offDir[0] + z * this.offDir[1];
    this.updateJaws();
    this.refreshEnvelope();
    // the tool is never left inside the new outline: back it out to the surface
    let top = 0;
    for (const r of this.radii) top = Math.max(top, r);
    if (this.toolX < top + .02 * K) this.toolX = top + .02 * K;
    this.shaped = this.shaped || e > 0;
    this.dirty = true;
    return true;
  }
  // free mode: any length and diameter, then the bar starts round and uncut
  // material: a stock material id (realism.js); wood: true means 'wood' when no material is given (the older callers)
  setStock(len, r, { free = false, material, wood = false, model = null, faceplate = false } = {}) {
    const id = material ?? (wood ? 'wood' : 'steel');
    if (!isMaterial(id)) throw new RangeError(`stock material must be one of data/materials.json stock, got ${id}`);
    if (faceplate && id !== 'wood') throw new RangeError('a faceplate bowl blank is wood');
    this.stopCycle();
    setStock(len, r);
    this.free = free;
    this.clamp = null; this.chuckAxis = null; this.offDir = [-1, 0]; // a new stock starts unchucked
    this.section = model?.section ?? null; // square and rectangular bar: only the 4-jaw can hold it on its flats
    this.setChuck(this.section ? 4 : 3);
    this.faceplate = !!faceplate;
    this.supported = !this.faceplate && tailSupport({ free, len, r }); // a faceplate turns with no tailstock
    this.material = id;
    // a long free bar has thousands of slices: the round mesh would be rebuilt whole on every cut, so it uses the chunked grid
    this.long = free && SLICES > 1000;
    this.allocate();
    this.model = model ? model.rows(SLICES) : null; // an imported shape to cut, restored by every reset
    this.paint = model?.own ? this.model.paint : null; // the model's own colours, when they were chosen
    this.paintMat?.dispose();
    this.paintMat = this.paint ? paintMaterial(this.paint) : null;
    if (this.paintMat) this.stockMaterial = this.paintMat;
    this.targetRadii.fill(BAR_R);
    this.rpm = Math.min(this.rpm, this.rpmCap());
    this.reset();
    this.buildTool();
    this.dirty = true;
  }
  // spindle limit: big bars run slower, so the surface speed stays sensible. Never below 100 rpm.
  rpmCap() { return materialRpmCap(this.material, LATHE_TOOLS[this.toolKey].maxRpm, BAR_R); }
  get insideTool() { return isInside(LATHE_TOOLS[this.toolKey]); }
  // where the fitted tool waits when it is not cutting: outside tools clear of the bar; inside tools past the free end
  park() {
    const t = LATHE_TOOLS[this.toolKey], k = kindOf(t);
    if (k === 'drill') { this.toolZ = LEN; this.toolX = 0; }
    else if (k === 'boring') { this.toolZ = LEN + t.width * K / 2; this.toolX = BAR_R + .5 * K; }
    else { this.toolZ = Math.max(LEN - .5 * K, LEN / 2); this.toolX = BAR_R + .5 * K; } // short bars start mid-length, clear of the jaws
  }
  // an inside tool is wholly past the free end, so it can leave the part
  clearOfEnd() {
    const t = LATHE_TOOLS[this.toolKey], k = kindOf(t), top = this.topZ();
    if (k === 'drill') return this.toolZ >= top - 1e-9;
    if (k === 'boring') return this.toolZ - t.width * K / 2 >= top - 1e-9;
    return true;
  }
  // the top of the material: the free end, or the parting face of a parted bar
  topZ() { return topOf(this.radii, DZ); }
  holeStock() { return { radii: this.radii, bore: this.bore, dz: DZ }; }
  // the lowest the boring bar's insert can feed: the bottom of the run of pilot slices from the top, plus half the insert.
  // Below an undrilled face the floor is above the tool, so the feed does not move (it never enters the face)
  boreFloor(t) {
    let k = Math.round(this.topZ() / DZ);
    while (k > 0 && this.bore[k - 1] >= t.block * K / 2 - 1e-6) k--;
    return k * DZ + t.width * K / 2;
  }
  // engine (real cm) -> view (native machine units)
  view(z, x) { return [z / K, x / K]; }
  // Mesh and collision use the same numbers from LATHE_TOOLS.
  buildTool() {
    const t = LATHE_TOOLS[this.toolKey];
    this.shape = shapeOf(t, this.angle);
    this.toolParts.rotation.y = this.angle * Math.PI / 180;
    this.toolParts.position.z = isInside(t) ? 0 : this.shape.shift / K;
    // the tool's own materials are shared between tools (lathemodels.js), so only the nozzle's is let go
    for (const m of [...this.toolParts.children]) { m.traverse(o => o.geometry?.dispose()); if (m.userData.own) m.material.dispose(); this.toolParts.remove(m); }
    this.toolParts.add(buildLatheTool(this.toolKey, t));
    if (!isInside(t)) { // the nozzle sits on the holder: not drawn for drill or boring bar
      const nozzle = mesh(new THREE.CylinderGeometry(.05, .08, .6, 8), metal(0x2563eb), this.toolParts); // coolant nozzle
      nozzle.position.set(0, .55, .45);
      nozzle.userData.own = true;
    }
  }
  // another size of a tool; the fitted one must still be clear of the part
  selectSize(key, id) {
    const old = sizeOf('lathe', key);
    if (id === old) return true;
    this.stopCycle();
    const fitted = key === this.toolKey, inside = isInside(LATHE_TOOLS[key]);
    const clear = fitted && inside ? this.clearOfEnd() : true; // before the size changes: the park spot is for the old size
    setToolSize('lathe', key, id);
    if (!fitted) return true;
    const ok = inside ? clear : !this.overlaps(shapeOf(LATHE_TOOLS[key], this.angle), this.toolZ, this.toolX);
    if (!ok) {
      setToolSize('lathe', key, old);
      this.hooks.toast('Back the tool away from the part before changing its size.');
      return false;
    }
    if (inside) this.park(); // the parked spot depends on the size (the insert's half-width)
    this.buildTool();
    return true;
  }
  selectTool(k) {
    this.stopCycle();
    const old = this.toolKey, t = LATHE_TOOLS[k], was = kindOf(LATHE_TOOLS[old]), now = kindOf(t);
    const no = msg => (this.hooks.toast(msg), false);
    if (was !== 'outside' && !this.clearOfEnd()) return no('Back the tool out of the part before changing tools.');
    if (now !== 'outside') { const rough = this.notRound(); if (rough) return no(`Drilling and boring need a round, centred part: ${rough}.`); }
    const angle = t.kind ? 0 : this.angle, at = [this.toolZ, this.toolX]; // thread, knurl, drill and boring tools are held square
    this.toolKey = k;
    if (was !== 'outside' || now !== 'outside') this.park();
    if (now === 'outside' && this.overlaps(shapeOf(t, angle), this.toolZ, this.toolX)) {
      this.toolKey = old; [this.toolZ, this.toolX] = at;
      return no('Back the tool away from the part before changing tools.');
    }
    this.angle = angle;
    if (now !== 'outside') this.center = false; // the tailstock centre backs off for the drill and the boring bar
    else if (was !== 'outside' && !this.bored()) this.center = this.supported; // back on the centre when nothing was bored
    this.buildTool();
    return true;
  }
  setAngle(degrees) {
    const t = LATHE_TOOLS[this.toolKey], a = Math.max(-ANGLE_MAX, Math.min(ANGLE_MAX, degrees));
    if (a === this.angle) return true;
    this.stopCycle();
    const no = msg => (this.hooks.toast(msg), false);
    if (t.kind) return no('This tool is held square.');
    if (this.overlaps(shapeOf(t, a), this.toolZ, this.toolX)) return no('Back the tool away from the part before turning the holder.');
    this.angle = a;
    this.buildTool();
    return true;
  }
  // the chuck's outline in view units: the body, or a jaw at its contact with its reach, whichever sticks out further
  chuckEnv() { return Math.max(CHUCK_BODY_R, ...this.faces.map(f => f + CHUCK_JAW_R)); }
  hitsChuck(shape, z, x) {
    // outlines are engine cm, so the chuck's native dimensions are scaled by K as well
    return [shape.edge, ...shape.holders].some(poly => lowest(poly, 0, CHUCK_Z * K - z) < this.chuckEnv() * K - x);
  }
  hitsCentre(shape, z, x) {
    if (!this.center) return false;
    return [shape.edge, ...shape.holders].some(poly => {
      const mirrored = poly.map(([a, r]) => [-a, r]); // so lowest() reads "at least this far past the tip"
      return [.05, .25, .5, .75, 1].some(f => x + lowest(mirrored, 0, z - LEN - f * CENTRE_R * K) < f * CENTRE_R * K - 1e-6);
    });
  }
  overlaps(shape, z, x) {
    if (this.hitsChuck(shape, z, x) || this.hitsCentre(shape, z, x)) return true;
    for (const poly of [shape.edge, ...shape.holders]) {
      for (const [i, h] of under(poly, z)) if (this.radii[i] > x + h + 1e-6) return true;
    }
    return false;
  }
  load(level) {
    this.tolerance = level.tolerance;
    this.targetRadii = latheTarget(level);
    this.targetBore = latheBoreTarget(level);
    swapGeo(this.targetMesh, barGeo(this.targetRadii, { offset: .015, segments: 40 }));
    this.reset();
  }
  /* ---------- off-centre and indexed stock (free mode). The grid keeps the shape; radii stay the envelope from the spindle. ---------- */
  ensureBar() {
    if (this.bar) return;
    this.bar = createStock({ length: LEN, slices: SLICES, radius: BAR_R, angles: 120 });
    for (let i = 0; i < SLICES; i++) if (this.radii[i] < BAR_R - 1e-6) this.bar.turn(i, i + 1, this.radii[i]);
  }
  refreshEnvelope() {
    for (let i = 0; i < SLICES; i++) this.radii[i] = this.bar.reach(this.off, i, i + 1);
  }
  // cm, signed: + is one side of the spindle, - the other. The jaws must still hold the bar.
  // the panel's OFFSET row: slides along the chucked direction (the y axis when nothing is chucked)
  // a panel change is one undo step of its own (hooks.undoable, see js/app/undo.js)
  setOffset(cm) { return (this.hooks.undoable ?? (f => f()))(() => this.offsetStep(cm)); }
  offsetStep(cm) {
    if (this.insideTool && cm) return this.hooks.toast('Take the drill or boring bar out before offsetting the part.');
    if (this.bored() && cm) return this.hooks.toast('A hollow part stays centred: the bore cannot follow an offset.');
    if (this.indexed) return this.hooks.toast('Index back to the spindle position before moving the offset.');
    if (this.steady !== null && cm) return this.hooks.toast('Take the steady rest off before moving the offset.');
    const d = this.offDir;
    return this.setAxis(cm * d[0], cm * d[1], true);
  }
  // spindle held: the part turns to a whole angle. Degrees; the part must be centred and the spindle stopped.
  indexTo(deg) { return (this.hooks.undoable ?? (f => f()))(() => this.indexStep(deg)); }
  indexStep(deg) {
    if (this.insideTool) return (this.hooks.toast('Take the drill or boring bar out before indexing the part.'), false);
    if (this.bored()) return (this.hooks.toast('A hollow part cannot be indexed: the bore would be lost.'), false);
    if (this.rpm > 0) return (this.hooks.toast('Stop the spindle before indexing the part.'), false);
    if (this.steady !== null) return (this.hooks.toast('Take the steady rest off before indexing the part.'), false);
    if (this.offsetCm) return (this.hooks.toast('Centre the part before indexing it.'), false);
    this.ensureBar();
    this.indexRad = (((deg % 360) + 360) % 360) * Math.PI / 180;
    this.stockPivot.rotation.x = this.indexRad;
    this.chuckGroup.rotation.x = this.indexRad;
    this.indexed = true;
    this.dirty = true;
    return true;
  }
  // A grid part turned round everywhere (a square bar with its flats gone) becomes a plain round bar again, so it can be
  // knurled, threaded and hand worked. Returns null when it is round, otherwise why not.
  notRound() {
    if (!this.bar) return null;
    if (this.long) return 'bars over 10 cm long cannot';
    if (this.offsetCm || this.indexed) return 'it is off-centre or indexed';
    if (this.paint) return 'a coloured import cannot';
    let lo = -1, hi = -1;
    for (let i = 0; i < SLICES; i++) {
      const [min, max] = this.bar.minMax(i);
      if (max - min > 1e-3) { if (lo < 0) lo = i; hi = i; } // 0.01 mm
    }
    if (lo >= 0) return `flats left from Z ${mm(lo * DZ)} to ${mm((hi + 1) * DZ)} mm`;
    for (let i = 0; i < SLICES; i++) {
      const r = this.bar.minMax(i)[1];
      this.radii[i] = r > 2e-4 ? r : 0; // the grid keeps a sliver where the bar was parted
    }
    this.bar = null; this.shaped = false; this.dirty = true;
    this.stockMesh.rotation.z = -Math.PI / 2;
    return null;
  }
  // a shape with its cuts: the tool cuts the grid (turned about the spindle, or driven flats when indexed)
  cutShape(x, t, depth, dist) {
    let removed = 0, worn = 0; // side view area taken off, and its volume in cm3 (for tool wear)
    const phi = Math.PI / 2 - this.indexRad; // the tool sits at +Z; the flat's normal in the part's frame
    this.ring = this.ringing(t);
    for (const [i, h] of under(this.shape.edge, this.toolZ)) {
      const r = x + h;
      if (this.radii[i] <= r + 1e-6) continue;
      removed += (this.radii[i] - r) * DZ;
      worn += Math.PI * (this.radii[i] ** 2 - r * r) * DZ;
      if (this.indexed) this.bar.flat(i, i + 1, r, phi, {});
      else if (r < 1e-6) this.bar.turn(i, i + 1, 1e-4); // diameter 0: parted; a sliver on the bar axis, as after a parting
      else this.bar.turn(i, i + 1, Math.max(r, this.off.e + 1e-4), this.off); // inside the offset it stops just outside the spindle axis
      // inside the offset the grid cannot follow the tool, so the tool sees its own radius: no false depth of cut
      this.radii[i] = r < 1e-6 && !this.indexed ? 0 : !this.indexed && r <= this.off.e + 1e-4 ? r : this.bar.reach(this.indexed ? {} : this.off, i, i + 1);
      this.pitch[i] = this.threadDepth[i] = this.knurl[i] = 0;
      this.finish.unmark(i, i); // a cut takes the ink and any oil or wax off with it
    }
    this.shaped = true;
    addWear(this.wear, this.toolKey, worn / K, { material: this.material, rpm: this.rpm, diameter: 2 * BAR_R }); // K: see cut()
    this.strainTo(removed / Math.max(dist, DZ) / t.maxDoc * Math.max(1, this.rpm / t.maxRpm) * this.mat.load * loadFactor(this.wear, this.toolKey) + .5 * this.ring);
    const [vz, vx] = this.view(this.toolZ, this.toolX);
    this.hooks.chips(vz, vx, depth, dist, !this.coolant, this.wood);
    this.dirty = true;
    this.idle = 0;
    this.heat += dist * (this.rpm / 1000) * (.2 + depth / t.maxDoc) * (this.coolant ? .03 : .12) * Math.min(1, 8 / LEN) * this.mat.heat;
    this.hooks.sound('cut');
    if (this.sparks) emitSparks(this.group.position.x + vz, 0, vx, this.coolant ? 1 : 3, 0xfbbf24);
    if (this.heat >= 1) { this.heat = .6; this.crashed = false; this.feed = null; this.crash('tool overheated. Turn coolant on, or slow down'); }
  }
  // realism: the chatter of a cut under way (0..1); 0 while realism is off
  ringing(t) { return ringing({ length: this.toolZ, diameter: 2 * BAR_R, width: t.width * K, rpm: this.rpm, material: this.material, supported: this.center || this.steady !== null }); }
  // realism: the roughness a cut leaves at this depth share, from feed, speed, nose, tool wear and chatter (today's mark when off)
  roughness(load, t) {
    return surfaceRoughness({ base: markFor(load), feed: this.feed?.rate ?? 0, noseRadius: (t.noseRadius ?? 0) * K, rpm: this.rpm, diameter: 2 * BAR_R, material: this.material, wear: wearOf(this.wear, this.toolKey), chatter: this.ring });
  }
  reset() {
    this.offcut?.dispose(); this.offcut = null;
    this.center = this.supported && !isInside(LATHE_TOOLS[this.toolKey]);
    this.parted = false;
    this.bar = null; this.shaped = false; this.indexed = false; this.indexRad = 0;
    this.offsetCm = 0; this.off = { e: 0, dir: 0 }; this.barGroup.position.set(0, 0, 0);
    this.updateJaws();
    this.stockMesh.rotation.z = -Math.PI / 2;
    this.radii.fill(BAR_R);
    setDrillState(this.radii, null); // a hole drilled by hand or by the drill is gone with the bore
    this.pitch.fill(0); this.threadDepth.fill(0); this.knurl.fill(0);
    this.bore.fill(0); this.finish.reset();
    this.park(); // short bars start mid-length, clear of the jaws
    this.crashes = 0; this.crashed = false;
    this.heat = 0; this.idle = 0;
    this.stopZ = 0; this.feed = null; this.cycle = null;
    this.hooks.clearChips?.();
    if (this.long || this.model) this.ensureBar(); // long free bars always cut as the chunked grid (see setStock)
    if (this.model) { this.bar.load(this.model); this.refreshEnvelope(); this.shaped = true; }
    if (this.chuckAxis) this.setAxis(this.chuckAxis[0], this.chuckAxis[1]); // a chucked part keeps its offset and direction
    this.touched = false;
    this.steady = null; this.drawSteady(); this.drawFaceplate();
    this.showHeat(false);
  }
  // The part as it is cut, as plain data (typed arrays are copied). The grid's slices are shared: they are never changed in place.
  snapshot() {
    return {
      len: LEN, r: BAR_R, material: this.material, wear: { ...this.wear }, free: this.free,
      tool: this.toolKey, angle: this.angle, toolZ: this.toolZ, toolX: this.toolX,
      sizes: { lathe: Object.fromEntries(Object.keys(LATHE_TOOLS).map(k => [k, sizeOf('lathe', k)])), hand: Object.fromEntries(Object.keys(HAND_TOOLS).map(k => [k, sizeOf('hand', k)])) },
      radii: this.radii.slice(), bore: this.bore.slice(), pitch: this.pitch.slice(), threadDepth: this.threadDepth.slice(), knurl: this.knurl.slice(),
      finOuter: this.finish.outer.slice(), finInner: this.finish.inner.slice(),
      finMark: this.finish.mark.slice(), // blue marker ink; a record from before the marker has none (restore clears it)
      bar: this.bar ? this.bar.rows() : null, drill: drillState(this.radii),
      offsetCm: this.offsetCm, off: { ...this.off }, offDir: [...this.offDir], axis: [this.barGroup.position.y, this.barGroup.position.z],
      indexed: this.indexed, indexRad: this.indexRad, jawN: this.jawN,
      clamp: this.clamp ? [...this.clamp] : null, chuckAxis: this.chuckAxis ? [...this.chuckAxis] : null,
      center: this.center, parted: this.parted, shaped: this.shaped, touched: this.touched, heat: this.heat,
      steady: this.steady, faceplate: this.faceplate, finCoat: this.finish.coat.slice(), // oil and wax; a record from before has none (restore clears it)
    };
  }
  // Puts a snapshot back. False (and no change) when it is for another stock: a different wood or free flag, or lengths.
  // Stock size goes first (setStock sets the live bindings K and SLICES), then the tools, the arrays and the bar.
  // The order's target stays as load() left it, so the caller loads the order before restoring.
  restore(snap) {
    const n = Math.round(snap.len / DZ);
    if (materialOf(snap) !== this.material || snap.free !== this.free || !!snap.faceplate !== this.faceplate || snap.radii.length !== n) return false;
    this.stopCycle(); this.feed = null;
    this.offcut?.dispose(); this.offcut = null;
    if (snap.len !== LEN || snap.r !== BAR_R) { setStock(snap.len, snap.r); this.allocate(); }
    for (const [kind, ids] of Object.entries(snap.sizes)) for (const [k, id] of Object.entries(ids)) if (id !== undefined && sizeOf(kind, k) !== id) setToolSize(kind, k, id);
    this.toolKey = snap.tool; this.angle = snap.angle; this.buildTool();
    this.radii.set(snap.radii); this.bore.set(snap.bore); this.pitch.set(snap.pitch); this.threadDepth.set(snap.threadDepth); this.knurl.set(snap.knurl);
    this.finish.outer.set(snap.finOuter); this.finish.inner.set(snap.finInner);
    if (snap.finMark) this.finish.mark.set(snap.finMark); else this.finish.mark.fill(0);
    if (snap.finCoat) this.finish.coat.set(snap.finCoat); else this.finish.coat.fill(0);
    setDrillState(this.radii, snap.drill); // the drill keeps its place on the same array
    this.bar = null;
    if (snap.bar) { this.bar = createStock({ length: LEN, slices: SLICES, radius: BAR_R, angles: 120 }); this.bar.load(snap.bar); }
    this.offsetCm = snap.offsetCm; this.off = { ...snap.off }; this.offDir = [...snap.offDir];
    this.indexed = snap.indexed; this.indexRad = snap.indexRad;
    this.setChuck(snap.jawN);
    this.clamp = snap.clamp ? [...snap.clamp] : null; this.chuckAxis = snap.chuckAxis ? [...snap.chuckAxis] : null;
    this.barGroup.position.set(0, snap.axis[0], snap.axis[1]);
    this.updateJaws();
    if (this.indexed) this.stockPivot.rotation.x = this.chuckGroup.rotation.x = this.indexRad;
    this.stockMesh.rotation.z = this.bar ? 0 : -Math.PI / 2;
    this.center = snap.center; this.parted = snap.parted; this.shaped = snap.shaped; this.touched = snap.touched; this.heat = snap.heat; this.wear = { ...snap.wear };
    this.toolZ = snap.toolZ; this.toolX = snap.toolX;
    this.steady = snap.steady ?? null; this.drawSteady(); this.drawFaceplate();
    this.showHeat(false); // also marks the mesh for a rebuild
    return true;
  }
  showHeat(on) {
    this.heated = on && !this.bar; // the heat map is for the round, centred bar
    this.stockMesh.material = on ? this.heatMat : this.stockMaterial;
    this.dirty = true;
  }
  crash(msg) {
    this.strain = 1.2;
    if (this.crashed) return; // one crash per contact, not one per substep
    this.crashed = true;
    this.crashes++;
    this.hooks.sound('crash');
    if (this.sparks) emitSparks(this.group.position.x + this.toolZ / K, 0, this.toolX / K, 20, 0xef4444);
    this.hooks.toast(`Crash ${this.crashes}: ${msg}. ${this.free ? '' : 'Pay is reduced; '}Reset Stock clears it.`);
  }
  // Why the tool may not be at (z, x), or null. A blocked move never happens, so the tool cannot clip the part.
  blocker(z, x) {
    const t = LATHE_TOOLS[this.toolKey], kind = kindOf(t);
    const half = (t.width ?? 0) * K / 2; // the tool's half width along the bar (a drill's radius)
    if (kind === 'outside' && steadyBlocks(this.steady, z, x, this.toolZ, this.toolX, half)) return { why: 'tool hit the steady rest' };
    // a drill's tip is its lowest point; the other inside tools reach half their width below z
    if (kind !== 'outside' && z - (kind === 'drill' ? 0 : half) < this.holeFloor) return { why: 'the bowl floor is in the way: stop short of the faceplate' };
    if (kind === 'drill') return this.drillBlocker(z);
    if (kind === 'boring') return this.boringBlocker(z, x);
    if (this.hitsChuck(this.shape, z, x)) return { why: 'tool hit the chuck' };
    if (this.hitsCentre(this.shape, z, x)) return { why: 'tool hit the tailstock centre' };
    let depth = 0;
    for (const [i, h] of under(this.shape.edge, z)) depth = Math.max(depth, this.radii[i] - x - h);
    if (!this.indexed) for (const poly of this.shape.holders) { // a driven flat is cut at the tool's own side, so the holder is clear of it
      for (const [i, h] of under(poly, z)) if (this.radii[i] > x + h + 1e-6) return { why: 'tool holder hit the part' };
    }
    if (depth <= 1e-6 || (z === this.toolZ && x > this.toolX)) return { depth: 0 };
    const rough = t.kind ? this.notRound() : null; // may turn a finished grid part back into a round bar
    const why = t.kind === 'thread' ? 'the threading tool only cuts with the Thread cycle'
      : t.kind && (rough || this.shaped) ? `thread and knurl need a round, centred part${rough ? `: ${rough}` : ''}`
      : this.rpm <= 50 && !this.indexed ? 'tool hit stationary stock'
      : t.kind === 'knurl' && depth > KNURL_PRESS + 1e-6 ? `knurl pressed more than ${mm(KNURL_PRESS)} mm`
      : t.kind === 'knurl' && this.rpm > KNURL_RPM ? `knurling needs ${KNURL_RPM} RPM or less`
      : t.kind !== 'knurl' && !this.indexed && depth > t.maxDoc + 1e-6 ? `depth of cut ${mm(depth)} mm exceeds ${mm(t.maxDoc)} mm`
      : '';
    return why ? { why } : { depth };
  }
  // the drill: on the axis (radius 0), its tip at z; the spindle must turn, and the flutes stop at the depth limit
  // Only a cut needs the spindle: retracting or moving in air is allowed when stopped.
  drillBlocker(z) {
    const t = LATHE_TOOLS[this.toolKey], dr = t.width * K / 2, st = this.holeStock();
    const c = drillCheck(st, z, dr, { reach: t.reach * K, wallMin: WALL_MIN });
    if (c.why) return c;
    if (!drillCutting(st, z, dr)) return { depth: 0 };
    if (!(this.rpm > 50)) return { why: 'the drill needs the spindle running' };
    const rough = this.notRound();
    return rough ? { why: `drilling needs a round, centred part: ${rough}` } : { depth: 0 };
  }
  // the boring bar: its insert at radius x and centred on z; depth, pilot and wall rules are in holes.js
  boringBlocker(z, x) {
    const t = LATHE_TOOLS[this.toolKey];
    const c = boreCheck(this.holeStock(), z, x, { w: t.width * K, tip: t.reach * K, bar: t.block * K, maxDoc: t.maxDoc, wallMin: WALL_MIN });
    if (c.why || !(c.depth > 0)) return c;                          // in air or in the bore: no cut, so the spindle may be stopped
    if (!(this.rpm > 50)) return { why: 'the boring bar needs the spindle running' };
    const rough = this.notRound();
    return rough ? { why: `boring needs a round, centred part: ${rough}` } : c;
  }
  // one substep of the drill or the boring bar: opens the bore and makes the same sound, heat and chips as a cut
  insideStep(kind, t, dist, hit) {
    this.crashed = false;
    const st = this.holeStock();
    let r;
    if (kind === 'drill') r = drillCut(st, this.toolZ, t.width * K / 2);
    else r = boreCut(st, this.toolZ, this.toolX, t.width * K);
    if (!(r.removed > 0)) return;
    const load = kind === 'drill' ? .5 * r.removed / Math.max(dist, DZ) / (Math.PI * (t.width * K / 2) ** 2) : hit.depth / t.maxDoc;
    this.touched = true; this.shaped = true; this.dirty = true;
    if (this.heated) this.showHeat(false);
    this.finish.toolMarks(r.lo, r.hi, load, true);
    addWear(this.wear, this.toolKey, r.removed / K, { material: this.material, rpm: this.rpm, diameter: 2 * BAR_R }); // the hole's volume, see cut()
    this.ring = this.ringing(t);
    // the material's load, but wood keeps the load it had (1) so realism-off wood drills as before
    this.strainTo(load * Math.max(1, this.rpm / t.maxRpm) * (this.wood ? 1 : this.mat.load) * loadFactor(this.wear, this.toolKey) + .5 * this.ring);
    this.hooks.sound('cut');
    const [vz, vx] = this.view(this.toolZ, this.toolX);
    this.hooks.chips(vz, vx, Math.max(hit.depth ?? 0, .02), dist, !this.coolant, this.wood);
    if (this.sparks) emitSparks(this.group.position.x + vz, 0, vx, this.coolant ? 1 : 3, 0xfbbf24);
    this.heat += dist * (this.rpm / 1000) * (.2 + load) * (this.coolant ? .03 : .12) * Math.min(1, 8 / LEN) * this.mat.heat;
    if (this.heat >= 1) { this.heat = .6; this.crashed = false; this.feed = null; this.crash('tool overheated. Turn coolant on, or slow down'); }
  }
  // Sweeps in small substeps. Returns false if something stopped the tool short.
  move(dz, dx) {
    const t = LATHE_TOOLS[this.toolKey], kind = kindOf(t);
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dz), Math.abs(dx)) / (DZ * K)));
    for (let s = 0; s < n; s++) {
      const z = Math.max(-.5 * K, Math.min(LEN + .6 * K, this.toolZ + dz / n));
      const x = kind === 'drill' ? 0 : Math.max(0, Math.min(BAR_R + .7 * K, this.toolX + dx / n));
      const hit = this.blocker(z, x);
      if (hit.why) { this.crash(hit.why); return false; }
      const dist = Math.hypot(z - this.toolZ, x - this.toolX);
      this.toolZ = z; this.toolX = x;
      if (kind !== 'outside') { this.insideStep(kind, t, dist, hit); continue; }
      const marked = t.kind === 'knurl' && this.rpm > 50 && this.press(x);
      if (hit.depth && t.kind !== 'knurl') this.cut(x, t, hit.depth, dist);
      // severed: diameter 0, or (bored) the groove has reached the bore under the edge
      const through = hit.depth > 0 && t.kind !== 'knurl' && (x === 0 || (this.bored() && this.severedAt(z)));
      if (dx > 0 || (!hit.depth && !marked)) this.crashed = false;
      if (through) { // cut to diameter 0: the spindle stops and the game offers to save the part
        this.rpm = 0; this.feed = null;
        this.dropFarPiece();
        this.hooks.severed?.();
        return false;
      }
    }
    return true;
  }
  // some slice under the lathe's edge at z has no wall left (at or inside its bore)
  severedAt(z) {
    for (const [i] of under(this.shape.edge, z)) if (this.radii[i] <= this.bore[i] + 1e-3) return true;
    return false;
  }
  // parted: everything beyond the cut falls away, and the centre that held it backs off
  dropFarPiece() {
    const [lo, hi] = span(this.toolZ, LATHE_TOOLS[this.toolKey].width * K);
    const air = i => this.radii[i] <= this.bore[i] + 1e-3; // no wall left at this slice
    let from = lo;
    while (from <= hi && !air(from)) from++;
    this.offcut?.dispose(); this.offcut = null;
    if (from > hi) return;
    let beyond = from;
    while (beyond < SLICES && air(beyond)) beyond++;
    this.radii.fill(0, from, beyond); this.bore.fill(0, from, beyond); // the gap has no membrane: the shell would draw one
    if (beyond < SLICES) this.offcut = beyondOf(this.partGeometry(), (from + beyond) / 2 * DZ); // the piece that falls off
    if (this.bar) this.bar.turn(from, SLICES, 1e-4);
    for (const a of [this.pitch, this.threadDepth, this.knurl]) a.fill(0, from);
    this.radii.fill(0, from); this.bore.fill(0, from); this.finish.unmark(from, SLICES - 1);
    this.center = false;
    if (this.steady !== null && this.steady >= from * DZ - steadyHalf()) { this.steady = null; this.drawSteady(); } // the rest sat on the piece that fell away
    this.parted = true; // the ghost outline of the whole bar would look like the piece is still there
    this.dirty = true;
  }
  // the knurl the wheel cuts from now on: both ids and the pitch are checked; false and no change if not
  setKnurl(design, pitch) {
    if (!KNURL_DESIGNS.some(d => d.id === design) || !KNURL_PITCHES.includes(pitch)) return false;
    this.knurlDesign = design; this.knurlPitch = pitch;
    return true;
  }
  knurlMaterial(code) {
    const key = `${this.material}:${code}`; // a knurl in brass is brass-coloured, not steel-grey
    if (!this.knurlMats.has(key)) this.knurlMats.set(key, new THREE.MeshStandardMaterial({ map: knurlTexture(knurlSpec(code).design, this.wood ? undefined : this.mat.color), metalness: .4, roughness: .5 }));
    return this.knurlMats.get(key);
  }
  press(x) {
    if (this.shaped || this.bar) return false;
    const [lo, hi] = span(this.toolZ, LATHE_TOOLS.knurl.width * K / 2), code = knurlCode(this.knurlDesign, this.knurlPitch);
    let touched = false;
    for (let i = lo; i <= hi; i++) {
      if (this.radii[i] < x - 1e-6 || this.rpm > KNURL_RPM) continue;
      touched = true;
      this.touched = true;
      this.finish.unmark(i, i);
      if (this.knurl[i] !== code) { if (this.heated) this.showHeat(false); this.knurl[i] = code; this.dirty = true; } // a slice knurled another way is re-knurled
      this.strain = .5 + .4 * this.rpm / KNURL_RPM; this.idle = 0;
    }
    return touched;
  }
  // smoothed, so one uneven slice does not flash the lights
  strainTo(load) {
    this.strain = this.strain * .7 + load * .3;
    this.idle = 0;
  }
  cut(x, t, depth, dist) {
    this.touched = true;
    if (this.bar) return this.cutShape(x, t, depth, dist);
    let removed = 0, worn = 0; // side view area taken off in this substep, and its volume in cm3 (for tool wear)
    this.ring = this.ringing(t);
    const rough = this.roughness(depth / t.maxDoc, t);
    for (const [i, h] of under(this.shape.edge, this.toolZ)) {
      if (this.radii[i] <= x + h) continue;
      const to = Math.max(x + h, this.bore[i]);
      removed += (this.radii[i] - to) * DZ;
      worn += Math.PI * (this.radii[i] ** 2 - to * to) * DZ;
      this.radii[i] = to;
      this.pitch[i] = this.threadDepth[i] = this.knurl[i] = 0;
      this.finish.toolMarks(i, i, depth / t.maxDoc, false, rough);
    }
    // wear: the volume is a bar's ring, and K scales the engine's cm on big bars, so it is divided back to the 3 cm bar's scale
    addWear(this.wear, this.toolKey, worn / K, { material: this.material, rpm: this.rpm, diameter: 2 * BAR_R });
    // per unit of travel: the depth when turning, the width when plunging
    this.strainTo(removed / Math.max(dist, DZ) / t.maxDoc * Math.max(1, this.rpm / t.maxRpm) * this.mat.load * loadFactor(this.wear, this.toolKey) + .5 * this.ring);
    const [vz, vx] = this.view(this.toolZ, this.toolX);
    this.hooks.chips(vz, vx, depth, dist, !this.coolant, this.wood);
    if (this.heated) this.showHeat(false);
    this.dirty = true;
    this.idle = 0;
    // a long bar takes longer to heat up, so each cm of cut heats less (a 1 m pass costs as much as an 8 cm one)
    this.heat += dist * (this.rpm / 1000) * (.2 + depth / t.maxDoc) * (this.coolant ? .03 : .12) * Math.min(1, 8 / LEN) * this.mat.heat;
    this.hooks.sound('cut');
    if (this.sparks) emitSparks(this.group.position.x + vz, 0, vx, this.coolant ? 1 : 3, 0xfbbf24);
    if (this.heat >= 1) {
      this.heat = .6;
      this.crashed = false;
      this.feed = null;
      this.crash('tool overheated. Turn coolant on, or slow down');
    }
  }

  /* ---------- hand tools and sandpaper (free, centred, round stock: main.js checks) ---------- */
  // mode 'tool' (tool, from {z,r}, to {z,r}, seconds, wood) or 'sand' (grit, from, to, seconds). Returns what the pad shows.
  handStroke({ mode, tool, grit, from, to, seconds = 0, angle = 0, coat }) {
    // the fingers stop sandpaper, oil and wax, the marker and the outside tools anywhere along the stroke; a tool in the bore is not in their way
    const T0 = mode === 'tool' ? HAND_TOOLS[tool] : null;
    if (this.steady !== null && !(T0 && (T0.side === 'in' || T0.side === 'drill'))) {
      const r0 = from.r ?? BAR_R, r1 = to.r ?? BAR_R, half = T0 ? T0.tip.w : .2;
      const hit = [0, .25, .5, .75, 1].some(f => steadyBlocks(this.steady, from.z + (to.z - from.z) * f, r0 + (r1 - r0) * f, 0, steadyRing(), half));
      if (hit) return { removed: 0, blocked: true, at: from };
    }
    if (mode === 'coat') return this.coatStroke(coat, from, to);
    if (mode === 'sand') {
      if (!(this.rpm > 50)) return { stopped: true };   // sandpaper works on the turning part only
      const lo = Math.min(from.z, to.z), hi = Math.max(from.z, to.z), width = .4;
      for (let z = lo; ; z = Math.min(hi, z + width / 2)) {
        const s = this.finish.sand({ z, width, grit, seconds, spinning: true, radii: this.radii, bore: this.bore, dz: DZ });
        if (s.removed) { this.touched = true; this.dirty = true; this.finish.unmark(s.lo, s.hi); }
        if (z >= hi) break;
      }
      return {};
    }
    if (tool === 'marker') return this.markStroke(from, to);
    const T = HAND_TOOLS[tool], hand = this.mat.hand; // the hand tables know only wood and steel: the material's fallback
    // the tool walks no faster than it can cut: a fast finger drags the cut, it does not plunge
    const step = T.rate[hand] * seconds;
    // feeding in: half the cut rate, so the lead on the surface stays under the catch limit; pulling back is free
    const r = feedLimit(tool, from.r, to.r, step);
    // a bowl's bottom is solid: an inside tool (bore or drill) stops half its tip width short of the floor
    const floor = this.faceplate && (T.side === 'in' || T.side === 'drill') ? BOWL.floor + (T.side === 'drill' ? 0 : T.tip.w) : 0;
    const z = Math.max(floor, T.side === 'drill' ? Math.max(to.z, from.z - step) : to.z); // the drill feeds no faster than it cuts
    const out = carve({ radii: this.radii, bore: this.bore, dz: DZ }, tool, from, { z, r }, { seconds, wood: hand === 'wood', angle });
    if (out.removed > 0 || out.catch) {
      this.touched = true; this.dirty = true;
      if (out.lo <= out.hi) {
        this.finish.toolMarks(out.lo, out.hi, out.load, out.inside);
        if (!out.inside) { this.finish.unmark(out.lo, out.hi); for (let i = out.lo; i <= out.hi; i++) this.pitch[i] = this.threadDepth[i] = this.knurl[i] = 0; }
      }
    }
    if (out.removed > 0) {
      this.hooks.sound('cut');
      this.hooks.chips(to.z / K, to.r / K, .02, Math.abs(z - from.z) + DZ, true, this.wood);
    }
    if (out.inside && out.removed > 0) { this.center = false; this.shaped = true; } // the tailstock centre backs off; threads and knurls stop
    // hand parting: once no wall is left under the blade, the far piece falls away, as with the lathe's parting tool
    if (tool === 'parting' && out.removed > 0 && out.lo <= out.hi && this.severedAt(to.z)) {
      this.toolZ = to.z; this.toolX = 0; this.rpm = 0; this.feed = null;
      this.dropFarPiece();
      this.hooks.severed?.();
    }
    return { removed: out.removed, catch: out.catch, thin: out.thin, blocked: out.blocked, at: { z, r } }; // at: how far the tool really got
  }

  // The blue marker: ink goes all the way round the bar at each Z the tip passes (a layout line; a drag paints a band).
  // It cuts nothing, so no radius, load, heat, sound or score changes. Only while the tip touches the surface.
  markStroke(from, to) {
    const at = restOnSurface({ radii: this.radii, bore: this.bore, dz: DZ }, 'marker', { z: to.z, r: 0 });
    if (to.r > at.r + .05) return { at: { z: to.z, r: to.r } }; // lifted off the bar: no ink
    const [lo] = span(Math.min(from.z, to.z), HAND_TOOLS.marker.tip.w), [, hi] = span(Math.max(from.z, to.z), HAND_TOOLS.marker.tip.w);
    let any = false;
    for (let i = lo; i <= hi; i++) if (this.radii[i] > this.bore[i] + 1e-6 && !this.finish.mark[i]) { this.finish.mark[i] = 1; any = true; }
    if (any) this.dirty = true;
    return { at: { z: to.z, r: at.r } };
  }

  // Oil, wax or clear on the spinning wood: a sanding-style stroke. It changes the surface (coat), not the size or the score.
  coatStroke(kind, from, to) {
    if (!(this.rpm > 50)) return { stopped: true };
    if (!this.wood || !(kind in COATS)) return { blocked: true };
    const v = COATS[kind], lo = Math.min(from.z, to.z) - .2, hi = Math.max(from.z, to.z) + .2;
    const a = Math.max(0, Math.floor(lo / DZ)), b = Math.min(SLICES - 1, Math.ceil(hi / DZ));
    let any = false;
    for (let i = a; i <= b; i++) if (this.radii[i] > this.bore[i] + 1e-6 && this.finish.coat[i] !== v) { this.finish.coat[i] = v; any = true; }
    if (any) this.dirty = true;
    return {};
  }

  /* ---------- steady rest (free stock): a ring of fingers on the bar at one Z ---------- */
  // Fits the rest where the tool is (clamped to where it may sit), or takes it off. One undo step (hooks.undoable).
  setSteady(on) { return (this.hooks.undoable ?? (f => f()))(() => this.steadyStep(on)); }
  steadyStep(on) {
    const no = msg => (this.hooks.toast(msg, 'warn'), false);
    if (!on) { if (this.steady !== null) { this.steady = null; this.drawSteady(); } return true; }
    if (this.steady !== null) return true;
    if (!this.free) return no('A steady rest is for free-mode stock.');
    if (this.faceplate) return no('A bowl blank runs on its faceplate, not a steady rest.');
    if (LEN < STEADY.minLen) return no(`A steady rest needs stock at least ${STEADY.minLen} cm long.`);
    // round and centred: no flats left on the grid (a long bar is a grid too, so notRound, which refuses long bars, is not used)
    const flats = !!this.bar && [...Array(SLICES).keys()].some(i => { const [lo, hi] = this.bar.minMax(i); return hi - lo > 1e-3; });
    if (this.shaped || flats) return no('Put the steady rest on a round, centred part.');
    if (this.offsetCm) return no('Centre the part before fitting the steady rest.');
    if (this.insideTool) return no('Take the drill or boring bar out before fitting the steady rest.');
    const [lo, hi] = steadyRange();
    if (lo > hi) return no('This stock is too short for a steady rest between the chuck and the tailstock.');
    const z = Math.min(hi, Math.max(lo, this.toolZ)), tool = (LATHE_TOOLS[this.toolKey].width ?? 0) * K / 2;
    if (this.toolX < steadyRing() && Math.abs(this.toolZ - z) < steadyHalf() + tool) return no('Back the tool away from the spot for the steady rest.');
    this.stopCycle();
    this.steady = z;
    this.drawSteady();
    return true;
  }
  // the rest's 3D model: a ring of fingers on the bar axis and a body on the bench (drawn in view units, at its Z)
  drawSteady() {
    this.hooks.steadyChanged?.(); // the panel's steady button follows the rest
    if (this.steadyMesh) { this.steadyMesh.removeFromParent(); this.steadyMesh.traverse(o => o.geometry?.dispose()); }
    this.steadyMesh = null;
    if (this.steady === null) return;
    const R = BAR_R / K + STEADY.reach, g = new THREE.Group(), m = metal(0x94a3b8);
    mesh(new THREE.TorusGeometry(R, .06, 8, 40).rotateY(Math.PI / 2), m, g);
    mesh(new THREE.BoxGeometry(STEADY.width, .5, .5), m, g).position.set(0, -R - .3, 0);
    g.position.x = this.steady / K;
    this.group.add(g);
    this.steadyMesh = g;
  }
  // the bowl's faceplate: a disc on the spindle where the jaws would grip; the jaws are hidden while it is on
  drawFaceplate() {
    if (this.chuck) this.chuck.group.visible = !this.faceplate;
    if (!this.plateMesh) this.plateMesh = mesh(new THREE.CylinderGeometry(CHUCK_BODY_R, CHUCK_BODY_R, .3, 48).rotateZ(Math.PI / 2), metal(0x64748b), this.chuckGroup);
    this.plateMesh.position.x = -.45;
    this.plateMesh.visible = this.faceplate;
  }
  // the most inside tools may reach: the bowl floor keeps them off the faceplate (tip half width is added by the caller)
  get holeFloor() { return this.faceplate ? BOWL.floor : -Infinity; }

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
    const rough = this.notRound();
    if (rough || this.shaped) return no(`Threads need a round, centred part${rough ? `: ${rough}` : ''}.`);
    const z0 = this.stopZ, z1 = this.toolZ;
    if (z1 <= z0 + .1) return no('Set the stop nearer the chuck, then move to the start of the thread.');
    if (z0 - LATHE_TOOLS.thread.block * K / 2 < CHUCK_Z * K) return no('The stop is too close to the chuck.');
    if (this.steady !== null && Math.max(z0, z1) + LATHE_TOOLS.thread.width * K / 2 >= this.steady - steadyHalf() && Math.min(z0, z1) - LATHE_TOOLS.thread.width * K / 2 <= this.steady + steadyHalf()) return no('The steady rest is in the way of the thread: move it clear first.');
    const half = LATHE_TOOLS.thread.width * K / 2, [lo, hi] = [span(z0, half)[0], span(z1, half)[1]];
    let min = Infinity, max = 0;
    for (let i = lo; i <= hi; i++) { min = Math.min(min, this.radii[i]); max = Math.max(max, this.radii[i]); }
    if (max - min > .01) return no('Turn one constant diameter between the start and the stop first.');
    if (this.toolX < max) return no('Back the tool out to the part surface or further before threading.');
    this.cycle = { z0, z1, x0: this.toolX, major: max, pitch, full: THREAD_DEPTH * pitch / 10, pass: 1, cutting: true };
    this.toolX = max;
  }
  runThread(dt) {
    const c = this.cycle;
    this.touched = true;
    const depth = c.full * Math.sqrt(c.pass / 5); // five passes of roughly equal chip area
    if (!c.cutting) { // retract and rapid back
      this.toolX = c.x0 + .1;
      this.toolZ = Math.min(c.z1, this.toolZ + 8 * K * dt);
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
      this.finish.unmark(lo, hi);
      this.strain = .35 + c.pitch / 8; this.idle = 0; // coarser threads pull harder
      if (this.heated) this.showHeat(false);
      this.dirty = true;
      this.hooks.sound('cut');
      if (this.sparks) emitSparks(this.group.position.x + to / K, 0, this.toolX / K, 2, 0xfbbf24);
      this.hooks.chips(to / K, this.toolX / K, depth * .3, from - to, !this.coolant, this.wood);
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
      ok += f.type === 'knurl' ? (this.knurl[i] ? 1 : 0) : this.pitch[i] === f.pitch && this.threadDepth[i] >= THREAD_DEPTH * f.pitch / 10 * .98;
    }
    return ok / (hi - lo + 1) >= .9;
  }
  // the bar as machined so far, with threads and knurl teeth as real surface
  partGeometry() {
    if (this.bar) return solidOnly(this.bar.geometry().clone().rotateZ(Math.PI / 2)); // exported along Y, like the round bar
    if (this.bored()) return solidOnly(shellGeometry(this.radii, this.bore, { dz: DZ, segments: 192 })); // watertight, with its bore
    // the finest pitch sets the count: as many points per tooth as the 2 mm default (288 round the bar)
    const pitches = [...new Set(this.knurl)].filter(Boolean).map(c => knurlSpec(c).pitch);
    const segments = pitches.length ? Math.round(288 * .2 / Math.min(...pitches)) : 96;
    return solidOnly(barGeo(this.radii, { depth: this.threadDepth, pitch: this.pitch, knurl: this.knurl, segments }));
  }
  // what the measuring tools touch
  surface(z) {
    if (z < 0 || z > LEN) return { r: 0, depth: 0, pitch: 0 };
    const i = Math.min(SLICES - 1, Math.floor(z / DZ));
    return { r: this.radii[i], depth: this.threadDepth[i], pitch: this.pitch[i] };
  }

  // see inside: the bore gets a darker lining, or a hole in wood is the same colour as the cut face around it
  lineBore() {
    if (this.liner) { this.stockMesh.remove(this.liner); this.liner.geometry.dispose(); this.liner = null; }
    if (!this.cutaway || this.bar || !this.bored()) return;
    const pts = [];
    for (let i = 0; i < this.bore.length; i++) {
      const r = this.bore[i] * .99;
      if (!pts.length || Math.abs(pts[pts.length - 1].x - r) > 1e-4 || i === this.bore.length - 1) pts.push(new THREE.Vector2(r, i * DZ), new THREE.Vector2(r, (i + 1) * DZ));
    }
    this.liner = mesh(new THREE.LatheGeometry(pts, 48, Math.PI, Math.PI), this.linerMat, this.stockMesh); // the half that is kept
    this.liner.castShadow = false;
  }

  // heat colour of one shell vertex: the bore wall is judged against the bore target, the outside against the radii target
  shellHeat(x, y, z) {
    const i = Math.min(SLICES - 1, Math.max(0, Math.floor(y / DZ))), rr = Math.hypot(x, z);
    return Math.abs(rr - this.bore[i]) < Math.abs(rr - this.radii[i])
      ? heatColor(this.bore[i], this.targetBore[i], this.tolerance)
      : heatColor(this.radii[i], this.targetRadii[i], this.tolerance);
  }
  rebuild() {
    this.lineBore();
    this.fin.update(); // the finish texture follows the cuts
    if (this.bar) { // grid mesh: axis along X, the offset is in barGroup
      this.stockMesh.geometry = this.bar.geometry();
      this.stockMesh.rotation.z = 0;
      this.woodAxis('x');
      for (const m of [...this.knurls.children]) { m.geometry.dispose(); this.knurls.remove(m); }
      this.dirty = false;
      return;
    }
    if (this.bored()) { // hollow: the shell, with the see-inside wedge when asked for
      swapGeo(this.stockMesh, shellGeometry(this.radii, this.bore, { dz: DZ, segments: 96, cut: this.cutaway ? Math.PI : 0 }));
      if (this.heated) { const p = this.stockMesh.geometry.attributes.position; paint(this.stockMesh.geometry, v => this.shellHeat(p.getX(v), p.getY(v), p.getZ(v))); }
      this.woodAxis('y');
      for (const m of [...this.knurls.children]) { m.geometry.dispose(); this.knurls.remove(m); }
      this.fin.update();
      this.dirty = false;
      return;
    }
    const slices = [], color = i => heatColor(this.radii[i], this.targetRadii[i], this.tolerance);
    const geo = barGeo(this.radii, { depth: this.threadDepth, pitch: this.pitch, slices, key: this.heated ? color : undefined });
    if (this.heated) paint(geo, v => color(slices[Math.floor(v / 97)]));
    swapGeo(this.stockMesh, geo);
    this.woodAxis('y');
    for (const m of [...this.knurls.children]) { m.geometry.dispose(); this.knurls.remove(m); }
    for (let i = 0, from = -1; !this.heated && i <= SLICES; i++) {
      const same = i < SLICES && this.knurl[i] && from >= 0 && this.knurl[i] === this.knurl[from] && Math.abs(this.radii[i] - this.radii[from]) < .005;
      if (from >= 0 && !same) {
        const r = this.radii[from] + .006, len = (i - from) * DZ, step = knurlSpec(this.knurl[from]).pitch * 1.4; // .28 cm on screen for the .2 cm pitch
        const g = new THREE.CylinderGeometry(r, r, len, 96, 1, true), uv = g.attributes.uv;
        for (let v = 0; v < uv.count; v++) uv.setXY(v, uv.getX(v) * Math.round(r * 2 * Math.PI / step), uv.getY(v) * len / step);
        const m = mesh(g, this.knurlMaterial(this.knurl[from]), this.knurls);
        m.rotation.z = -Math.PI / 2;
        m.position.x = from * DZ + len / 2;
        from = -1;
      }
      if (from < 0 && i < SLICES && this.knurl[i]) from = i;
    }
    this.dirty = false;
  }
  step(dt) {
    if (this.rpm > this.rpmCap()) this.rpm = this.rpmCap(); // the bar may have grown or the tool changed
    if (this.rpm > 50) this.indexed = false; // the spindle runs again: the part is no longer held
    const spin = this.rpm / 60 * Math.PI * 2 * dt * .25; // slowed so the spin reads on screen
    this.stockPivot.rotation.x += spin;
    this.chuckGroup.rotation.x += spin;
    this.stockMesh.rotation.x = this.cutaway ? -this.stockPivot.rotation.x - .75 * Math.PI : 0; // the removed half stays facing up and front, toward the camera
    if (this.cycle) this.rpm > 50 ? this.runThread(dt) : this.stopCycle();
    if (this.feed) {
      // furthest toward the chuck that the turned tool can go at this X
      const ft = LATHE_TOOLS[this.toolKey], fk = kindOf(ft);
      const reach = fk === 'outside' ? Math.min(...[this.shape.edge, ...this.shape.holders].map(poly => lowest(poly, 1, this.chuckEnv() * K - this.toolX))) : 0;
      // inside tools feed to their own limit (the flute depth, or the bore's pilot end) and never into the part
      // a bowl's floor stops the drill's tip, and the boring insert's edge, short of the faceplate
      const stop = fk === 'drill' ? Math.max(this.stopZ, this.topZ() - ft.reach * K + 1e-4, this.holeFloor + 1e-4)
        : fk === 'boring' ? Math.min(this.toolZ, Math.max(this.stopZ, this.boreFloor(ft), this.holeFloor + ft.width * K / 2 + 1e-4))
          : Math.max(this.stopZ, -.5 * K, CHUCK_Z * K - reach + 1e-3); // a hair clear: the chuck test refuses touching
      const left = stop - this.toolZ, travel = this.feed.rate / 10 * this.rpm / 60 * dt * K; // long bars feed K times faster in engine cm
      const ok = this.move(Math.sign(left) * Math.min(Math.abs(left), travel), 0);
      if (!ok || this.rpm <= 50 || Math.abs(stop - this.toolZ) < 1e-4) this.feed = null;
    }
    this.idle += dt;
    if (this.idle > .15) this.strain = Math.max(0, this.strain - dt * 2);
    if (this.idle > .4) this.heat = Math.max(0, this.heat - dt * (this.coolant ? .6 : .2));
    const [vz, vx] = this.view(this.toolZ, this.toolX);
    this.carriage.position.set(vz, 0, vx);
    if (this.coolant && this.rpm > 50) emitSparks(this.group.position.x + vz, .3, vx + .15 / K, 1, 0x60a5fa);
    // the mesh is rebuilt at most 10 times a second: a 1 m bar has 10000 slices and a rebuild costs far more than a frame
    this.buildWait -= dt;
    if (this.dirty && this.buildWait <= 0) { this.rebuild(); this.buildWait = .1; }
  }
}
