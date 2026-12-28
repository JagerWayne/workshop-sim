// 3D models of the tools that measure the part: vernier caliper, outside micrometer, steel rule, thread pitch gauge.
// Units are cm (1 unit = 10 mm). Group axes: x = along the bar, y = radial up, z = towards the operator/camera; bar axis y = 0.
// Contacts sit exactly at y = ±r (KNIFE radius for the caliper, ANVIL radius for the micrometer, as measure.js reads them).
// Frames stay in front of the part (z = FRONT > 1.5), so no solid passes through it.
// Meshes are transparent with depthTest off, sorted by renderOrder: the tools read over the part on a phone, and a
// tool's back parts are drawn before its front parts. Built once; pose() only moves, scales and shows.
import * as THREE from 'three';

const FRONT = 2.1, YB = 2.2, YT = 3.1;             // cm: frame plane, length-beam height, top of A/B marks
const MIC_REF = 1.3;                                // micrometer pad underside in its own frame; scaled to the anvil radius
const PITCHES = [1, 1.25, 1.5, 2, 2.5, 3];

// Few shared materials. The emissive term keeps the metal bright on a phone, the scene environment adds the highlights.
const mat = (color, map = null) => new THREE.MeshStandardMaterial({
  color, map, emissive: color, emissiveIntensity: .15, metalness: .4, roughness: .4,
  transparent: true, depthTest: false, depthWrite: false,
});
const M = { steel: mat(0xdfe4ea), yellow: mat(0xfacc15), orange: mat(0xfb923c), cyan: mat(0x22d3ee), green: mat(0x34d399), dark: mat(0x3b4252) };
const cube = new THREE.BoxGeometry(1, 1, 1), cylinder = new THREE.CylinderGeometry(1, 1, 1, 24);

const add = (parent, geo, m, order = 20) => { const o = new THREE.Mesh(geo, m); o.renderOrder = order; parent.add(o); return o; };
// Moves and scales a unit box so it spans corners p0..p1 (cm). Used per reading instead of building new meshes.
const span = (o, p0, p1) => {
  const d = i => Math.max(Math.abs(p1[i] - p0[i]), .01);
  o.position.set((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2);
  o.scale.set(d(0), d(1), d(2));
  return o;
};
const box = (parent, m, p0, p1) => span(add(parent, cube, m), p0, p1);
const tex = (w, h, draw) => {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
};
// Printed steel scale on a 10 cm plane: canvas x = (mm + 10) * 10. 1 mm ticks, 5 and 10 mm longer, numbers every 10 mm.
const scaleTex = () => tex(1000, 80, g => {
  g.fillStyle = '#f8fafc'; g.fillRect(0, 0, 1000, 80);
  g.fillStyle = '#0f172a'; g.font = 'bold 24px sans-serif'; g.textAlign = 'center';
  for (let mm = -10; mm <= 90; mm++) {
    const x = (mm + 10) * 10 + 5, len = mm % 10 === 0 ? 46 : mm % 5 === 0 ? 32 : 18;
    g.fillRect(x - 1.5, 0, 3, len);
    if (mm % 10 === 0 && mm >= 0) g.fillText(String(mm), x, 78);
  }
});
// Micrometer sleeve: 50 graduations round the barrel, every 5th longer.
const sleeveTex = () => tex(512, 64, g => {
  g.fillStyle = '#fef3c7'; g.fillRect(0, 0, 512, 64); g.fillStyle = '#0f172a';
  for (let i = 0; i < 50; i++) g.fillRect(i * 10.24 + 1, 0, 2, i % 5 ? 22 : 40);
});
const knurlTex = () => tex(64, 64, g => { // thimble knurl: crossed diagonals
  g.fillStyle = '#34d399'; g.fillRect(0, 0, 64, 64); g.strokeStyle = '#065f46'; g.lineWidth = 3;
  for (let i = -64; i < 128; i += 12) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.moveTo(i + 64, 0); g.lineTo(i, 64); g.stroke(); }
});
const label = (text, color) => tex(128, 128, g => {
  g.fillStyle = color; g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#0f172a'; g.font = 'bold 84px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 70);
});

// Vernier caliper. Diameter and depth: the beam stands across the bar (along y). Length: it lies along the bar.
// Jaws reach back from the beam in front (z = FRONT) to the part.
function caliper(parent) {
  const g = new THREE.Group(); parent.add(g);
  const scaleMat = mat(0xffffff, scaleTex());
  // across the bar
  const upright = new THREE.Group(); g.add(upright);
  box(upright, M.yellow, [-.28, -2.2, FRONT - .1], [.28, 3.4, FRONT + .1]);
  const face = add(upright, new THREE.PlaneGeometry(5.6, .56), scaleMat);
  face.position.set(0, .6, FRONT + .105); face.rotation.z = Math.PI / 2;
  const part = () => box(upright, M.steel, [0, 0, 0], [1, 1, 1]), edge = () => box(upright, M.cyan, [0, 0, 0], [1, 1, 1]);
  const slider = part(), upJaw = edge(), loJaw = edge(), rod = box(upright, M.dark, [0, 0, 0], [1, 1, 1]), base = edge();
  // along the bar
  const flat = new THREE.Group(); g.add(flat);
  box(flat, M.yellow, [-.5, YB - .28, FRONT - .1], [8.5, YB + .28, FRONT + .1]);
  add(flat, new THREE.PlaneGeometry(9, .56), scaleMat).position.set(4, YB, FRONT + .105);
  const jawA = box(flat, M.cyan, [0, 0, 0], [1, 1, 1]), jawB = box(flat, M.cyan, [0, 0, 0], [1, 1, 1]);
  return (kind, { a, b, ra, rb }) => {
    g.visible = kind.startsWith('cal');
    if (!g.visible) return;
    const od = kind === 'cal-od', depth = kind === 'cal-depth';
    flat.visible = kind === 'cal-length';
    upright.visible = !flat.visible;
    if (flat.visible) {
      span(jawA, [a - .06, ra, 0], [a + .06, YB - .28, FRONT]);
      span(jawB, [b - .06, rb, 0], [b + .06, YB - .28, FRONT]);
      return;
    }
    upright.position.x = depth ? b : a;
    const top = od ? ra : Math.max(ra, rb) + .9;
    span(slider, [-.38, top, FRONT - .18], [.38, top + .8, FRONT + .18]);
    span(upJaw, [-.06, ra, 0], [.06, ra + .14, FRONT]);                 // contact face at +r
    span(loJaw, [-.06, -ra - .14, 0], [.06, -ra, FRONT]);               // contact face at -r
    span(rod, [-.05, rb, -.05], [.05, top + .4, .05]);                  // depth rod on the groove bottom
    span(base, [Math.min(a, b) - b - .25, ra, -.12], [Math.max(a, b) - b + .25, ra + .12, .12]);
    upJaw.visible = loJaw.visible = od;
    rod.visible = base.visible = depth;
  };
}

// Outside micrometer: C-frame extruded along x, anvil above, spindle below, sleeve and knurled thimble on the spindle.
function micrometer(parent) {
  const g = new THREE.Group(); parent.add(g);
  // Shape x = -z, extrusion = +x: a proper rotation, so the frame is not mirrored. Arms wrap the part from the front.
  const C = new THREE.Shape([[0, 1.5], [0, 1.7], [FRONT, 1.7], [FRONT, -1.7], [0, -1.7], [0, -1.5], [FRONT - .2, -1.5], [FRONT - .2, 1.5]]
    .map(([z, y]) => new THREE.Vector2(-z, y)));
  add(g, new THREE.ExtrudeGeometry(C, { depth: .36, bevelEnabled: false })
    .applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1)).translate(-.18, 0, 0), M.orange);
  box(g, M.cyan, [-.3, 1.3, -.3], [.3, 1.5, .3]);                          // anvil: 6 mm flat, underside at +rm
  const cyl = (m, r, y0, y1) => { const o = add(g, cylinder, m); o.position.set(0, (y0 + y1) / 2, 0); o.scale.set(r, Math.abs(y1 - y0), r); };
  cyl(M.cyan, .15, -1.3, -2.2);                                             // spindle: tip at -rm
  cyl(mat(0xffffff, sleeveTex()), .3, -2.2, -3);                           // graduated sleeve
  cyl(mat(0xffffff, knurlTex()), .42, -3, -3.6);                           // knurled thimble
  cyl(M.dark, .2, -3.6, -3.85);                                            // ratchet
  return (kind, { a, rm }) => {
    g.visible = kind === 'mic';
    if (!g.visible) return;
    g.position.set(a, 0, 0);
    g.scale.y = Math.max(rm, .05) / MIC_REF;                               // the whole tool scales so the pads meet ±rm
  };
}

// Steel rule lying in front of the part with printed mm graduations; A and B marks give the two positions.
function ruleTool(parent) {
  const g = new THREE.Group(); parent.add(g);
  box(g, M.steel, [-1, 1.5, FRONT - .05], [9, 2.3, FRONT + .05]);
  add(g, new THREE.PlaneGeometry(10, .8), mat(0xffffff, scaleTex())).position.set(4, 1.9, FRONT + .055);
  return kind => { g.visible = kind === 'rule'; };
}

// One leaf per pitch: a flat plate with triangular teeth along one long edge, spaced at the pitch (cm).
function leafGeo(p) {
  const L = 1.4, W = .25, T = .05, n = Math.floor(L / p), pts = [[-L / 2, W], [-L / 2, 0]];
  for (let k = 0; k < n; k++) pts.push([-L / 2 + (k + .5) * p, -T], [-L / 2 + (k + 1) * p, 0]);
  pts.push([L / 2, 0], [L / 2, W]);
  return new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: .04, bevelEnabled: false })
    .rotateX(-Math.PI / 2); // plate lies flat, teeth on the operator side
}
// Thread pitch gauge: fan of leaves on an axle with a handle. The leaf matching the thread lies flat along the bar.
function pitchGauge(parent) {
  const g = new THREE.Group(); parent.add(g);
  const leaves = PITCHES.map(p => add(g, leafGeo(p), M.steel));
  add(g, cylinder, M.dark).scale.set(.22, .14, .22);                       // axle
  box(g, M.dark, [-.06, -.05, 0], [.06, .05, FRONT]);                     // handle, towards the operator
  return (kind, { a, ra, pitch }) => {
    g.visible = kind === 'pitch';
    if (!g.visible) return;
    g.position.set(a, ra + .3, 0);
    g.scale.setScalar(2); g.rotation.x = .7; // tipped towards the operator, or the thin leaves are seen edge-on
    const hit = PITCHES.findIndex(q => pitch != null && Math.abs(q - pitch) < .01);
    leaves.forEach((o, i) => { o.rotation.y = i === hit ? 0 : (i - (hit < 0 ? 2.5 : hit)) * .28; });
  };
}

// A/B mark: a post from the part's radius up past the frames, with a letter badge on top.
function mark(parent, m, text, color) {
  const g = new THREE.Group(); parent.add(g);
  const post = add(g, cube, m, 21);
  const badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: label(text, color), transparent: true, depthTest: false, depthWrite: false }));
  badge.renderOrder = 22; badge.scale.set(.45, .45, 1); g.add(badge);
  return (a, base, on = true) => {
    g.visible = on;
    if (!on) return;
    span(post, [a - .06, base, -.06], [a + .06, YT, .06]);
    badge.position.set(a, YT + .35, 0);
  };
}

export function buildGauges(parent) {
  const cal = caliper(parent), mic = micrometer(parent), rule = ruleTool(parent), pitch = pitchGauge(parent);
  const markA = mark(parent, M.cyan, 'A', '#22d3ee'), markB = mark(parent, M.orange, 'B', '#fb923c');
  // p: { a, b, ra, rb, rm, pitch } in cm; ra/rb = KNIFE radii at A/B, rm = ANVIL radius at A, pitch = thread pitch in mm or null.
  return {
    pose(kind, p) {
      cal(kind, p); mic(kind, p); rule(kind); pitch(kind, p);
      const two = kind === 'cal-depth' || kind === 'cal-length' || kind === 'rule';
      markA(p.a, p.ra, two);
      markB(p.b, p.rb, two);
    },
  };
}
