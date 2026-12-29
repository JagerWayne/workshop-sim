// Drilling and boring on the powered lathe: a tailstock drill chuck with a twist drill, and a boring bar in the tool post.
// Procedural, one merged mesh per material, same style and units as lathemodels.js and machine.js (1 unit = 1 cm).
// Frame, shared by both parts: the cutting point (drill tip, or boring tip) is the origin, the work lies toward -X,
// the chuck sits toward +X (the tailstock side, as in machine.js). Drill: quill = how far the drill has gone into the
// bar past the free end face (mm), which moves the whole drill along X. Boring bar: holder along +Z, like lathemodels.js.
// Materials are module-level and shared; a handle disposes only its own geometries.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { POST } from './config.js';

const MAT = {
  steel: new THREE.MeshStandardMaterial({ color: 0xaeb6bf, metalness: .85, roughness: .3 }),  // ground steel: chuck body, drill, bar
  black: new THREE.MeshStandardMaterial({ color: 0x16181b, metalness: .05, roughness: .55 }), // knurled collar
  brass: new THREE.MeshStandardMaterial({ color: 0xc8973f, metalness: .9, roughness: .3 }),   // chuck jaws
  carbide: new THREE.MeshStandardMaterial({ color: 0x5b7083, metalness: .35, roughness: .35 }), // boring insert
  seat: new THREE.MeshStandardMaterial({ color: 0x111827, metalness: .2, roughness: .7 }),    // insert seat
};
const MM = .1;                 // mm -> cm
const TWIST = Math.PI;         // flutes turn half a revolution over the fluted length
const flat = g => (g.index ? g.toNonIndexed() : g);
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
// cylinder along X centred at xc; radius rLo at the low-X end, rHi at the high-X end
function cylX(rLo, rHi, h, xc) {
  return new THREE.CylinderGeometry(rHi, rLo, h, 28).rotateZ(-Math.PI / 2).translate(xc, 0, 0);
}
// fluted section along X from x0 to x0+len, radius r: two helical grooves that turn along the length
function flutes(r, len, x0) {
  const g = new THREE.CylinderGeometry(r, r, len, 16, 8, false);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const rho = Math.hypot(x, z), a = Math.atan2(z, x), twist = TWIST * y / len;
    const groove = .84 + .16 * (.5 - .5 * Math.cos(2 * (a - twist))); // 0.84 r in the groove, r on the land
    p.setXYZ(i, rho * groove * Math.cos(a), y, rho * groove * Math.sin(a));
  }
  g.computeVertexNormals();
  return g.rotateZ(-Math.PI / 2).translate(x0 + len / 2, 0, 0);
}
// one mesh per material; the group keeps no reference to the source parts
function bake(group, bk) {
  for (const k in bk) {
    if (!bk[k].length) continue;
    const m = new THREE.Mesh(mergeGeometries(bk[k].map(flat)), MAT[k]);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
}
// dispose only the geometry this group owns (materials are shared)
function freeGroup(group) {
  group.traverse(o => o.geometry && o.geometry.dispose());
  group.clear();
}
const bucket = () => ({ steel: [], black: [], brass: [], carbide: [], seat: [] });

/* ---------- 1. drill chuck and twist drill ---------- */
// diameter: drill diameter (mm, > 0). quill: how far the quill is extended, i.e. drilled depth (mm, >= 0).
// The drill is 5 x diameter of flute and a 118 degree point; the chuck sits behind the flutes.
export function drillParts(diameter) {
  if (!(diameter > 0)) throw new Error(`drill diameter must be above 0 mm, got ${diameter}`);
  const rd = diameter * MM / 2, P = .6 * rd, F = 5 * diameter * MM; // point height = r / tan 59 deg
  const xf = P + F;                                                    // chuck front: flutes end here
  const Rc = Math.max(1.2, rd + .9);                                   // chuck barrel radius
  const xb0 = xf + .8, xb1 = xb0 + 2.6;                                // nose 0.8 long, barrel 2.6 long
  const bk = bucket();
  bk.steel.push(cylX(0, rd, P, P / 2));                                // point, apex at the origin
  bk.steel.push(flutes(rd, F, P));                                     // fluted section
  bk.steel.push(cylX(.7 * Rc, Rc, .8, xf + .4));                       // nose
  bk.steel.push(cylX(Rc, Rc, 2.6, xb0 + 1.3));                         // barrel
  bk.black.push(cylX(Rc + .03, Rc + .03, 1.6, xb0 + 1.3));             // knurled band
  bk.steel.push(cylX(.8 * Rc, .5, 2.5, xb1 + 1.25));                   // taper shank into the quill
  for (const a of [0, 2 * Math.PI / 3, 4 * Math.PI / 3]) {             // three jaws at the nose
    const R = rd + .25;
    bk.brass.push(box(.4, .45, .45, xf + .25, R * Math.cos(a), R * Math.sin(a)));
  }
  return bk;
}
export function createDrillChuck({ diameter = 6, quill = 0 } = {}) {
  const group = new THREE.Group();
  group.name = 'drillChuck';
  let parts = null;
  const update = ({ diameter: d = diameter, quill: q = quill } = {}) => {
    if (d !== diameter || !parts) {
      const next = drillParts(d); // validates before anything changes
      freeGroup(group);
      parts = next;
      bake(group, parts);
      diameter = d;
    }
    if (!(q >= 0)) throw new Error(`quill extension must be 0 mm or more, got ${q}`);
    quill = q;
    group.position.set(-quill * MM, 0, 0); // drill point moves into the bar (toward -X) as the quill extends
    return handle;
  };
  const handle = {
    group,
    update,
    attach(parent) { parent.add(group); return handle; },
    dispose() { freeGroup(group); group.removeFromParent(); parts = null; },
  };
  update({ diameter, quill });
  return handle;
}
// tool-box view: same frame, quill retracted; def = { diameter } (mm), like buildLatheTool(key, def)
// The drill on the tailstock (both lathes). The chuck's point sits on the axis at z (view units, the lathe's own Z);
// diameter 0 hides it. Returns { set(diameterMm, z), dispose }. The quill stays where the machine draws it.
export function createTailDrill(parent) {
  const holder = new THREE.Group();
  holder.name = 'tailDrill';
  parent.add(holder);
  const chuck = createDrillChuck({ diameter: 6 }).attach(holder);
  let d = 6;
  return {
    set(mm, z) {
      holder.visible = mm > 0;
      if (mm > 0 && mm !== d) { chuck.update({ diameter: mm, quill: 0 }); d = mm; }
      holder.position.x = z;
    },
    dispose() { chuck.dispose(); holder.removeFromParent(); },
  };
}
export function buildDrillTool(key, def) {
  const h = createDrillChuck({ diameter: def.diameter, quill: 0 });
  h.group.name = key;
  return h.group;
}

/* ---------- 2. boring bar in the tool post ---------- */
// bar: bar diameter (mm). tip: cutting insert width (mm). Holder runs along +Z to the tool post (POST from machines.json).
export function boringParts(bar, tip) {
  if (!(bar > 0)) throw new Error(`boring bar diameter must be above 0 mm, got ${bar}`);
  if (!(tip > 0)) throw new Error(`boring tip width must be above 0 mm, got ${tip}`);
  const rb = bar * MM / 2, tw = tip * MM, t = Math.min(.12, tw * .5);
  const bk = bucket();
  // round bar along +Z from the tip plane to the tool post; its axis sits beside the tip so the edge reaches the origin
  const bar3 = new THREE.CylinderGeometry(rb, rb, POST, 24).rotateX(Math.PI / 2).translate(rb, 0, POST / 2);
  bk.steel.push(bar3);
  bk.seat.push(box(tw * 1.1, .05, tw * 1.1, -tw / 2, -t / 2 - .025, tw / 2));       // seat under the insert
  bk.carbide.push(box(tw, t, tw, -tw / 2, 0, tw / 2));                             // insert: corner at the origin
  return bk;
}
export function createBoringBar({ bar = 12, tip = 4 } = {}) {
  const group = new THREE.Group();
  group.name = 'boringBar';
  let shape = null;
  const update = ({ bar: b = bar, tip: tp = tip } = {}) => {
    if (b === bar && tp === tip && shape) return handle;
    const next = boringParts(b, tp); // validates before anything changes
    freeGroup(group);
    shape = next;
    bake(group, shape);
    bar = b; tip = tp;
    return handle;
  };
  const handle = {
    group,
    update,
    attach(parent) { parent.add(group); return handle; },
    dispose() { freeGroup(group); group.removeFromParent(); shape = null; },
  };
  update({ bar, tip });
  return handle;
}
// tool-box view: same frame as buildLatheTool; def = { bar, tip } (mm)
export function buildBoringTool(key, def) {
  const h = createBoringBar({ bar: def.bar, tip: def.tip });
  h.group.name = key;
  return h.group;
}
