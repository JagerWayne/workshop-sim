// Machine-shop backdrop around the benchtop lathe: room shell, workbench, pegboard,
// shelving, tool cabinet, window, clock and ceiling lights. Procedural geometry and
// canvas textures only. Everything is merged per material (one draw call each).
// Lathe volume (x -8..9.5, y -4.2..5, z -4..4) and the space in front (z>5 above the bench) stay empty.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createPbrMaterial, proceduralConcrete } from './render/pbr.js';

const concrete = proceduralConcrete();

const Q = Math.PI / 2;

// deterministic noise so the shop looks the same on every load
let seed = 1234;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function canvasTex(w, h, paint) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  paint(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---- canvas textures ----
// floor maps x -24..26 and z -12..30 onto the 0..1 range (see floor placement below)
const concreteTex = canvasTex(1024, 1024, (g, w, h) => {
  g.fillStyle = '#7b7d79'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 6000; i++) {
    g.fillStyle = rnd() < .5 ? 'rgba(0,0,0,.12)' : 'rgba(255,255,255,.08)';
    const s = 1 + rnd() * 3;
    g.fillRect(rnd() * w, rnd() * h, s, s);
  }
  g.strokeStyle = 'rgba(40,40,40,.45)'; g.lineWidth = 3;
  for (let x = -18; x <= 24; x += 6) { // expansion joints
    const px = (x + 24) / 50 * w;
    g.beginPath(); g.moveTo(px, 0); g.lineTo(px, h); g.stroke();
  }
  for (let z = -6; z <= 30; z += 6) {
    const py = (z + 12) / 42 * h;
    g.beginPath(); g.moveTo(0, py); g.lineTo(w, py); g.stroke();
  }
  g.fillStyle = '#c9a22b'; // painted safety line at z = 7
  const band = .7 / 42 * h;
  g.fillRect(0, (7 + 12) / 42 * h - band / 2, w, band);
});

const plasterTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#8c9a92'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 4000; i++) {
    g.fillStyle = rnd() < .5 ? 'rgba(0,0,0,.05)' : 'rgba(255,255,255,.05)';
    const s = 2 + rnd() * 6;
    g.fillRect(rnd() * w, rnd() * h, s, s);
  }
  g.fillStyle = '#5e6d65'; g.fillRect(0, h * .62, w, h * .38); // painted dado
  g.fillStyle = '#4b5a53'; g.fillRect(0, h * .62, w, 6);
});

const woodTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#8f6b45'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    const y0 = rnd() * h, ph = rnd() * 6, amp = rnd() * 3 + 1;
    g.strokeStyle = rnd() < .5 ? 'rgba(40,22,8,.22)' : 'rgba(230,190,140,.12)';
    g.lineWidth = rnd() * 1.5 + .4;
    g.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const y = y0 + Math.sin(x * .04 + ph) * amp;
      x ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
  }
});

const pegTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#b58d5b'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = rnd() < .5 ? 'rgba(0,0,0,.06)' : 'rgba(255,255,255,.05)';
    g.fillRect(rnd() * w, rnd() * h, 2, 2);
  }
  g.fillStyle = '#2d2016';
  for (let x = .6; x < 14; x += 1.25) for (let y = .6; y < 13.5; y += 1.25) {
    g.beginPath(); g.arc(x / 14 * w, y / 13.5 * h, .17 / 14 * w, 0, Math.PI * 2); g.fill();
  }
});

const windowTex = canvasTex(256, 192, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#9ed0ec'); gr.addColorStop(1, '#f1f8fb');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = '#8fb59a'; g.fillRect(0, h * .8, w, h * .2); // distant trees
});

const clockTex = canvasTex(256, 256, (g) => {
  const c = 128;
  g.fillStyle = '#ece6d6'; g.beginPath(); g.arc(c, c, c, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#2a2d31'; g.lineWidth = 6; g.beginPath(); g.arc(c, c, c - 4, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = '#2a2d31';
  const pt = (a, r) => [c + Math.sin(a) * r, c - Math.cos(a) * r];
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2, [x1, y1] = pt(a, c - 14), [x2, y2] = pt(a, c - 26);
    g.lineWidth = i % 3 ? 3 : 6;
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  }
  g.fillStyle = '#2a2d31'; g.font = 'bold 26px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [n, a] of [[12, 0], [3, Q], [6, Math.PI], [9, -Q]]) {
    const [x, y] = pt(a, c - 50); g.fillText(String(n), x, y);
  }
  // the hands are separate meshes (see clockHands): the face texture has none
});

// Hands pivot at the face centre; hour, minute and second follow the device's local time.
const CLOCK = { x: 17.5, y: 3, z: -11.85 };
function clockHands() {
  const hands = new THREE.Group();
  hands.name = 'clock-hands';
  hands.position.set(CLOCK.x, CLOCK.y, CLOCK.z + .03);
  const mat = (color) => new THREE.MeshStandardMaterial({ color, roughness: .5 });
  const hand = (w, len, color) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, .03).translate(0, len / 2, 0), mat(color));
    m.castShadow = false;
    return m;
  };
  const pivots = [hand(.16, 1.3, 0x2a2d31), hand(.1, 1.9, 0x2a2d31), hand(.04, 2, 0xdc2626)].map(m => {
    const p = new THREE.Group();
    p.add(m); hands.add(p); return p;
  });
  // the same three angles, clockwise from twelve; rotation.z turns counter-clockwise
  hands.userData.tick = (date = new Date()) => {
    const s = date.getSeconds(), m = date.getMinutes(), h = date.getHours() % 12;
    const angles = [(h + m / 60) / 12, (m + s / 60) / 60, s / 60];
    pivots.forEach((p, i) => { p.rotation.z = -angles[i] * Math.PI * 2; });
  };
  hands.userData.tick();
  return hands;
}

// ---- geometry buckets: one merged mesh per material ----
const bins = {};
const T = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
function add(key, geo, color, m) {
  geo.applyMatrix4(m);
  const n = geo.attributes.position.count, c = new THREE.Color(color), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  (bins[key] ||= []).push(geo);
}
// helpers: B box [w,h,d]; K cylinder r,h; P plane [w,h]; R ring (torus) R,tube; D disc r
const B = (k, [w, h, d], [x, y, z], c = 0xffffff, r = [0, 0, 0]) => add(k, new THREE.BoxGeometry(w, h, d), c, T(x, y, z, ...r));
const K = (k, r, h, [x, y, z], c = 0xffffff, rot = [0, 0, 0]) => add(k, new THREE.CylinderGeometry(r, r, h, 12), c, T(x, y, z, ...rot));
const P = (k, [w, h], [x, y, z], c = 0xffffff, r = [0, 0, 0]) => add(k, new THREE.PlaneGeometry(w, h), c, T(x, y, z, ...r));
const R = (k, ring, tube, [x, y, z], c = 0xffffff) => add(k, new THREE.TorusGeometry(ring, tube, 8, 16), c, T(x, y, z));
const D = (k, r, [x, y, z], c = 0xffffff) => add(k, new THREE.CircleGeometry(r, 32), c, T(x, y, z));

export function createWorkshop(scene) {
  const g = new THREE.Group();
  g.name = 'workshop';

  /* room shell: floor y=-13, back wall z=-12, side walls x=-24 / 26, ceiling y=18 */
  P('concrete', [50, 42], [1, -13, 9], 0x8e908c, [-Q, 0, 0]);
  P('wall', [50, 31], [1, 2.5, -12], 0x8a958e);
  P('wall', [42, 31], [-24, 2.5, 9], 0x7b8880, [0, Q, 0]);
  P('wall', [42, 31], [26, 2.5, 9], 0x7b8880, [0, -Q, 0]);
  P('wall', [50, 42], [1, 18, 9], 0x4d5752, [Q, 0, 0]); // faces down; culled from above

  /* workbench: top y=-4.2 (x -11..13, z ±4.5) */
  B('wood', [24, 1.2, 9], [1, -4.8, 0], 0xa67b52);
  B('steel', [0.9, 7.6, 7.8], [12.6, -9.2, 0], 0x4a5058); // right side panel
  B('wood', [8.2, 7.6, 7.8], [-6.7, -9.2, 0], 0x7d5a3c); // drawer unit (left end)
  for (const y of [-6.6, -9.2, -11.6]) {
    B('wood', [7.4, 2, .25], [-6.7, y, 4.02], 0x9a7350);
    B('steel', [1.8, .2, .2], [-6.7, y + .6, 4.25], 0x3c4248);
  }
  B('wood', [15.2, .5, 7.8], [5, -9.4, 0], 0x8c6a48); // lower shelf
  K('steel', .45, 10, [3.5, -8.7, -2.6], 0xc3c8cf, [0, 0, Q]); // bar stock on shelf
  K('steel', .45, 10, [3.5, -8.7, -1.4], 0xc3c8cf, [0, 0, Q]);
  K('steel', .45, 10, [3.5, -7.8, -2], 0xaeb4bc, [0, 0, Q]);
  B('wood', [3.2, 2.4, 2.6], [9.5, -7.95, 1.8], 0xcaa678);
  K('steel', .7, 1.4, [-0.5, -8.45, 2.5], 0xc0392b);

  // bench-top props, kept outside the lathe footprint (x -8..9.5)
  K('steel', .9, 1.4, [-9.6, -3.5, 2.8], 0xb9ad8c); // tin
  B('steel', [2.2, .6, 1.3], [11.2, -3.9, 2.6], 0xb8bec6); // offcut stack
  B('steel', [1.6, .6, 1.3], [10.6, -3.3, 2.6], 0xa9b0b9);
  B('steel', [2.6, .6, 3.2], [11.8, -3.9, -2.4], 0x5b6168); // bench vise base
  B('steel', [2.6, 2.2, .7], [11.8, -2.6, -3.6], 0x5b6168); // fixed jaw
  B('steel', [2.6, 2.2, .7], [11.8, -2.6, -1.2], 0x5b6168); // moving jaw
  K('steel', .18, 2.4, [11.8, -3.3, -2.4], 0x9aa0a8, [Q, 0, 0]); // screw

  /* pegboard, z -11.7 (front face ≈ -11.5) */
  B('peg', [14, 13.5, .4], [-10, 3.25, -11.7]);
  const Z = -11.2; // tools hang just in front of the board
  K('wood', .42, 9.5, [-14.6, 1.5, Z]); // hammer
  B('steel', [3.6, 1.4, 1.4], [-14.6, 6.4, Z]);
  B('steel', [.8, 6, .3], [-11.6, .5, Z]); // ring spanner
  R('steel', .9, .22, [-11.6, 4.6, Z]);
  B('steel', [.8, 6, .3], [-9.6, .5, Z]); // open-end spanner
  B('steel', [1.6, 1.1, .3], [-9.6, 3.9, Z]);
  B('steel', [.8, 8, .3], [-7.4, .2, Z]); // files
  K('plastic', .5, 2.2, [-7.4, 5.3, Z]);
  B('steel', [.8, 8, .3], [-5.6, .2, Z]);
  K('plastic', .5, 2.2, [-5.6, 5.3, Z]);
  B('steel', [.5, 6, .4], [-3.6, .3, Z]); // try square
  B('steel', [1.8, .6, .5], [-4.3, -2.4, Z]);
  for (const y of [6.6, 6.1, 5.6]) K('steel', .2, 2.6, [-9.2, y, Z], 0x8d949c, [0, 0, Q]); // hex keys
  B('steel', [7.2, .3, .3], [-9.6, 9.3, Z]); // hacksaw frame
  B('steel', [6.8, .08, .08], [-9.6, 8.6, Z]); // blade
  B('steel', [.3, 1.6, .3], [-6.0, 8.9, Z]);
  B('plastic', [1.2, 1.8, .6], [-13.4, 8.9, Z]); // grip

  /* shelving unit on the back wall, left of the pegboard (x -22.6..-18.4) */
  const levels = [-10, -5.5, -1, 3.5, 8];
  B('wood', [.4, 18.4, 2.2], [-22.4, -1, -10.8]);
  B('wood', [.4, 18.4, 2.2], [-18.6, -1, -10.8]);
  levels.forEach((L, i) => {
    B('wood', [4.2, .4, 2.2], [-20.5, L, -10.8]);
    const top = L + .2;
    const xs = [-21.6, -20.5, -19.4];
    const kind = i % 3;
    xs.forEach((x, j) => {
      if (kind === 0) B('wood', [1.1, 1.5, 1.6], [x, top + .75, -10.8], [0xc9a46f, 0xb8895a, 0xd4b282][j]);
      if (kind === 1) K('steel', .5, 1.2, [x, top + .6, -10.8], [0xb23b2e, 0x2d5f8a, 0x3e7a45][j]);
      if (kind === 2) K('steel', .25, 2, [x, top + .25, -10.8], 0xc0c6cf, [Q, 0, 0]);
    });
  });

  /* shelving unit on the right (x 20.4..24.6) */
  B('wood', [.4, 18.4, 2.2], [20.4, -1, -10.8]);
  B('wood', [.4, 18.4, 2.2], [24.6, -1, -10.8]);
  levels.forEach((L, i) => {
    B('wood', [4.2, .4, 2.2], [22.5, L, -10.8]);
    const top = L + .2;
    const xs = [21.2, 22.5, 23.8];
    const kind = (i + 1) % 3;
    xs.forEach((x, j) => {
      if (kind === 0) B('wood', [1.1, 1.5, 1.6], [x, top + .75, -10.8], [0xc9a46f, 0xb8895a, 0xd4b282][j]);
      if (kind === 1) K('steel', .5, 1.2, [x, top + .6, -10.8], [0xb9ad8c, 0x3e7a45, 0xb23b2e][j]);
      if (kind === 2) K('steel', .25, 2, [x, top + .25, -10.8], 0xc0c6cf, [Q, 0, 0]);
    });
  });

  /* window with daylight (emissive) and wooden frame, back wall */
  P('daylight', [12, 9], [8, 3.5, -11.95]);
  B('wood', [12.8, .5, .4], [8, 8.1, -11.85], 0xb08660);
  B('wood', [12.8, .5, .4], [8, -1.0, -11.85], 0xb08660);
  B('wood', [.5, 9.5, .4], [1.6, 3.5, -11.85], 0xb08660);
  B('wood', [.5, 9.5, .4], [14.4, 3.5, -11.85], 0xb08660);
  B('wood', [.3, 9, .3], [8, 3.5, -11.85], 0xb08660);
  B('wood', [12, .3, .3], [8, 3.5, -11.85], 0xb08660);

  /* wall clock: face in the merged bucket, hands added below */
  D('clock', 2.2, [17.5, 3, -11.85]);
  R('steel', 2.25, .18, [17.5, 3, -11.8], 0x6b727a);

  /* red tool cabinet on the floor, back right */
  B('plastic', [4.5, 9, 3], [16.25, -8.5, -8], 0xa3271c);
  for (const y of [-11.6, -9.4, -7.2, -5]) {
    B('plastic', [4.1, 1.9, .2], [16.25, y, -6.35], 0xb3301f);
    B('steel', [1.4, .2, .2], [16.25, y + .55, -6.1], 0x8a9099);
  }

  /* stool at the far right end, on the floor */
  K('plastic', 1.5, .6, [15.5, -10.4, 1], 0x3a3f45);
  K('steel', .25, 2.6, [15.5, -11.7, 1], 0x8a9099);
  K('steel', 1.2, .25, [15.5, -12.87, 1], 0x6b727a);

  /* hanging fluorescent fittings: emissive tubes only, no lights */
  for (const [x, z] of [[-12, -6], [0, -6], [12, -6], [20, 1]]) {
    B('steel', [6.4, .5, 1.8], [x, 14.4, z], 0xd8dde3);
    B('glow', [6, .35, 1.2], [x, 14, z], 0xffffff);
    K('steel', .07, 3.35, [x - 2.6, 16.33, z], 0x9aa0a8);
    K('steel', .07, 3.35, [x + 2.6, 16.33, z], 0x9aa0a8);
  }

  /* merge each bucket into one mesh */
  const mats = {
    // grit normal and roughness from a tileable heightmap; the albedo stays the painted canvas
    concrete: createPbrMaterial({ map: concreteTex, vertexColors: true, roughness: 1, maps: { normalMap: concrete.normalMap, packed: concrete.packed } }),
    wall: new THREE.MeshStandardMaterial({ map: plasterTex, vertexColors: true, roughness: .9 }),
    wood: new THREE.MeshStandardMaterial({ map: woodTex, vertexColors: true, roughness: .75 }),
    peg: new THREE.MeshStandardMaterial({ map: pegTex, vertexColors: true, roughness: .85 }),
    steel: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .35, roughness: .5 }),
    plastic: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6 }),
    glow: new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xfff3dc, emissiveIntensity: 1.1, roughness: .4 }),
    daylight: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: windowTex, emissiveIntensity: .85 }),
    clock: new THREE.MeshStandardMaterial({ map: clockTex, roughness: .6 }),
  };
  for (const [key, list] of Object.entries(bins)) {
    const geo = mergeGeometries(list, false);
    if (!geo) throw new Error(`workshop: cannot merge bucket "${key}"`);
    list.forEach(x => x.dispose());
    const mesh = new THREE.Mesh(geo, mats[key]);
    mesh.castShadow = false;
    mesh.receiveShadow = key === 'concrete' || key === 'wood';
    mesh.name = key; // setSceneryLevel finds the buckets by name
    g.add(mesh);
  }

  const hands = clockHands();
  g.add(hands);
  scene.add(g);
  g.traverse(o => { o.updateMatrix(); o.matrixAutoUpdate = false; });
  hands.matrixAutoUpdate = true; // the hands turn, so they keep their own matrix
  setInterval(() => hands.userData.tick(), 1000);
  return g;
}

// Background only: the lathe, part, tools and gauges are never in this group.
// level 0 (Low): hides the pegboard, cabinets, stool and clock; background shadows off.
// level 1 (Medium): background shadows off. level 2 (High): everything.
const HIDDEN_AT = [['peg', 'plastic', 'clock'], [], []];
export function setSceneryLevel(g, level) {
  for (const m of g.children) {
    if (m.name === 'clock-hands') { m.visible = !HIDDEN_AT[level].includes('clock'); continue; }
    if (!m.isMesh) continue;
    m.visible = !HIDDEN_AT[level].includes(m.name);
    m.receiveShadow = level === 2 && (m.name === 'concrete' || m.name === 'wood');
  }
}
