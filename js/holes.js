// Drilling and boring on the powered lathe, as pure maths: no DOM, no THREE, no config, so node can run holesSelf().
// Stock: radii[i] outer and bore[i] inner radius of slice i (cm, 0 = solid); slice i spans [i*dz, (i+1)*dz]. radii[i] = 0
// is air (the part was parted off there). The drill enters from the free end (the top of the material) and its tip moves
// toward z = 0. The boring bar enters the same way. Lengths in cm. The engine (lathe.js) passes its own scaled sizes and
// limits in; nothing here reads data files.

const EPS = 1e-6; // Float32Array storage: a value stored as 0.65 reads back as 0.6500000x, so cuts compare with a tolerance
const idx = (v, dz) => Math.floor(v / dz + 1e-9); // the 1e-9 keeps 2.5 cm on slice 250 when the division lands a hair under it

// slices whose span overlaps [a, b] (any part of them)
function slicesIn(a, b, dz, N) {
  return [Math.max(0, idx(a, dz)), Math.min(N - 1, Math.ceil(b / dz - 1e-9) - 1)];
}

// length (cm) from the chuck end to the top of the material: the free end, or the parting face of a parted bar
export function topOf(radii, dz) {
  let i = radii.length - 1;
  while (i >= 0 && !(radii[i] > 0)) i--;
  return (i + 1) * dz;
}

// true when the drill's tip at z would have to cut: material ahead of it that the hole does not yet reach
export function drillCutting(st, z, dr) {
  const i = idx(z, st.dz);
  return i >= 0 && i < st.radii.length && st.radii[i] > 0 && st.bore[i] < dr - EPS;
}

// The drill's tip at z with radius dr. Refused: past the chuck end, deeper than its flutes (reach = flute length, cm,
// counted from the top of the material; past it the drill's chuck would sit inside the bar), or a wall thinner than
// wallMin where it would open the bore.
export function drillCheck(st, z, dr, { reach, wallMin }) {
  const { radii, bore, dz } = st, N = radii.length;
  if (z < 0) return { why: 'the drill would hit the chuck' };
  if (topOf(radii, dz) - z > reach + EPS) return { why: `the drill is deeper than its flutes (${(reach * 10).toFixed(0)} mm)` };
  for (let i = idx(z, dz); i < N; i++) {
    if (!(radii[i] > 0)) continue;                                   // air: nothing to break through
    if (bore[i] < dr - EPS && radii[i] - dr < wallMin - EPS) return { why: 'the drill would break through the wall' };
  }
  return {};
}

// Opens every slice from the drill tip to the top of the material to the drill's radius. Returns the volume removed (cm^3).
export function drillCut(st, z, dr) {
  const { radii, bore, dz } = st, N = radii.length;
  let removed = 0, lo = N, hi = -1;
  for (let i = idx(z, dz); i < N; i++) {
    if (!(radii[i] > 0) || bore[i] >= dr - EPS) continue;
    removed += Math.PI * (dr * dr - bore[i] * bore[i]) * dz;
    bore[i] = dr;
    lo = Math.min(lo, i); hi = Math.max(hi, i);
  }
  return { removed, lo, hi };
}

// Boring bar with its cutting edge at radius x (cm) and insert centred on z. The insert is w long (along z) and tip
// deep (radially, from x inward). The bar is bar cm across (a diameter), its centre on the line from the axis through the
// insert, tip + bar/2 inside the insert. It runs from the insert to the free end, inside the hole. Refused:
//  - the insert would reach the chuck end (z - w/2 < 0), or x is not above 0;
//  - a slice it cuts has no pilot hole at least the bar's size (bore radius below bar/2);
//  - the cut would leave the wall thinner than wallMin (or break through it);
//  - a single pass deeper than maxDoc;
//  - the bar's body would reach past the bore wall on any slice from the insert to the free end. This is measured
//    from the axis, both sides: a bar whose centre sits on the far side of the axis can still hit the far wall.
// Returns { depth } (the deepest pass this move makes, cm; 0 = nothing to cut) or { why }.
export function boreCheck(st, z, x, { w, tip, bar, maxDoc, wallMin }) {
  const { radii, bore, dz } = st, N = radii.length;
  if (z - w / 2 < 0) return { why: 'the boring bar would hit the chuck' };
  if (!(x > 0)) return { why: 'the boring bar cannot go to the axis' };
  const [a0, a1] = slicesIn(z - w / 2, z + w / 2, dz, N);
  let depth = 0;
  for (let i = a0; i <= a1; i++) {
    if (!(radii[i] > 0) || x <= bore[i] + EPS) continue;             // air, or the insert sits in the bore: nothing to cut
    if (bore[i] < bar / 2 - EPS) return { why: 'boring needs a pilot hole at least the bar size' };
    if (radii[i] - x < wallMin - EPS) return { why: 'the boring bar would break through the wall' };
    depth = Math.max(depth, x - bore[i]);
  }
  if (depth > maxDoc + EPS) return { why: `depth of cut ${(depth * 10).toFixed(1)} mm exceeds ${(maxDoc * 10).toFixed(1)} mm` };
  const reach = Math.abs(x - tip - bar / 2) + bar / 2;             // farthest the bar's body gets from the axis
  for (let i = a0; i < N; i++) {                                     // from the insert to the free end
    if (radii[i] > 0 && reach > bore[i] + EPS) return { why: 'the boring bar would hit the bore wall' };
  }
  return { depth };
}

// Opens the bore under the insert to the cutting radius x. Returns the volume removed (cm^3) and the slices touched.
export function boreCut(st, z, x, w) {
  const { radii, bore, dz } = st, N = radii.length;
  const [a0, a1] = slicesIn(z - w / 2, z + w / 2, dz, N);
  let removed = 0, lo = N, hi = -1;
  for (let i = a0; i <= a1; i++) {
    if (!(radii[i] > 0) || bore[i] >= x - EPS) continue;
    removed += Math.PI * (x * x - bore[i] * bore[i]) * dz;
    bore[i] = x;
    lo = Math.min(lo, i); hi = Math.max(hi, i);
  }
  return { removed, lo, hi };
}

// Scoring for an inside diameter: the mean error over the slices where either part has a bore. No bore on either
// side gives { err: 0, n: 0 }, so a part without holes scores as it did before.
export function boreError(actual, target) {
  let sum = 0, n = 0;
  for (let i = 0; i < actual.length; i++) {
    if (!(actual[i] > 0 || target[i] > 0)) continue;
    sum += Math.abs(actual[i] - target[i]); n++;
  }
  return { err: n ? sum / n : 0, n };
}

// Asserts for js/selftest.js and for node. Uses the shipped bushing sizes (12 mm drill, 6 mm bar, 0.3 cm insert).
export function holesSelf() {
  const bad = [], ok = (c, m) => { if (!c) bad.push(m); };
  const DZ = .01, N = 800, WALL = .1;
  const stock = (r = 1.2) => ({ radii: new Float32Array(N).fill(r), bore: new Float32Array(N), dz: DZ });
  const drill = { reach: 6, wallMin: WALL }, dr12 = .6;
  const bore = { w: .3, tip: .3, bar: .6, maxDoc: .1, wallMin: WALL };
  const near = (v, t) => Math.abs(v - t) < 1e-6; // bore is a Float32Array

  // a drill cannot pass its flutes, go into the chuck, or break through a thin wall
  const S0 = stock();
  ok(/flutes/.test(drillCheck(S0, 1.5, dr12, drill).why || ''), 'drill went past its flutes');
  ok(drillCheck(S0, -.1, dr12, drill).why, 'drill went past the chuck end');
  ok(drillCheck(stock(.65), 4, dr12, drill).why, 'drill broke through a thin wall');
  ok(!drillCheck(stock(), 2.5, dr12, drill).why, 'drill refused a legal depth');

  // drilling opens the bore from the free end down to the tip, and nothing beyond it
  const D = stock(), rem = drillCut(D, 2.5, dr12);
  ok(near(D.bore[799], dr12) && near(D.bore[250], dr12) && D.bore[249] === 0, 'drill did not open the bore from the free end to its tip');
  ok(Math.abs(rem.removed - Math.PI * dr12 * dr12 * 5.5) < .01, `drill removed ${rem.removed}`);
  ok(drillCut(D, 3, dr12).removed === 0, 'drill cut again over an open bore');
  ok(!drillCutting(D, 2.5, dr12) && drillCutting(D, 2.49, dr12), 'drill cutting test is wrong at the tip');

  // parted stock: the drill starts at the parting face, not at the free end, and air is not cut or refused
  const Pa = stock(); Pa.radii.fill(0, 500); // material 0 to 5 cm, air beyond
  ok(near(topOf(Pa.radii, DZ), 5), `top of a parted bar ${topOf(Pa.radii, DZ)}`);
  ok(!drillCheck(Pa, 4.9, dr12, drill).why, 'drill refused at the parting face');
  drillCut(Pa, 4.9, dr12);
  ok(near(Pa.bore[499], dr12) && Pa.bore[600] === 0, 'drill cut into air past the parting face');

  // the bushing with a 12 mm drill, bored to 13 mm: the insert and the body fit, the bore is reached
  const B = stock(); drillCut(B, 2.5, dr12);
  for (let k = 0; k < 10; k++) {
    const x = .6 + .005 * (k + 1), c = boreCheck(B, 4, x, bore);
    ok(!c.why, `boring to ${x} refused: ${c.why}`);
    if (!c.why) boreCut(B, 4, x, bore.w);
  }
  ok(near(B.bore[400], .65), `bore after boring ${B.bore[400]}`);
  ok(!boreCheck(B, 2.65, .65, bore).why, `boring at the bottom of the bore refused: ${boreCheck(B, 2.65, .65, bore).why}`);
  ok(/pilot/.test(boreCheck(B, 2.4, .65, bore).why || ''), 'boring went past the bottom of the bore without a pilot');
  ok(!boreCheck(B, 4, .65, bore).depth, 'a repeat pass at the finished size counted as cutting');

  // boring: pilot needed, depth of cut limited, wall kept, the body must fit the bore
  const P = stock(); ok(/pilot/.test(boreCheck(P, 4, .65, bore).why || ''), 'boring into solid stock accepted');
  const Q = stock(); drillCut(Q, 2.5, dr12);
  ok(/depth of cut/.test(boreCheck(Q, 4, .8, bore).why || ''), 'boring 0.2 cm deep in one pass accepted');
  const W = stock(.7); drillCut(W, 2.5, dr12);
  ok(/wall/.test(boreCheck(W, 4, .95, bore).why || ''), 'boring through the wall accepted');
  const K2 = stock(); drillCut(K2, 2.5, dr12); K2.bore[700] = .2; // a constriction smaller than the body
  ok(/bore wall/.test(boreCheck(K2, 4, .65, bore).why || ''), 'boring body passed a lip in the bore');
  const F = stock(); drillCut(F, 2.5, dr12); // a 10 mm bar in a 12 mm hole: its far side reaches the far wall
  ok(/bore wall/.test(boreCheck(F, 4, .61, { ...bore, bar: 1 }).why || ''), 'a bar on the far side of the axis passed the far wall');
  ok(/chuck/.test(boreCheck(Q, .1, .65, bore).why || ''), 'boring insert reached the chuck');

  // the boring cut is only wherever the insert is; slices outside it are not touched
  const C = stock(); drillCut(C, 2.5, dr12); boreCut(C, 4, .65, .3);
  ok(near(C.bore[400], .65) && near(C.bore[300], .6) && near(C.bore[480], .6) && C.bore[200] === 0, 'boring cut outside the insert');

  // scoring: no bore on either side adds nothing; a missing bore shows as its full size
  ok(boreError(new Float32Array(10), new Float32Array(10)).err === 0, 'empty bore scored');
  ok(Math.abs(boreError(new Float32Array(10), new Float32Array(10).fill(.65)).err - .65) < 1e-6, 'a missing bore did not score');
  ok(boreError(new Float32Array(10).fill(.6), new Float32Array(10).fill(.65)).err > .04, 'drilled-only bore would pass the 0.4 mm band');
  return { ok: bad.length === 0, failures: bad };
}
