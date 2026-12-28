// Scroll chuck (3 or 4 jaw) for the lathe. Spindle along local +X; jaw tips at x = 0 (CHUCK_Z in the lathe), body toward -X.
import * as THREE from 'three';
import { CHUCK_R, CHUCK_BODY_R, CHUCK_JAW_R } from './config.js';

const FACE = -.65;            // front face of the body; the jaws stand on it up to x = 0
const BACK = -1.2;            // back of the body, against the headstock
const BODY_R = CHUCK_BODY_R;  // body radius; the jaws overhang it
const BORE = .42;             // centre bore radius
const JAW_R = CHUCK_JAW_R;    // jaw radial length from its gripping face; fixed, so jaws only slide
const JAW_W = .56;            // jaw width across the slot
const MASTER_TOP = FACE + .04; // master jaw top sits just proud of the face: a visible joint under the hard jaw
const KEY_X = (FACE + BACK) / 2;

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

// Hard jaw in (axial x, radial y) with three risers that each carry serrated teeth. Risers step outward and rise axially,
// so the outer step is the tallest; the chamfered tip sits at x = 0.
function hardJawGeometry() {
  const B = MASTER_TOP;
  const s = new THREE.Shape();
  // serrations along a riser at radial y = yb from x0 to x1: V teeth cut into the riser
  const teeth = (x0, yb, x1) => {
    const m = Math.max(1, Math.round((x1 - x0) / .06)), p = (x1 - x0) / m, d = .03;
    for (let i = 0; i < m; i++) { s.lineTo(x0 + (i + .5) * p, yb + d); s.lineTo(x0 + (i + 1) * p, yb); }
  };
  s.moveTo(B, 0);
  teeth(B, 0, -.22);
  s.lineTo(-.22, .22); teeth(-.22, .22, -.1);
  s.lineTo(-.1, .42); teeth(-.1, .42, 0);
  s.lineTo(0, .55); s.lineTo(-.05, JAW_R); s.lineTo(B, JAW_R); s.closePath();
  const hard = new Merge().add(new THREE.ExtrudeGeometry(s, { depth: JAW_W, bevelEnabled: false }).translate(0, 0, -JAW_W / 2), new THREE.Matrix4());
  // two counterbored socket-head bolts on the upper step, one each side
  const bolt = new THREE.CylinderGeometry(.07, .07, .04, 16).rotateZ(Math.PI / 2);
  for (const z of [-.18, .18]) hard.add(bolt.clone().translate(-.08, .32, z), new THREE.Matrix4());
  return hard.geometry();
}

// Builds a chuck with n jaws (3 or 4). Returns { group, setJaws, sockets, dispose }.
export function createChuck(n) {
  const group = new THREE.Group();
  const steel = new Merge(), dark = new Merge();

  // Body: one lathe surface with chamfered rim and a through bore.
  const profile = [[BORE, BACK], [BODY_R - .05, BACK], [BODY_R, BACK + .05], [BODY_R, FACE - .05], [BODY_R - .05, FACE], [BORE, FACE], [BORE, BACK]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  // The lathe revolves about Y; this turns the profile's axial coordinate onto X.
  steel.add(new THREE.LatheGeometry(profile, 48), new THREE.Matrix4().makeRotationZ(-Math.PI / 2));

  // Concentric grooves on the face, raised a hair so they read against the flat face without z-fighting.
  const faceRot = new THREE.Matrix4().makeRotationY(Math.PI / 2); // circles in XY onto the YZ face, normal +X
  const onFace = new THREE.Matrix4().makeTranslation(FACE + .004, 0, 0).multiply(faceRot);
  for (const r of [1.2, 1.5, 1.8]) dark.add(new THREE.RingGeometry(r, r + .03, 64), onFace);

  for (let k = 0; k < n; k++) {
    const a = 2 * Math.PI * k / n, m = frame(a);
    // T-slot: dark walls either side of the master jaw
    for (const z of [-JAW_W / 2 - .03, JAW_W / 2 + .03]) dark.add(new THREE.BoxGeometry(.012, BODY_R - BORE, .03).translate(FACE + .002, (BODY_R + BORE) / 2, z), m);
    // counterbored mounting hole between the jaws: dark bottom, lighter lip
    const hm = frame(a + Math.PI / n);
    const hole = new THREE.Matrix4().makeTranslation(FACE + .002, 1.0, 0).multiply(faceRot);
    dark.add(new THREE.CircleGeometry(.1, 20), hm.clone().multiply(hole));
    steel.add(new THREE.RingGeometry(.1, .15, 20), hm.clone().multiply(hole));
    // rim key socket: bright bezel, dark opening facing outward along the jaw
    steel.add(new THREE.BoxGeometry(.24, .06, .24).translate(KEY_X, BODY_R, 0), m);
    dark.add(new THREE.BoxGeometry(.14, .08, .14).translate(KEY_X, BODY_R + .01, 0), m);
  }

  group.add(new THREE.Mesh(steel.geometry(), STEEL), new THREE.Mesh(dark.geometry(), DARK));

  // Jaws slide radially; each is a fixed-size master (steel) plus a stepped hard jaw (serrated, bolted).
  const masterGeo = new THREE.BoxGeometry(FACE + .04 - (FACE - .1), JAW_R, JAW_W).translate(FACE - .03, JAW_R / 2, 0);
  const hardGeo = hardJawGeometry();
  const jaws = [], sockets = [];
  for (let k = 0; k < n; k++) {
    const a = 2 * Math.PI * k / n;
    const grp = new THREE.Group();
    grp.quaternion.setFromRotationMatrix(frame(a));
    const master = new THREE.Mesh(masterGeo, STEEL), hard = new THREE.Mesh(hardGeo, HARD);
    grp.add(master, hard);
    group.add(grp);
    jaws.push({ grp, a });

    // Sockets point radially outward so a key can be aimed straight in.
    const s = new THREE.Object3D();
    s.position.set(KEY_X, BODY_R * Math.cos(a), BODY_R * Math.sin(a));
    s.quaternion.setFromRotationMatrix(frame(a));
    group.add(s);
    sockets.push(s);
  }

  // contacts[k]: radial distance from the spindle axis to jaw k's gripping face. Jaws never change size; the
  // contact is clamped so the whole jaw stays inside CHUCK_R.
  function setJaws(contacts) {
    jaws.forEach((j, k) => {
      const c = THREE.MathUtils.clamp(contacts[k], .05, CHUCK_R - JAW_R);
      j.grp.position.set(0, c * Math.cos(j.a), c * Math.sin(j.a));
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
