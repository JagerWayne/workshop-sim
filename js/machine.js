// Benchtop engine lathe body: headstock, bed, tailstock, carriage, tool post, chip tray and work lamp.
// Procedural only. Group-local units, 1 unit = 1 cm. Bar axis = +X, operator at +Z.
// The chuck, stock and cutting tool are drawn by lathe.js and are not repeated here.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const MAT = {
  paint: new THREE.MeshStandardMaterial({ color: 0x6b7f6e, metalness: .25, roughness: .6 }),   // machine paint, green-grey
  steel: new THREE.MeshStandardMaterial({ color: 0xaeb6bf, metalness: .85, roughness: .3 }),    // ground steel
  black: new THREE.MeshStandardMaterial({ color: 0x16181b, metalness: .05, roughness: .55 }),   // plastic and rubber
  brass: new THREE.MeshStandardMaterial({ color: 0xc8973f, metalness: .9, roughness: .3 }),     // plates and spokes
  bulb:  new THREE.MeshStandardMaterial({ color: 0xfff1c1, emissive: 0xffcf70, emissiveIntensity: 1.5, roughness: .4 }),
};
const TURN = 2 * Math.PI / .4; // handwheel: one turn per 4 mm of travel

const bucket = () => ({ paint: [], steel: [], black: [], brass: [] });
const put = (bk, key, geo) => (bk[key].push(geo), bk);
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
// cylinder centred at (x, y, z) running along `axis`; rt = top radius, rb = bottom radius
function cyl(rt, rb, h, x, y, z, axis = 'y') {
  const g = new THREE.CylinderGeometry(rt, rb, h, 28);
  if (axis === 'x') g.rotateZ(Math.PI / 2); // +Y -> -X, so rt sits at low X
  if (axis === 'z') g.rotateX(Math.PI / 2); // +Y -> +Z, so rt sits at high Z
  return g.translate(x, y, z);
}
// ring in the plane normal to `axis` ('z' = facing the operator, 'x' = end of the tailstock)
function ring(R, t, x, y, z, axis = 'z') {
  const g = new THREE.TorusGeometry(R, t, 8, 40);
  if (axis === 'x') g.rotateY(Math.PI / 2);
  return g.translate(x, y, z);
}
// merge each material's geometry into one mesh
function bake(parent, bk, shadow) {
  for (const key in bk) {
    if (!bk[key].length) continue;
    const m = new THREE.Mesh(mergeGeometries(bk[key]), MAT[key]);
    m.castShadow = shadow;
    m.receiveShadow = true;
    parent.add(m);
  }
}
function handwheel(parent, x, y, z, r) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  const bk = bucket();
  put(bk, 'black', ring(r, .045, 0, 0, 0, 'z'));
  put(bk, 'steel', cyl(.12, .12, .25, 0, 0, 0, 'z'));
  put(bk, 'brass', box(r * 1.8, .07, .07, 0, 0, .2));
  put(bk, 'brass', box(.07, r * 1.8, .07, 0, 0, .2));
  bake(g, bk, true);
  return g; // rotates about its own axis, so the spokes show the turning
}

export function createMachine(group) {
  const root = new THREE.Group();
  group.add(root);

  /* ---------- static body (one merged mesh per material) ---------- */
  const S = bucket();
  // bed: x -4.6..13.6, top at -3.2; ways rise to -2.9; ribs on the back; feet at y -4.2
  put(S, 'paint', box(18.2, .7, 5.2, 4.5, -3.55, 0));
  for (const zc of [-1.15, 1.15]) put(S, 'steel', box(15.1, .3, .4, 6.05, -3.05, zc));
  for (const xc of [-2, 2, 6, 10]) put(S, 'paint', box(.25, .7, .2, xc, -3.55, -2.7));
  for (const xc of [-3.6, 11]) for (const zc of [-2, 2]) put(S, 'black', box(.6, .3, .6, xc, -4.05, zc));

  // headstock: front face at x -1.5, spindle axis at y 0, z 0
  put(S, 'paint', box(3.1, 5.4, 4, -3.05, -.5, 0));
  put(S, 'paint', box(1.8, .8, 2.6, -3.5, 2.6, 0));            // motor cover
  put(S, 'steel', cyl(1.05, 1.05, .1, -1.45, 0, 0, 'x'));      // spindle nose, behind the chuck drum
  put(S, 'brass', box(1.6, 1.4, .06, -3.1, 1.3, 2.03));         // speed plate on the operator face
  for (const xc of [-3.2, -2.7]) {
    put(S, 'black', cyl(.1, .1, .5, xc, -.6, 2.25, 'z'));      // gear levers
    put(S, 'black', cyl(.16, .16, .12, xc, -.6, 2.56, 'z'));   // lever knobs
  }

  // tailstock parked at x >= 10: quill, live centre (tip at x 10.0), body, handwheel
  put(S, 'paint', box(2.6, 3.9, 2.2, 12.3, -.95, 0));
  put(S, 'black', cyl(.06, .06, .9, 12.3, 1.06, 0, 'x'));      // clamp lever
  put(S, 'steel', cyl(.45, .45, .6, 10.7, 0, 0, 'x'));         // quill
  put(S, 'steel', cyl(0, .4, .4, 10.2, 0, 0, 'x'));            // live centre
  put(S, 'black', ring(.75, .06, 13.9, 0, 0, 'x'));
  put(S, 'black', cyl(.18, .18, .25, 13.75, 0, 0, 'x'));
  put(S, 'brass', cyl(.05, .05, 1.5, 13.9, 0, 0, 'y'));
  put(S, 'brass', cyl(.05, .05, 1.5, 13.9, 0, 0, 'z'));

  // feed rod at the front; brackets tie both rods to the bed
  put(S, 'steel', cyl(.13, .13, 15.1, 6.05, -3.75, 2.85, 'x'));
  for (const xc of [-1.2, 12.8]) put(S, 'black', box(.3, .9, .3, xc, -3.6, 2.7));

  // chip tray in front of the bed, clear of the bed and the saddle
  put(S, 'steel', box(14, .15, 1, 5.5, -4.125, 3.7));
  put(S, 'steel', box(14, .6, .05, 5.5, -3.75, 3.175));
  put(S, 'steel', box(14, .6, .05, 5.5, -3.75, 4.175));
  put(S, 'steel', box(.05, .6, 1, -1.475, -3.75, 3.7));
  put(S, 'steel', box(.05, .6, 1, 12.475, -3.75, 3.7));
  bake(root, S, false);

  /* ---------- lead screw (turns with spin) ---------- */
  const lead = new THREE.Group();
  lead.position.set(0, -3.45, 2.85);
  root.add(lead);
  const L = bucket();
  put(L, 'steel', cyl(.13, .13, 15.1, 6.05, 0, 0, 'x'));
  for (const s of [1, -1]) put(L, 'brass', box(15.1, .04, .05, 6.05, s * .135, 0));
  bake(lead, L, false);

  /* ---------- saddle and apron (x = z), below y -2.5 ---------- */
  const sad = new THREE.Group();
  root.add(sad);
  const P = bucket();
  put(P, 'paint', box(1.7, .4, 3.2, 0, -2.7, 0));              // saddle, half-width .85
  put(P, 'paint', box(1.7, .4, .6, 0, -2.8, 1.9));             // apron
  bake(sad, P, true);
  const hwS = handwheel(sad, 0, -2.75, 2.35, .5);               // saddle wheel, turns with z

  /* ---------- cross slide and four-way tool post (x = z, y = x) ---------- */
  const crs = new THREE.Group();
  root.add(crs);
  const C = bucket();
  put(C, 'paint', box(1.4, .35, 3.9, 0, -2.325, 1.05));       // top at y -2.15
  bake(crs, C, true);
  const hwX = handwheel(crs, 0, -2.5, -1.05, .4);              // cross-slide wheel, turns with x

  // tool post starts at local z 1.8 (>= x + 1.75) and its top is y 0.2 (screws 0.3)
  const post = new THREE.Group();
  crs.add(post);
  const T = bucket();
  put(T, 'paint', box(1, .75, 2.1, 0, -1.775, 2.9));          // compound slide
  put(T, 'black', cyl(.22, .22, .25, 0, -1.775, 4.05, 'z'));    // its feed knob
  put(T, 'steel', cyl(.32, .32, .85, 0, -.975, 2.45));          // post pillar
  put(T, 'steel', box(1.2, .75, 1.2, 0, -.175, 2.45));          // square four-way block, z 1.85..3.05, top y 0.2
  for (const sx of [-.38, .38]) for (const sz of [2.1, 2.8]) put(T, 'black', cyl(.09, .09, .14, sx, .26, sz));
  put(T, 'black', cyl(.07, .07, .8, .35, .5, 2.45, 'x'));       // clamp handle
  bake(post, T, true);

  /* ---------- gooseneck work lamp, layer 1 so a top-down camera skips it ---------- */
  const lampMesh = (geo, mat, parent = root) => {
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    m.layers.set(1);
    parent.add(m);
    return m;
  };
  lampMesh(cyl(.4, .4, .15, 3, -3.125, -2.2), MAT.black);     // base on the bed
  const curve = new THREE.CatmullRomCurve3([[3, -3.05, -2.2], [3, -1, -2.6], [3, 1.5, -2.95], [3, 3.5, -3.1], [3, 4.2, -3.2]].map(p => new THREE.Vector3(...p)));
  lampMesh(new THREE.TubeGeometry(curve, 40, .07, 8), MAT.black);
  const head = new THREE.Group();
  head.position.set(3, 4.2, -3.2);
  head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -4.2, 3.2).normalize()); // aims at (3, 0, 0)
  root.add(head);
  lampMesh(cyl(.5, .3, .9, 0, 0, 0, 'z'), MAT.paint, head);   // shade, wide end toward the bar
  lampMesh(new THREE.SphereGeometry(.2, 16, 12).translate(0, 0, .4), MAT.bulb, head);

  return {
    update(z, x, spin, hidePost) {
      sad.position.x = z;
      crs.position.set(z, 0, x);
      post.visible = !hidePost;
      hwS.rotation.z = -z * TURN;
      hwX.rotation.z = -x * TURN;
      lead.rotation.x = spin;
    },
  };
}
