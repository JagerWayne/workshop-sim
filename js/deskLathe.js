// Hobby desk lathe for small stock: same public interface as createMachine (machine.js), so main.js can swap it in.
// Engine frame: 1 unit = 1 cm of machine, bar axis +X, spindle at y 0 z 0, operator at +Z, bench top y -4.2.
// lathe.js draws the chuck drum and the three jaws, so the chuck here is a shell that covers the drum.
// Stock length is L = LEN / K in view units; the bed and tailstock follow it.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { POST, ANGLE_MAX, LEN, K } from './config.js';

const MAT = {
  paint: new THREE.MeshStandardMaterial({ color: 0x3e5a4f, metalness: .3, roughness: .55 }),  // painted cast iron, deep green
  cast:  new THREE.MeshStandardMaterial({ color: 0x59656d, metalness: .5, roughness: .45 }),  // grey iron: bed, chuck, saddle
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
  g.fillStyle = g.strokeStyle = '#1b1f24'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 24px sans-serif';
  for (let v = 0; v <= SPEED_MAX; v += 100) {
    const a = dialAngle(v), s = Math.sin(a), c = Math.cos(a), major = v % 500 === 0;
    g.lineWidth = major ? 5 : 2.5;
    g.beginPath(); g.moveTo(w / 2 + s * (major ? 92 : 100), h / 2 - c * (major ? 92 : 100)); g.lineTo(w / 2 + s * 116, h / 2 - c * 116); g.stroke();
    if (major) g.fillText(String(v), w / 2 + s * 74, h / 2 - c * 74);
  }
  g.font = 'bold 16px sans-serif'; g.fillText('RPM', w / 2, h / 2 + 46);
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
// handwheel with spokes; returns the part that turns about its own axle. sideways: axle along X.
function handwheel(parent, x, y, z, r, sideways = false) {
  const frame = new THREE.Group();
  frame.position.set(x, y, z);
  if (sideways) frame.rotation.y = Math.PI / 2; // frame Z now points along X
  parent.add(frame);
  const g = new THREE.Group();
  frame.add(g);
  const b = bk();
  put(b, 'black', ring(r, .04, 0, 0, 0, 'z'));
  put(b, 'steel', cyl(.11, .11, .22, 0, 0, 0, 'z'));
  put(b, 'brass', rbox(r * 1.8, .06, .06, 0, 0, .12, .02));
  put(b, 'brass', rbox(.06, r * 1.8, .06, 0, 0, .12, .02));
  bake(g, b, true);
  return g;
}

export function createDeskLathe(group) {
  const L = LEN / K;                  // stock length in view units
  const BX0 = -4.45, BX1 = L + 6.6;   // bed: headstock back to the tailstock handwheel
  const BL = BX1 - BX0, BCX = (BX0 + BX1) / 2;
  const TX = L + 3.2;                 // tailstock body face, beyond the saddle's furthest reach (L + 2.33)
  const LAMP = [-2.3, 3.55, -.6];      // LED head position, also the spotlight's source

  const root = new THREE.Group();
  group.add(root);

  /* ---------- static body: one merged mesh per material ---------- */
  const S = bk();
  // headstock: cast body with the belt cover on top, motor behind it
  put(S, 'paint', rbox(3, 5.2, 2.6, -2.95, -.6, 0, .35));
  put(S, 'paint', dome(1.2, 2, -3.3, 2, 0));
  put(S, 'black', cyl(.9, .9, 2.6, -3.6, -1.9, -1.9));
  put(S, 'paint', cyl(1, 1, .15, -3.6, -.5, -1.9));
  // speed dial, on/off and emergency stop on the operator face (z 1.3)
  put(S, 'black', cyl(.36, .36, .08, -2.3, .9, 1.34, 'z'));           // start bezel
  put(S, 'green', cyl(.3, .3, .2, -2.3, .9, 1.4, 'z'));
  put(S, 'black', cyl(.36, .36, .08, -2.3, -.5, 1.34, 'z'));          // stop bezel
  put(S, 'black', cyl(.3, .3, .2, -2.3, -.5, 1.4, 'z'));
  put(S, 'black', cyl(.2, .2, .3, -1.9, .2, 1.45, 'z'));              // e-stop stem
  put(S, 'red', cyl(.5, .5, .2, -1.9, .2, 1.7, 'z'));                 // e-stop head
  // lamp arm, from the belt cover to the LED head
  put(S, 'black', cyl(.07, .07, .5, -2.9, 3.25, -.6));
  bake(root, S, true);

  // speed knob: black knob with a brass pointer at the default speed
  const knob = bk();
  put(knob, 'black', cyl(.6, .6, .28, -3.4, .3, 1.55, 'z', 32));
  const a = dialAngle(SPEED_SET);
  put(knob, 'brass', new THREE.BoxGeometry(.08, .32, .03).translate(0, .36, 0).rotateZ(-a).translate(-3.4, .3, 1.7));
  bake(root, knob, false);
  const scale = new THREE.Mesh(new THREE.CircleGeometry(1, 40).translate(-3.4, .3, 1.31), labelMat('speed', 256, 256, speedPaint, .5));
  scale.receiveShadow = true;
  root.add(scale);
  const brand = new THREE.Mesh(new THREE.PlaneGeometry(1.3, .42).translate(-3.4, 1.75, 1.34), labelMat('brand', 384, 124, brandPaint, .4));
  root.add(brand);

  // bed: flat cast bed with ways, feet on the bench, lead screw brackets at the front
  const B = bk();
  put(B, 'cast', rbox(BL, .7, 4.4, BCX, -3.55, 0, .15));                // y -3.9..-3.2
  for (const zc of [-1, 1]) put(B, 'steel', rbox(BL, .3, .3, BCX, -3.05, zc, .05)); // ways y -3.2..-2.9
  for (const x of [BX0 + .6, BX1 - .6]) for (const z of [-1.7, 1.7]) put(B, 'black', cyl(.3, .3, .3, x, -4.05, z));
  for (const x of [BX0 + .3, BX1 - .3]) put(B, 'cast', rbox(.4, 1, .5, x, -3.5, 2.6, .08)); // lead screw brackets
  // chip tray on the bench, in front of the bed
  const TRx0 = BX0 + .2, TRx1 = BX1 - .2, TRc = (TRx0 + TRx1) / 2, TRl = TRx1 - TRx0;
  put(B, 'steel', rbox(TRl, .06, 1, TRc, -4.17, 3.45, .02));
  put(B, 'steel', rbox(TRl, .6, .06, TRc, -3.9, 3.95, .02));
  put(B, 'steel', rbox(TRl, .6, .06, TRc, -3.9, 2.95, .02));
  put(B, 'steel', rbox(.06, .6, 1, TRx0, -3.9, 3.45, .02));
  put(B, 'steel', rbox(.06, .6, 1, TRx1, -3.9, 3.45, .02));
  bake(root, B, true);

  // feed rod, static, under the lead screw
  const F = bk();
  put(F, 'steel', cyl(.1, .1, BL - .2, BCX, -3.78, 2.6, 'x'));
  bake(root, F, false);

  // lead screw turns with the spindle
  const lead = new THREE.Group();
  lead.position.set(0, -3.45, 2.6);
  root.add(lead);
  const LS = bk();
  put(LS, 'steel', cyl(.13, .13, BL - .2, BCX, 0, 0, 'x'));
  for (const s of [1, -1]) put(LS, 'brass', rbox(BL - .2, .04, .05, BCX, s * .135, 0, .01));
  bake(lead, LS, false);

  // tailstock: quill and live centre parked beyond the stock end, handwheel at the far end
  const T0 = bk();
  put(T0, 'paint', rbox(2.4, 4.2, 2.2, TX + 1.2, -1.1, 0, .25));      // body, y -3.2..1.0
  put(T0, 'black', cyl(.06, .06, 1, TX + 1.2, 1.15, 0, 'z'));          // clamp lever
  put(T0, 'steel', cyl(.42, .42, .9, L + 3.05, 0, 0, 'x'));            // quill, L+2.6..L+3.5
  put(T0, 'brass', cyl(0, .38, .4, L + 2.4, 0, 0, 'x'));               // live centre, tip at L+2.2
  bake(root, T0, true);
  handwheel(root, TX + 2.7, 0, 0, .6, true);

  // the lead screw, feed rod and tailstock sit at fixed heights; the tool post is built below
  const lamp = bk();
  put(lamp, 'tube', rbox(1.7, .16, .5, LAMP[0], LAMP[1], LAMP[2], .05));
  bake(root, lamp, false, 1);
  const lampHead = root.children[root.children.length - 1];

  /* ---------- saddle (x = z), apron and saddle wheel ---------- */
  const sad = new THREE.Group();
  root.add(sad);
  const P = bk();
  put(P, 'cast', rbox(1.3, .4, 2.4, 0, -2.7, 0, .08));                 // saddle, half-width .65 across the bed
  put(P, 'paint', rbox(1.3, .45, .5, 0, -2.78, 1.45, .08));            // apron
  bake(sad, P, true);
  const hwS = handwheel(sad, 0, -2.85, 1.8, .3);                       // turns with z

  /* ---------- cross slide and compound with small four-way tool post (x = z, y = x) ---------- */
  const crs = new THREE.Group();
  root.add(crs);
  const C = bk();
  put(C, 'cast', rbox(1, .35, 4.2, 0, -2.325, 1.2, .08));              // top y -2.15, z -.9..3.3
  bake(crs, C, true);
  const hwX = handwheel(crs, .7, -2.35, .4, .22, true);                // turns with x

  // tool post: compound slide, feed knob, pillar at POST; swivel block and holder above it
  const post = new THREE.Group();
  crs.add(post);
  const T = bk();
  put(T, 'cast', rbox(.8, .6, 1.8, 0, -1.85, 2.5, .08));              // compound, y -2.15..-1.55
  put(T, 'black', cyl(.12, .12, .2, 0, -1.85, 3.5, 'z'));              // feed knob
  put(T, 'steel', cyl(.28, .28, 1, 0, -1.05, POST));                   // pillar, y -1.55..-.55
  bake(post, T, true);

  const swivel = new THREE.Group();   // the holder block turns about the post axis
  swivel.position.z = POST;
  post.add(swivel);
  const W = bk();
  put(W, 'steel', rbox(.9, .75, .9, 0, -.175, 0, .06));                // four-way block, top y .2
  for (const sx of [-.3, .3]) for (const sz of [-.3, .3]) put(W, 'black', cyl(.07, .07, .12, sx, .26, sz));
  put(W, 'black', cyl(.055, .055, .7, .3, .25, 0, 'x'));                // clamp handle
  put(W, 'brass', rbox(.05, .04, .5, 0, -.5, .85, .01));                // pointer over the dial
  bake(swivel, W, true);
  const protractor = new THREE.Mesh(new THREE.CircleGeometry(1, 48, Math.PI, Math.PI).rotateX(-Math.PI / 2).translate(0, -.545, POST),
    labelMat('protractor', 512, 512, protractorPaint, .5));
  post.add(protractor);

  /* ---------- chuck shell: covers lathe.js's drum (r 1.75) and sits behind the jaws (r 1.95 limit) ---------- */
  const chuck = new THREE.Group();   // turns with spin, like the engine's chuck
  root.add(chuck);
  const H = bk();
  put(H, 'cast', cyl(1.85, 1.85, .635, -1.1025, 0, 0, 'x', 48));       // x -1.42..-.785
  for (const deg of [60, 180, 300]) {                                   // key sockets, between the jaws
    const a = deg * Math.PI / 180;
    put(H, 'black', cyl(.13, .13, .06, -.79, 1.3 * Math.cos(a), 1.3 * Math.sin(a), 'x', 12));
  }
  for (const a of [0, 2 * Math.PI / 3, 4 * Math.PI / 3]) {             // master-jaw slots, under the engine jaws
    put(H, 'black', new THREE.BoxGeometry(.04, 1.35, .2).translate(-.78, 1.12, 0).rotateX(a));
  }
  bake(chuck, H, true);

  /* ---------- safety guard: transparent arc over the top and back of the chuck ---------- */
  const guard = bk();
  // arc from the top, over the back and down to the lower rear: the operator side stays open
  const arc = new THREE.CylinderGeometry(2.35, 2.35, 1.85, 40, 1, true, Math.PI / 2, 5 * Math.PI / 6).rotateZ(Math.PI / 2).translate(-1.025, 0, 0);
  put(guard, 'glass', arc);
  bake(root, guard, false, 1);

  return {
    dispose() {
      group.remove(root);
      root.traverse(o => o.geometry?.dispose());
    },
    setLamp(on) { lampHead.visible = on; },
    tubeCentre: LAMP,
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
      lead.rotation.x = spin;
      chuck.rotation.x = spin;
    },
  };
}
