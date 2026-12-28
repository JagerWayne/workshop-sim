// Scroll chuck (3 or 4 jaw) for the lathe. Spindle along local +X, jaw tips at x = 0, body toward -X.
import * as THREE from 'three';
import { CHUCK_R } from './config.js';

const FACE = -.25;            // front face of the body; the jaws stand on it up to x = 0
const BACK = -.85;
const BORE = .42;             // centre bore radius
const H0 = .42;               // hard jaw radial length from its gripping face
const LIMIT = CHUCK_R - .03;  // nothing passes the rim
const KEY_X = -.55;           // key sockets sit mid-body

// Shared across both chucks, so dispose() never frees them.
const STEEL = new THREE.MeshStandardMaterial({ color: 0xc4ccd5, metalness: .8, roughness: .42, side: THREE.DoubleSide });
const HARD = new THREE.MeshStandardMaterial({ color: 0xc8ced6, metalness: .9, roughness: .28 });
const DARK = new THREE.MeshStandardMaterial({ color: 0x2a2f36, metalness: .4, roughness: .6 });

// Collects geometry under one material so each material costs a single draw call.
class Merge {
  constructor() { this.p = []; this.n = []; this.i = []; this.v = 0; }
  add(geom, m) {
    const pos = geom.attributes.position, nor = geom.attributes.normal;
    const nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3();
    for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k).applyMatrix4(m); this.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(nor, k).applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z);
    }
    const idx = geom.index ? geom.index.array : null;
    for (let k = 0, c = idx ? idx.length : pos.count; k < c; k++) this.i.push((idx ? idx[k] : k) + this.v);
    this.v += pos.count;
    geom.dispose();
    return this;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setIndex(this.i);
    return g;
  }
}

// Frame of the radial direction at angle a (from +Y toward +Z): local X = spindle, Y = radial, Z = tangential.
// Columns form a proper rotation, so geometry keeps its winding.
function frame(a) {
  return new THREE.Matrix4().makeBasis(
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, Math.cos(a), Math.sin(a)),
    new THREE.Vector3(0, -Math.sin(a), Math.cos(a)));
}

// Hard jaw in its own frame: gripping face at y = 0, sawtooth teeth running across the jaw, stepped and chamfered outer end.
function hardJawGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-.2, 0);
  for (let i = 0; i < 4; i++) { s.lineTo(-.2 + .05 * i + .025, .03); s.lineTo(-.2 + .05 * (i + 1), 0); }
  s.lineTo(0, H0 - .05); s.lineTo(-.05, H0); s.lineTo(-.1, H0); s.lineTo(-.1, H0 - .08); s.lineTo(-.2, H0 - .08);
  return new THREE.ExtrudeGeometry(s, { depth: .34, bevelEnabled: false }).translate(0, 0, -.17);
}

// Builds a chuck with n jaws (3 or 4). Returns { group, setJaws, sockets, dispose }.
export function createChuck(n) {
  const group = new THREE.Group();
  const steel = new Merge(), dark = new Merge();

  // Body: one lathe surface with chamfered rim and a through bore.
  const profile = [[BORE, BACK], [CHUCK_R - .05, BACK], [CHUCK_R, BACK + .05], [CHUCK_R, FACE - .05], [CHUCK_R - .05, FACE], [BORE, FACE], [BORE, BACK]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  // The lathe revolves about Y; this turns the profile's axial coordinate onto X.
  steel.add(new THREE.LatheGeometry(profile, 48), new THREE.Matrix4().makeRotationZ(-Math.PI / 2));

  // Concentric grooves on the face, raised a hair so they read against the flat face without z-fighting.
  const faceRot = new THREE.Matrix4().makeRotationY(Math.PI / 2); // circles in XY onto the YZ face, normal +X
  const onFace = new THREE.Matrix4().makeTranslation(FACE + .004, 0, 0).multiply(faceRot);
  for (const r of [1.2, 1.5, 1.78]) dark.add(new THREE.RingGeometry(r, r + .03, 64), onFace);

  for (let k = 0; k < n; k++) {
    const a = 2 * Math.PI * k / n, m = frame(a);
    // Slot walls on both sides of the master jaw.
    for (const z of [-.225, .225]) dark.add(new THREE.BoxGeometry(.012, LIMIT - BORE, .03).translate(FACE + .002, (LIMIT + BORE) / 2, z), m);
    // Counterbored mounting hole between the jaws: dark bottom, lighter lip.
    const hm = frame(a + Math.PI / n);
    const hole = new THREE.Matrix4().makeTranslation(FACE + .002, 1.0, 0).multiply(faceRot);
    dark.add(new THREE.CircleGeometry(.1, 20), hm.clone().multiply(hole));
    steel.add(new THREE.RingGeometry(.1, .15, 20), hm.clone().multiply(hole));
    // Square key socket on the rim, its opening facing outward along the jaw.
    dark.add(new THREE.BoxGeometry(.16, .04, .16).translate(KEY_X, CHUCK_R, 0), m);
  }

  group.add(new THREE.Mesh(steel.geometry(), STEEL), new THREE.Mesh(dark.geometry(), DARK));

  // Jaws move radially; master jaw (steel) and hard jaw (serrated) share one group per jaw.
  const masterGeo = new THREE.BoxGeometry(.1, 1, .42).translate(FACE, .5, 0);
  const hardGeo = hardJawGeometry();
  const jaws = [], sockets = [];
  for (let k = 0; k < n; k++) {
    const a = 2 * Math.PI * k / n;
    const grp = new THREE.Group();
    grp.quaternion.setFromRotationMatrix(frame(a));
    const master = new THREE.Mesh(masterGeo, STEEL), hard = new THREE.Mesh(hardGeo, HARD);
    grp.add(master, hard);
    group.add(grp);
    jaws.push({ grp, master, hard, a });

    // Sockets point radially outward so a key can be aimed straight in.
    const s = new THREE.Object3D();
    s.position.set(KEY_X, CHUCK_R * Math.cos(a), CHUCK_R * Math.sin(a));
    s.quaternion.setFromRotationMatrix(frame(a));
    group.add(s);
    sockets.push(s);
  }

  // contacts[k]: radial distance from the spindle axis to jaw k's gripping face. The master jaw runs from there to the rim and the hard jaw is shortened once there is no room left for it.
  function setJaws(contacts) {
    jaws.forEach((j, k) => {
      const c = THREE.MathUtils.clamp(contacts[k], .05, CHUCK_R - .15);
      j.grp.position.set(0, c * Math.cos(j.a), c * Math.sin(j.a));
      j.master.scale.y = LIMIT - c;
      j.hard.scale.y = Math.min(1, (LIMIT - c) / H0);
    });
  }
  setJaws(new Array(n).fill(1));

  function dispose() {
    const geos = new Set();
    group.traverse(o => { if (o.geometry) geos.add(o.geometry); });
    geos.forEach(g => g.dispose());
  }

  return { group, setJaws, sockets, dispose };
}
