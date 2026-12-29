// Benchtop engine lathe body: headstock, bed, tailstock, carriage, tool post, chip tray and work lamp.
// Procedural only. Group-local units, 1 unit = 1 cm. Bar axis = +X, operator at +Z.
// The chuck, stock and cutting tool are drawn by lathe.js and are not repeated here.
import * as THREE from 'three';
import { POST, ANGLE_MAX, LEN, K } from './config.js';
import { createTailDrill } from './boremodels.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const MAT = {
  paint: new THREE.MeshStandardMaterial({ color: 0x6b7f6e, metalness: .25, roughness: .6 }),   // machine paint, green-grey
  steel: new THREE.MeshStandardMaterial({ color: 0xaeb6bf, metalness: .85, roughness: .3 }),    // ground steel
  black: new THREE.MeshStandardMaterial({ color: 0x16181b, metalness: .05, roughness: .55 }),   // plastic and rubber
  brass: new THREE.MeshStandardMaterial({ color: 0xc8973f, metalness: .9, roughness: .3 }),     // plates and spokes
  tube:  new THREE.MeshStandardMaterial({ color: 0xf4f8ff, emissive: 0xe8f4ff, emissiveIntensity: 2.2, roughness: .3 }), // cool white glow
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
// handwheel with spokes; returns the part that turns. sideways: axle along X instead of Z.
function handwheel(parent, x, y, z, r, sideways = false) {
  const frame = new THREE.Group();
  frame.position.set(x, y, z);
  if (sideways) frame.rotation.y = Math.PI / 2; // frame Z now points along X
  parent.add(frame);
  const g = new THREE.Group();
  frame.add(g);
  const bk = bucket();
  put(bk, 'black', ring(r, .045, 0, 0, 0, 'z'));
  put(bk, 'steel', cyl(.12, .12, .25, 0, 0, 0, 'z'));
  put(bk, 'brass', box(r * 1.8, .07, .07, 0, 0, .13)); // spokes sit on the hub face
  put(bk, 'brass', box(.07, r * 1.8, .07, 0, 0, .13));
  bake(g, bk, true);
  return g; // rotates about its own axle, so the spokes show the turning
}

// d = how much longer than the 8 cm stock the bed, tailstock and tray run (view units); stretched on every stock change
export function createMachine(group, supported = false) {
  const d = LEN / K - 8;
  const e = supported ? 2 : 0; // the quill runs out until the centre's point meets the stock end
  const root = new THREE.Group();
  group.add(root);

  /* ---------- static body (one merged mesh per material) ---------- */
  const S = bucket();
  // bed: x -4.6..13.6, top at -3.2; ways rise to -2.9; ribs on the back; feet at y -4.2
  put(S, 'paint', box(18.2 + d, .7, 5.2, 4.5 + d / 2, -3.55, 0));
  for (const zc of [-1.15, 1.15]) put(S, 'steel', box(15.1 + d, .3, .4, 6.05 + d / 2, -3.05, zc));
  for (const xc of [-2, 2, 6 + d / 2, 10 + d]) put(S, 'paint', box(.25, .7, .2, xc, -3.55, -2.7));
  for (const xc of [-3.6, 11 + d]) for (const zc of [-2, 2]) put(S, 'black', box(.6, .3, .6, xc, -4.05, zc));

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
  put(S, 'paint', box(2.6, 3.9, 2.2, 12.3 + d, -.95, 0));
  put(S, 'black', cyl(.06, .06, .9, 12.3 + d, 1.06, 0, 'x'));      // clamp lever
  put(S, 'steel', cyl(.45, .45, .6 + e, 10.7 + d - e / 2, 0, 0, 'x'));         // quill
  const CT = bucket(); put(CT, 'steel', cyl(0, .4, .4, 10.2 + d - e, 0, 0, 'x')); // live centre: own group, off when a drill or boring bar is in use
  put(S, 'black', ring(.75, .06, 13.9 + d, 0, 0, 'x'));
  put(S, 'black', cyl(.18, .18, .25, 13.75 + d, 0, 0, 'x'));
  put(S, 'brass', cyl(.05, .05, 1.5, 13.9 + d, 0, 0, 'y'));
  put(S, 'brass', cyl(.05, .05, 1.5, 13.9 + d, 0, 0, 'z'));

  // feed rod at the front; brackets tie both rods to the bed
  put(S, 'steel', cyl(.13, .13, 15.1 + d, 6.05 + d / 2, -3.75, 2.85, 'x'));
  for (const xc of [-1.2, 12.8 + d]) put(S, 'black', box(.3, .9, .3, xc, -3.6, 2.7));

  // chip tray in front of the bed, clear of the bed and the saddle
  put(S, 'steel', box(14 + d, .15, 1, 5.5 + d / 2, -4.125, 3.7));
  put(S, 'steel', box(14 + d, .6, .05, 5.5 + d / 2, -3.75, 3.175));
  put(S, 'steel', box(14 + d, .6, .05, 5.5 + d / 2, -3.75, 4.175));
  put(S, 'steel', box(.05, .6, 1, -1.475, -3.75, 3.7));
  put(S, 'steel', box(.05, .6, 1, 12.475 + d, -3.75, 3.7));
  bake(root, S, false);
  const centre = new THREE.Group(); root.add(centre); bake(centre, CT, false);
  const tail = createTailDrill(root);

  /* ---------- lead screw (turns with spin) ---------- */
  const lead = new THREE.Group();
  lead.position.set(0, -3.45, 2.85);
  root.add(lead);
  const L = bucket();
  put(L, 'steel', cyl(.13, .13, 15.1 + d, 6.05 + d / 2, 0, 0, 'x'));
  for (const s of [1, -1]) put(L, 'brass', box(15.1 + d, .04, .05, 6.05 + d / 2, s * .135, 0));
  bake(lead, L, false);

  /* ---------- saddle and apron (x = z), below y -2.5 ---------- */
  const sad = new THREE.Group();
  root.add(sad);
  const P = bucket();
  put(P, 'paint', box(1.7, .4, 3.2, 0, -2.7, 0));              // saddle, half-width .85
  put(P, 'paint', box(1.7, .4, .6, 0, -2.8, 1.9));             // apron
  bake(sad, P, true);
  const hwS = handwheel(sad, 0, -2.85, 2.4, .3);               // saddle wheel, top y -2.55 clears the slide, in front of the bed, turns with z

  /* ---------- cross slide and four-way tool post (x = z, y = x) ---------- */
  const crs = new THREE.Group();
  root.add(crs);
  const C = bucket();
  put(C, 'paint', box(1.4, .35, 4.9, 0, -2.325, 1.55));       // top at y -2.15, z -0.9..4.0
  bake(crs, C, true);
  const hwX = handwheel(crs, .95, -2.35, .4, .22, true);       // cross wheel on the side, clear of the saddle, turns with x

  // tool post starts at local z 1.8 (>= x + 1.75) and its top is y 0.2 (screws 0.3)
  const post = new THREE.Group();
  crs.add(post);
  const T = bucket();
  put(T, 'paint', box(1, .75, 2.1, 0, -1.775, 2.9));          // compound slide
  put(T, 'black', cyl(.22, .22, .25, 0, -1.775, 4.05, 'z'));    // its feed knob
  put(T, 'steel', cyl(.32, .32, .85, 0, -.975, 2.45));          // post pillar
  bake(post, T, true);

  // swivel holder: block, screws and handle turn over a fixed protractor dial
  const swivel = new THREE.Group();
  swivel.position.z = POST;
  post.add(swivel);
  const W = bucket();
  put(W, 'steel', box(1.2, .75, 1.2, 0, -.175, 0));            // four-way block, top y 0.2
  for (const sx of [-.38, .38]) for (const sz of [-.35, .35]) put(W, 'black', cyl(.09, .09, .14, sx, .26, sz));
  put(W, 'black', cyl(.07, .07, .8, .35, .25, 0, 'x'));         // clamp handle
  put(W, 'brass', box(.06, .04, .55, 0, -.5, .85));             // pointer over the dial
  bake(swivel, W, true);
  const face = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
  const g = face.getContext('2d');
  g.fillStyle = '#b6c0cc'; g.beginPath(); g.arc(256, 256, 254, 0, 7); g.fill();
  g.strokeStyle = g.fillStyle = '#0f172a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 34px sans-serif';
  for (let d = -ANGLE_MAX; d <= ANGLE_MAX; d += 5) {
    const sin = Math.sin(d * Math.PI / 180), cos = Math.cos(d * Math.PI / 180), inner = d % 15 ? 228 : 212;
    g.lineWidth = d ? 4 : 9;
    g.beginPath(); g.moveTo(256 + sin * inner, 256 + cos * inner); g.lineTo(256 + sin * 252, 256 + cos * 252); g.stroke();
    if (d % 15 === 0) g.fillText(String(Math.abs(d)), 256 + sin * 188, 256 + cos * 188);
  }
  const map = new THREE.CanvasTexture(face);
  map.colorSpace = THREE.SRGBColorSpace;
  const dial = new THREE.Mesh(new THREE.CircleGeometry(1.15, 48, Math.PI, Math.PI).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, roughness: .5 }));
  dial.position.set(0, -.545, POST);
  post.add(dial);

  /* ---------- fluorescent tube fixture: a channel on two posts behind the bed, the length of the machine.
     Layer 1, so a top-down camera skips it. The tube glows (emissive) and blooms on Medium and High. ---------- */
  const lampMesh = (geo, mat, parent = root) => {
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    m.layers.set(1);
    parent.add(m);
    return m;
  };
  const x0 = -4.6, x1 = 13.6 + d, TL = x1 - x0, xc = (x0 + x1) / 2, yT = 5, zT = -2.4; // bed top is y -3.2
  const fixture = new THREE.Group();
  root.add(fixture);
  lampMesh(new THREE.BoxGeometry(TL, .2, .7).translate(xc, yT + .1, zT), MAT.steel, fixture);     // channel
  for (const xp of [x0 + .3, x1 - .3]) lampMesh(new THREE.BoxGeometry(.18, yT + 3.2, .18).translate(xp, (yT - 3.2) / 2, zT), MAT.black, fixture); // posts on the bed
  const tube = lampMesh(new THREE.CylinderGeometry(.12, .12, TL, 16).rotateZ(Math.PI / 2).translate(xc, yT - .02, zT + .05), MAT.tube, fixture);

  return {
    // the shared MAT materials stay; this instance's geometry and dial texture go
    dispose() { group.remove(root); root.traverse(o => o.geometry?.dispose()); dial.material.map.dispose(); },
    setLamp(on) { fixture.visible = on; },
    tubeCentre: [xc, yT - .2, zT], // for the scene light; xc in group units
    // the tailstock: the live centre shows unless a drill or boring bar is in use; a drill (mm) rides on the axis at z
    setTail(centreOn, drillMm, z) { centre.visible = centreOn; tail.set(drillMm, z); },
    // angle (radians) swivels the holder about the post axis; the carriage moves so the tip stays put
    update(z, x, spin, hidePost, angle = 0, shift = 0) {
      const cz = Math.max(-.5, z + POST * Math.sin(angle));
      sad.position.x = cz;
      post.position.x = z + POST * Math.sin(angle) - cz; // the holder stays on the shank even when the saddle is at its end
      crs.position.set(cz, 0, x + shift + POST * (Math.cos(angle) - 1));
      swivel.rotation.y = angle;
      post.visible = !hidePost;
      hwS.rotation.z = -z * TURN;
      hwX.rotation.z = -x * TURN;
      lead.rotation.x = spin;
    },
  };
}
