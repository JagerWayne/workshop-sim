// Hobby desk lathe for small stock: same public interface as createMachine (machine.js), so main.js can swap it in.
// Engine frame: 1 unit = 1 cm of machine, bar axis +X, spindle at y 0 z 0, operator at +Z, bench top y -4.2.
// lathe.js draws the chuck drum and the three jaws; the chuck here is a shell over the drum that turns with spin.
// L = LEN / K is the stock length in view units; the bed, tailstock and lamp arm follow it.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { POST, ANGLE_MAX, LEN, K } from './config.js';

const MAT = {
  paint: new THREE.MeshStandardMaterial({ color: 0xf2c12e, metalness: .2, roughness: .5 }),  // machine yellow, the reference colour
  cast:  new THREE.MeshStandardMaterial({ color: 0xd9a51a, metalness: .2, roughness: .5 }),  // painted castings: bed, saddle, cross slide, tool post
  steel: new THREE.MeshStandardMaterial({ color: 0xc3cad2, metalness: .85, roughness: .28 }), // ground steel
  black: new THREE.MeshStandardMaterial({ color: 0x17191c, metalness: .05, roughness: .6 }),  // plastic, rubber, motor
  brass: new THREE.MeshStandardMaterial({ color: 0xc8973f, metalness: .9, roughness: .3 }),   // plates, pointers, lead screw threads
  green: new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: .35 }),                 // start button
  red:   new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: .35 }),                 // emergency stop
  glass: new THREE.MeshStandardMaterial({ color: 0xbfe9ff, roughness: .08, transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide }),
  tube:  new THREE.MeshStandardMaterial({ color: 0xf4f8ff, emissive: 0xe8f4ff, emissiveIntensity: 2.2, roughness: .3 }), // LED head
};
const TURN = 2 * Math.PI / .4; // handwheel: one turn per 4 mm of travel
const SPEED_MAX = 2000, SPEED_SET = 800; // dial scale in rpm; the pointer sits at the default speed
const dialAngle = rpm => (-135 + 270 * rpm / SPEED_MAX) * Math.PI / 180; // clockwise from twelve

// canvas textures and their materials are made once and reused on every rebuild
const canvasTex = (w, h, paint) => {
  const cv = Object.assign(document.createElement('canvas'), { width: w, height: h });
  paint(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
};
const LABEL = {};
const labelMat = (name, w, h, paint, roughness = .45) =>
  (LABEL[name] ??= new THREE.MeshStandardMaterial({ map: canvasTex(w, h, paint), roughness }));

const speedPaint = (g, w, h) => {
  g.fillStyle = '#e9e4d6'; g.beginPath(); g.arc(w / 2, h / 2, w / 2, 0, 7); g.fill();
  g.fillStyle = g.strokeStyle = '#1b1f24'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 26px sans-serif';
  for (let v = 0; v <= SPEED_MAX; v += 100) {
    const a = dialAngle(v), s = Math.sin(a), c = Math.cos(a), major = v % 500 === 0;
    g.lineWidth = major ? 5 : 2.5;
    g.beginPath(); g.moveTo(w / 2 + s * (major ? 92 : 104), h / 2 - c * (major ? 92 : 104)); g.lineTo(w / 2 + s * 120, h / 2 - c * 120); g.stroke();
    if (major) g.fillText(String(v), w / 2 + s * 80, h / 2 - c * 80);
  }
  g.font = 'bold 18px sans-serif'; g.fillText('RPM', w / 2, h / 2 + 84);
};
const brandPaint = (g, w, h) => {
  g.fillStyle = '#c8973f'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#7a5520'; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12);
  g.fillStyle = '#2a1d0b'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 40px sans-serif'; g.fillText('CORVANE', w / 2, h * .38);
  g.font = 'bold 20px sans-serif'; g.fillText('MICRO 100 · 3-JAW HOBBY LATHE', w / 2, h * .74);
};
const protractorPaint = (g, w, h) => {
  g.fillStyle = '#b6c0cc'; g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 2, 0, 7); g.fill();
  g.strokeStyle = g.fillStyle = '#0f172a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 34px sans-serif';
  for (let d = -ANGLE_MAX; d <= ANGLE_MAX; d += 5) {
    const sin = Math.sin(d * Math.PI / 180), cos = Math.cos(d * Math.PI / 180), inner = d % 15 ? 228 : 212;
    g.lineWidth = d ? 4 : 9;
    g.beginPath(); g.moveTo(w / 2 + sin * inner, h / 2 + cos * inner); g.lineTo(w / 2 + sin * 252, h / 2 + cos * 252); g.stroke();
    if (d % 15 === 0) g.fillText(String(Math.abs(d)), w / 2 + sin * 188, h / 2 + cos * 188);
  }
};

const bk = () => ({ paint: [], cast: [], steel: [], black: [], brass: [], green: [], red: [], glass: [], tube: [] });
const put = (b, key, geo) => (b[key].push(geo.index ? geo.toNonIndexed() : geo), b);
const rbox = (w, h, d, x, y, z, r = .12) =>
  new RoundedBoxGeometry(w, h, d, 2, Math.max(.01, Math.min(r, w / 2 - .01, h / 2 - .01, d / 2 - .01))).translate(x, y, z);
// cylinder centred at (x, y, z) along `axis`; rt = top radius (+Y), rb = bottom radius
function cyl(rt, rb, h, x, y, z, axis = 'y', seg = 20) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  if (axis === 'x') g.rotateZ(Math.PI / 2); // +Y -> -X, so rt sits at low X
  if (axis === 'z') g.rotateX(Math.PI / 2); // +Y -> +Z, so rt sits at high Z
  return g.translate(x, y, z);
}
// half round over the belt drive, flat side down on the headstock top
const dome = (r, len, x, y, z) => new THREE.CylinderGeometry(r, r, len, 28, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(x, y, z);
function ring(R, t, x, y, z, axis = 'z') {
  const g = new THREE.TorusGeometry(R, t, 8, 28);
  if (axis === 'x') g.rotateY(Math.PI / 2);
  return g.translate(x, y, z);
}
// handwheel parts with the axle along Z at (x, y, z); sideways turns the axle to X
function wheelParts(b, r, x, y, z, sideways) {
  const at = g => { if (sideways) g.rotateY(Math.PI / 2); return g.translate(x, y, z); };
  put(b, 'black', at(ring(r, .04, 0, 0, 0, 'z')));
  put(b, 'steel', at(cyl(.11, .11, .22, 0, 0, 0, 'z')));
  put(b, 'brass', at(new RoundedBoxGeometry(r * 1.8, .06, .06, 2, .02)));
  put(b, 'brass', at(new RoundedBoxGeometry(.06, r * 1.8, .06, 2, .02)));
}
// one merged mesh per material; layer 1 keeps the overhead camera from seeing the lamp and guard
function bake(parent, b, shadow = true, layer = 0) {
  for (const key in b) {
    if (!b[key].length) continue;
    const m = new THREE.Mesh(mergeGeometries(b[key], false), MAT[key]);
    m.castShadow = shadow && key !== 'glass';
    m.receiveShadow = key !== 'glass';
    if (layer) m.layers.set(layer);
    parent.add(m);
  }
}
// handwheel that turns about its own axle: returns the part that rotates
function handwheel(parent, x, y, z, r, sideways = false) {
  const frame = new THREE.Group();
  frame.position.set(x, y, z);
  if (sideways) frame.rotation.y = Math.PI / 2; // frame Z now points along X
  parent.add(frame);
  const g = new THREE.Group();
  frame.add(g);
  const b = bk();
  wheelParts(b, r, 0, 0, 0, false);
  bake(g, b, true);
  return g;
}

export function createDeskLathe(group, supported = false) {
  const e = supported ? 2.2 : 0;      // quill run out to the stock end
  const L = LEN / K;                  // stock length in view units
  const BX0 = -4.45, BX1 = L + 5.3;   // bed: headstock back to just past the tailstock handwheel
  const BL = BX1 - BX0, BCX = (BX0 + BX1) / 2;
  const TX = L + 3.2;                 // tailstock barrel face, beyond the saddle's furthest reach (L + 2.33 + its half-width)
  const LED = [L / 2, 4.5, -1.5];     // lamp head over the work; also the spotlight's source
  const root = new THREE.Group();
  group.add(root);

  /* ---------- static parts: one merged mesh per material ---------- */
  const ST = bk();
  // headstock with belt cover, motor behind it, guard hinge post on top
  put(ST, 'paint', rbox(3, 5.2, 2.6, -2.95, -.6, 0, .2));
  put(ST, 'paint', dome(1.2, 2, -3.3, 2, 0));
  put(ST, 'black', cyl(.9, .9, 2.6, -2.9, -1.9, -2));
  put(ST, 'paint', cyl(1, 1, .15, -2.9, -.5, -2));
  put(ST, 'steel', cyl(.07, .07, .45, -1.7, 2.2, 0));
  // operator face (z 1.3): speed dial knob with pointer, start, stop, emergency stop
  const a = dialAngle(SPEED_SET);
  put(ST, 'black', cyl(.33, .33, .15, -3.3, .45, 1.475, 'z', 32));
  put(ST, 'brass', new THREE.BoxGeometry(.06, .22, .03).translate(0, .2, 0).rotateZ(-a).translate(-3.3, .45, 1.56));
  put(ST, 'black', cyl(.28, .28, .08, -2.1, 1.0, 1.34, 'z'));
  put(ST, 'green', cyl(.22, .22, .2, -2.1, 1.0, 1.4, 'z'));
  put(ST, 'black', cyl(.28, .28, .08, -2.1, .4, 1.34, 'z'));
  put(ST, 'black', cyl(.22, .22, .2, -2.1, .4, 1.4, 'z'));
  put(ST, 'black', cyl(.2, .2, .3, -2.1, -.55, 1.45, 'z'));
  put(ST, 'red', cyl(.35, .35, .2, -2.1, -.55, 1.7, 'z'));
  root.add(new THREE.Mesh(new THREE.CircleGeometry(.75, 40).translate(-3.3, .45, 1.31), labelMat('speed', 256, 256, speedPaint, .5)));
  root.add(new THREE.Mesh(new THREE.PlaneGeometry(1.3, .36).translate(-3.3, 1.55, 1.34), labelMat('brand', 384, 106, brandPaint, .4)));

  // bed: flat cast bed with ways on the bench, feet, lead screw brackets, chip tray
  put(ST, 'cast', rbox(BL, .7, 3.4, BCX, -3.55, 0, .15));                 // y -3.9..-3.2
  for (const zc of [-.8, .8]) put(ST, 'steel', rbox(BL, .3, .3, BCX, -3.05, zc, .05)); // ways y -3.2..-2.9
  for (const x of [BX0 + .5, BX1 - .5]) for (const z of [-1.35, 1.35]) put(ST, 'black', cyl(.28, .28, .3, x, -4.05, z));
  for (const x of [BX0 + .3, BX1 - .3]) put(ST, 'cast', rbox(.4, 1, .45, x, -3.5, 2.05, .08));
  put(ST, 'steel', cyl(.1, .1, BL - .2, BCX, -3.78, 2.05, 'x'));         // feed rod
  const TRx0 = BX0 + .2, TRx1 = BX1 - .2, TRc = (TRx0 + TRx1) / 2, TRl = TRx1 - TRx0;
  put(ST, 'steel', rbox(TRl, .06, 1.05, TRc, -4.17, 2.9, .02));           // tray floor on the bench
  put(ST, 'steel', rbox(TRl, .6, .06, TRc, -3.9, 2.4, .02));
  put(ST, 'steel', rbox(TRl, .6, .06, TRc, -3.9, 3.45, .02));
  put(ST, 'steel', rbox(.06, .6, 1.05, TRx0, -3.9, 2.9, .02));
  put(ST, 'steel', rbox(.06, .6, 1.05, TRx1, -3.9, 2.9, .02));

  // tailstock: barrel on a narrow base, quill and live centre toward the stock, handwheel at the far end
  put(ST, 'cast', rbox(1.6, 2.5, 1.8, TX + .8, -1.95, 0, .2));           // base, y -3.2..-.7
  put(ST, 'paint', cyl(.8, .8, 1.6, TX + .8, 0, 0, 'x'));               // barrel, axis on the spindle line
  put(ST, 'steel', cyl(.42, .42, .9 + e, L + 3.05 - e / 2, 0, 0, 'x'));             // quill, L+2.6..L+3.5
  put(ST, 'brass', cyl(0, .38, .4, L + 2.4 - e, 0, 0, 'x'));                // live centre, tip at L+2.2
  wheelParts(ST, .5, TX + 1.9, 0, 0, true);
  bake(root, ST, true);

  // the lead screw turns with the spindle; it sits under the saddle on the front brackets
  const lead = new THREE.Group();
  lead.position.set(0, -3.45, 2.05);
  root.add(lead);
  const LS = bk();
  put(LS, 'steel', cyl(.13, .13, BL - .2, BCX, 0, 0, 'x'));
  for (const s of [1, -1]) put(LS, 'brass', rbox(BL - .2, .04, .05, BCX, s * .135, 0, .01));
  bake(lead, LS, false);

  /* ---------- saddle (x = z), apron and saddle wheel ---------- */
  const sad = new THREE.Group();
  root.add(sad);
  const P = bk();
  put(P, 'cast', rbox(1.3, .4, 2, 0, -2.7, 0, .08));                    // saddle, y -2.9..-2.5
  put(P, 'paint', rbox(1.3, .45, .5, 0, -2.78, 1.25, .08));             // apron
  bake(sad, P, true);
  const hwS = handwheel(sad, -.45, -2.85, 1.6, .3);                     // on the apron, turns with z

  /* ---------- cross slide, compound and small tool post (x = z, y = x) ---------- */
  const crs = new THREE.Group();
  root.add(crs);
  const C = bk();
  put(C, 'cast', rbox(1, .35, 4.2, 0, -2.325, 1.2, .08));               // top y -2.15, z -.9..3.3
  bake(crs, C, true);
  const hwX = handwheel(crs, .7, -2.35, 2.6, .22, true);                // at the operator end, turns with x

  const post = new THREE.Group();
  crs.add(post);
  const T = bk();
  put(T, 'cast', rbox(.8, .6, 1.8, 0, -1.85, 2.5, .08));               // compound slide, y -2.15..-1.55
  put(T, 'steel', cyl(.28, .28, 1, 0, -1.05, POST));                    // pillar, y -1.55..-.55
  bake(post, T, true);
  const fdW = handwheel(post, 0, -1.85, 3.5, .24);                      // compound feed, turns with x

  const swivel = new THREE.Group();     // the holder block turns about the post axis
  swivel.position.z = POST;
  post.add(swivel);
  const W = bk();
  put(W, 'steel', rbox(.9, .75, .9, 0, -.175, 0, .06));                 // four-way block, top y .2
  for (const sx of [-.3, .3]) for (const sz of [-.3, .3]) put(W, 'black', cyl(.07, .07, .12, sx, .26, sz));
  put(W, 'black', cyl(.055, .055, .7, .3, .25, 0, 'x'));                // clamp handle
  put(W, 'brass', rbox(.05, .04, .5, 0, -.5, .85, .01));                // pointer over the dial
  bake(swivel, W, true);
  post.add(new THREE.Mesh(new THREE.CircleGeometry(1, 48, Math.PI, Math.PI).rotateX(-Math.PI / 2).translate(0, -.545, POST),
    labelMat('protractor', 512, 512, protractorPaint, .5)));

  /* ---------- chuck shell: covers lathe.js's drum (r 1.75), jaws stay the engine's (r 1.95 limit) ---------- */
  const chuck = new THREE.Group();      // turns with spin, like the engine's chuck
  root.add(chuck);
  const H = bk();
  put(H, 'steel', cyl(1.85, 1.85, .635, -1.1025, 0, 0, 'x', 48));       // x -1.42..-.785
  for (const deg of [60, 180, 300]) {                                   // key sockets, between the jaws
    const t = deg * Math.PI / 180;
    put(H, 'black', cyl(.13, .13, .06, -.79, 1.3 * Math.cos(t), 1.3 * Math.sin(t), 'x', 12));
  }
  for (const t of [0, 2 * Math.PI / 3, 4 * Math.PI / 3]) {             // master-jaw slots, under the engine jaws
    put(H, 'black', new THREE.BoxGeometry(.04, 1.35, .2).translate(-.78, 1.12, 0).rotateX(t));
  }
  bake(chuck, H, true);

  /* ---------- safety guard: transparent arc from the top, over the back, to the lower rear (layer 1) ---------- */
  const GD = bk();
  put(GD, 'glass', new THREE.CylinderGeometry(2.35, 2.35, 1.85, 40, 1, true, Math.PI / 2, 5 * Math.PI / 6)
    .rotateZ(Math.PI / 2).translate(-1.025, 0, 0));
  bake(root, GD, false, 1);

  /* ---------- lamp: gooseneck post on the bed back, arm over the work, LED head (layer 1) ---------- */
  const lampGroup = new THREE.Group();
  root.add(lampGroup);
  const LP = bk();
  const armX0 = -4.2, armX1 = LED[0] - .6;
  put(LP, 'tube', new RoundedBoxGeometry(1.2, .16, .5, 2, .05).translate(LED[0], LED[1], LED[2]));
  put(LP, 'black', cyl(.08, .08, 7.7, armX0, .65, -1.5));
  put(LP, 'black', cyl(.07, .07, armX1 - armX0, (armX0 + armX1) / 2, LED[1], LED[2], 'x'));
  bake(lampGroup, LP, false, 1);

  return {
    dispose() {
      group.remove(root);
      root.traverse(o => o.geometry?.dispose());
    },
    setLamp(on) { lampGroup.visible = on; },
    tubeCentre: LED,
    // angle (radians) swivels the holder about the post axis; the carriage moves so the tip stays put
    update(z, x, spin, hidePost, angle = 0, shift = 0) {
      const cz = Math.max(-.5, z + POST * Math.sin(angle));
      sad.position.x = cz;
      post.position.x = z + POST * Math.sin(angle) - cz;
      crs.position.set(cz, 0, x + shift + POST * (Math.cos(angle) - 1));
      swivel.rotation.y = angle;
      post.visible = !hidePost;
      hwS.rotation.z = -z * TURN;
      hwX.rotation.z = -x * TURN;
      fdW.rotation.z = -x * TURN;
      lead.rotation.x = spin;
      chuck.rotation.x = spin;
    },
  };
}
