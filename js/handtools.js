// Hand tools on the bar: outside (gouge, skew, parting, scraper), inside (drill, hollowing, inside scraper), plus sandpaper.
// carve() is pure (no DOM, runs under node). createHandPad() drives a tool by dragging on the 3D view.
// Stock: radii[i] outer and bore[i] inner radius of slice i (cm, 0 = solid); z = (i + .5) * dz; free end at z = len.
import { DZ, mm, K, HAND_TOOLS, setToolSize, sizeIds, sizeOf } from './config.js';
export { HAND_TOOLS };
import { DATA } from './data.js';

export const WALL_MIN = .1;                                   // thinnest wall (cm) left without the thin flag
const WALL_KEEP = .03;                                        // cm: the bore never breaks through, so the part stays one piece
export const GRITS = DATA.materials.sanding.grits;
const RGAIN = .25;                                            // finger travel in and out counts a quarter: catch limits are tiny
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const vol = (a, b, dz) => Math.PI * Math.abs(a * a - b * b) * dz;   // cm^3 of the ring between radii a and b

// side: out = cuts radii; in = cuts bore; drill = on axis from the free end. tip.w = half width along z (drill: radius).
// rate = radial cut speed (cm/s) while spinning; limit = deepest pass the tool can take (cm) before a catch.
const drillZs = new WeakMap();   // radii array -> live drill tip (cm); the bore array cannot hold it
// the drill's remembered position on this radii array, for undo: read it before a restore, put it back after
export const drillState = radii => drillZs.get(radii) ?? null;
export function setDrillState(radii, st) { if (st) drillZs.set(radii, { ...st }); else drillZs.delete(radii); }
// Lowest point the drill has reached (cm). Carve and the pad both use it.
export function drillTip(stock, w = HAND_TOOLS.drill.tip.w) {
  const { radii, dz } = stock, top = topOf(radii), len = top * dz, b = drilled(stock, w);
  const last = drillZs.get(radii), part = last?.w === w ? last.z : len; // the sub-slice position holds for one drill size
  if (b === top) return part;
  return Math.min(part, (b + 1) * dz);
}
// lowest slice already as wide as this drill (or as wide as the bar allows), counted from the free end
function drilled({ radii, bore }, w) {
  let b = topOf(radii);
  while (b > 0 && bore[b - 1] > 0 && bore[b - 1] >= Math.min(w, radii[b - 1] - WALL_KEEP) - 1e-4) b--;
  return b;
}
// slices up to the top of the material (a parted bar has none above the cut)
function topOf(radii) { let t = radii.length; while (t > 0 && !(radii[t - 1] > 1e-4)) t--; return t; }

// Tip profile: radial offset of the cutting edge at axial offset u from the tip centre.
function prof(tip, u) {
  if (tip.shape === 'round') { const a = Math.min(1, Math.abs(u) / tip.w); return tip.w * (1 - Math.sqrt(1 - a * a)); }
  if (tip.shape === 'bevel') return .35 * Math.max(0, u);
  return 0;
}
const span = (z, w, dz, N) => [Math.max(0, Math.ceil((z - w) / dz - .5 - 1e-6)), Math.min(N - 1, Math.floor((z + w) / dz - .5 + 1e-6))];

// Outside tools in the tool rest: the holder turns the tip by angle (deg, positive = the edge leans toward +z).
// The outline is the edge with its sides and back, turned about the tip centre; at each axial offset the cut is
// the lowest point of that outline, as the tool meets the bar there. handmodels.js turns the blade by -angle.
export const TURN_MAX = 45;
const BLADE_BACK = .5;                                         // cm: blade depth behind its edge (BLADE_L in handmodels.js)
const clampAngle = a => clamp(Number(a) || 0, -TURN_MAX, TURN_MAX);
const turns = new Map();
function turnedOutline(tip, deg) {
  const key = `${tip.shape}|${tip.w}|${deg}`;
  if (turns.has(key)) return turns.get(key);
  const th = deg * Math.PI / 180, c = Math.cos(th), s = Math.sin(th), w = tip.w, pts = [];
  for (let i = 0; i <= 16; i++) { const u = -w + 2 * w * i / 16; pts.push([u, prof(tip, u)]); }
  pts.push([w, BLADE_BACK], [-w, BLADE_BACK]);
  const rot = pts.map(([u, p]) => [u * c - p * s, u * s + p * c]), us = rot.map(q => q[0]);
  const o = { pts: rot, lo: Math.min(...us), hi: Math.max(...us) };
  turns.set(key, o);
  return o;
}
// lowest radial offset of a turned outline at axial offset u (u is clamped to the outline's reach)
function lowAt(o, u) {
  const x = clamp(u, o.lo, o.hi), P = o.pts;
  let best = Infinity;
  for (let k = 0; k < P.length; k++) {
    const [u1, p1] = P[k], [u2, p2] = P[(k + 1) % P.length];
    if (u1 === u2 || x < Math.min(u1, u2) || x > Math.max(u1, u2)) continue;
    best = Math.min(best, p1 + (p2 - p1) * (x - u1) / (u2 - u1));
  }
  return best;
}
const spanOf = (z, o, dz, N) => [Math.max(0, Math.ceil((z + o.lo) / dz - .5 - 1e-6)), Math.min(N - 1, Math.floor((z + o.hi) / dz - .5 + 1e-6))];
// the straight tip (no turn: o null, the same numbers as before) or the turned outline
const offset = (tool, o, u) => (o ? lowAt(o, u) : prof(tool.tip, u));

function drillCut(stock, tool, mat, sec, to, out, touch) {
  const { radii, bore, dz } = stock, N = radii.length, len = N * dz, top = topOf(radii);
  const zt = drillTip(stock), d = zt - clamp(to.z, 0, len);
  if (d <= 0) return out;
  out.load = d / tool.limit[mat];
  if (out.load > 1) { out.catch = true; return out; }
  const zn = zt - Math.min(d, tool.rate[mat] * sec);
  const b = drilled(stock, tool.tip.w);
  // Slices whose top is above the new tip get opened; the tip keeps its sub-slice position between calls.
  for (let i = b - 1; i >= 0 && (i + 1) * dz > zn + 1e-12; i--) {
    const S = bore[i], nb = Math.min(Math.max(S, tool.tip.w), radii[i] - WALL_KEEP);
    if (nb <= S) continue;
    bore[i] = nb; out.removed += vol(nb, S, dz); touch(i);
  }
  drillZs.set(radii, { z: zn, w: tool.tip.w });
  return out;
}

// Cut the stock with one tool along a straight move from {z,r} to {z,r}, in substeps of at most dz.
// seconds = time spent on the move; wood = true for wood, false for steel. Mutates radii / bore.
// Returns { removed (cm^3), lo, hi (touched slice range, lo > hi if none), load (depth / limit), catch, inside, thin, blocked }.
export function carve(stock, key, from, to, { seconds = .5, wood = true, angle = 0 } = {}) {
  const tool = HAND_TOOLS[key];
  if (!tool) throw new Error(`carve: unknown tool "${key}"`);
  const { radii, bore, dz } = stock, N = radii.length, len = N * dz;
  const mat = wood ? 'wood' : 'steel', sec = clamp(Number(seconds) || 0, 0, 2);
  const deg = tool.side === 'out' ? clampAngle(angle) : 0, o = deg ? turnedOutline(tool.tip, deg) : null;
  const out = { removed: 0, lo: N, hi: -1, load: 0, catch: false, inside: tool.side !== 'out', thin: false, blocked: false };
  const touch = i => {
    out.lo = Math.min(out.lo, i); out.hi = Math.max(out.hi, i);
    if (bore[i] > 0 && radii[i] - bore[i] < WALL_MIN - 1e-9) out.thin = true;
  };
  if (tool.side === 'drill') return drillCut(stock, tool, mat, sec, to, out, touch);

  const inside = tool.side === 'in';
  const f = { z: clamp(from.z, 0, len), r: Math.max(0, from.r) }, t = { z: clamp(to.z, 0, len), r: Math.max(0, to.r) };
  const dzp = t.z - f.z, drp = t.r - f.r;
  // Substeps of at most dz: every slice under the tip gets its turn, so fast moves leave no gaps.
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dzp), Math.abs(drp)) / dz - 1e-9));
  const budget = tool.rate[mat] * sec / steps, limit = tool.limit[mat];
  let lastBlocked = -1;   // inside: the shank needs open bore from the tip to the free end
  if (inside) for (let k = 0; k < N; k++) if (radii[k] > 1e-4 && bore[k] < tool.shank) lastBlocked = k;

  for (let j = 1; j <= steps; j++) {
    const s = j / steps, z = f.z + dzp * s, r = f.r + drp * s;
    const ic = clamp(Math.floor(z / dz), 0, N - 1);
    if (inside && ic <= lastBlocked) { out.blocked = true; break; }
    const [a, b] = o ? spanOf(z, o, dz, N) : span(z, tool.tip.w, dz, N);
    // Depth of the pass: how far the commanded edge sits past the surface being cut.
    let depth = -Infinity;
    for (let i = a; i <= b; i++) {
      const p = offset(tool, o, (i + .5) * dz - z);
      if (inside) { if (bore[i] >= tool.shank) depth = Math.max(depth, r - p - bore[i]); }
      else depth = Math.max(depth, radii[i] - r - p);
    }
    out.load = Math.max(out.load, depth / limit);
    if (depth > limit) { out.catch = true; break; }
    if (depth <= 0) continue;
    for (let i = a; i <= b; i++) {
      const p = offset(tool, o, (i + .5) * dz - z);
      if (inside) {
        const S = bore[i];
        if (S < tool.shank) continue;
        const nb = Math.min(r - p, S + budget, radii[i] - WALL_KEEP);
        if (nb <= S) continue;
        bore[i] = nb; out.removed += vol(nb, S, dz); touch(i);
      } else {
        const S = radii[i], T = r + p;
        const nr = Math.max(T, S - budget, bore[i]);
        if (nr >= S) continue;
        radii[i] = nr; out.removed += vol(S, nr, dz); touch(i);
      }
    }
  }
  return out;
}

// Self-test for carve(). Pure: returns { ok, failures }.
export function selfCheck() {
  const bad = [], ok = (c, m) => { if (!c) bad.push(m); };
  const bar = (r = 1.5, bore = 0, len = 8) => { const N = Math.round(len / DZ); return { radii: new Float32Array(N).fill(r), bore: new Float32Array(N).fill(bore), dz: DZ }; };
  const idx = z => Math.floor(z / DZ);

  const s1 = bar(), c1 = carve(s1, 'gouge', { z: 1, r: 1.4 }, { z: 6, r: 1.4 }, { seconds: .5 });
  let gap = -1; for (let i = idx(1.1); i <= idx(5.9); i++) if (!(s1.radii[i] < 1.5 - 1e-6)) { gap = i; break; }
  ok(gap < 0, `fast sweep leaves slice ${gap} uncut`); ok(!c1.catch, 'shallow sweep caught');

  const A = bar(), cA = carve(A, 'gouge', { z: 1, r: 1.4 }, { z: 6, r: 1.4 }, { seconds: .5 });
  const Bs = bar(); let rem = 0;
  for (let k = 0; k < 10; k++) { const f = 1 + k * .5; rem += carve(Bs, 'gouge', { z: f, r: 1.4 }, { z: f + .5, r: 1.4 }, { seconds: .05 }).removed; }
  ok(Math.abs(rem - cA.removed) <= .03 * cA.removed, `one call ${cA.removed} vs ten ${rem}`);

  const W1 = bar(), S1 = bar();
  const cw = carve(W1, 'gouge', { z: 2, r: 1.48 }, { z: 4, r: 1.48 }, { seconds: .1, wood: true });
  const cs = carve(S1, 'gouge', { z: 2, r: 1.48 }, { z: 4, r: 1.48 }, { seconds: .1, wood: false });
  ok(cs.removed > 0 && cw.removed > 5 * cs.removed, `steel ${cs.removed} vs wood ${cw.removed}`);

  const P = bar(), cp = carve(P, 'gouge', { z: 4, r: 1.5 }, { z: 4, r: 1 }, { seconds: .5 });
  ok(cp.catch, 'deep plunge did not catch');

  const D = bar(); let dc = null;
  for (let k = 0; k < 10; k++) { const zt = drillTip(D); dc = carve(D, 'drill', { z: zt, r: 0 }, { z: zt - .2, r: 0 }, { seconds: .5 }); }
  ok(!dc.catch && bore_ok(D, 7.5, .39), 'drill did not open the bore from the free end');
  ok(bore_ok(D, 5.5, 0, true), 'drill opened past its tip');
  ok(carve(D, 'drill', { z: 0, r: 0 }, { z: 7, r: 0 }, { seconds: .5 }).removed === 0, 'drill cut while retracting');

  const H0 = bar(), ch = carve(H0, 'hollow', { z: 5, r: .5 }, { z: 5, r: .9 }, { seconds: .5 });
  ok(ch.blocked && ch.removed === 0, 'hollowing without a pilot cut');

  const H1 = bar();
  while (drillTip(H1) > 3 + 1e-6) { const zt = drillTip(H1); carve(H1, 'drill', { z: zt, r: 0 }, { z: Math.max(3, zt - .2), r: 0 }, { seconds: .5 }); }
  let r = .42, hc = null;
  for (let k = 0; k < 20; k++) { hc = carve(H1, 'hollow', { z: 5, r: r - .02 }, { z: 5, r }, { seconds: .5 }); r += .02; }
  ok(!hc.catch && !hc.blocked && H1.bore[idx(5)] > .75, `hollowing with a pilot: bore ${H1.bore[idx(5)]}`);

  const T1 = bar(.55, .5), ct = carve(T1, 'gouge', { z: 2, r: .53 }, { z: 3, r: .53 }, { seconds: .5 });
  ok(ct.thin, 'thin wall not flagged');

  const F = bar(1.5, 0); let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const keys = Object.keys(HAND_TOOLS).filter(k => HAND_TOOLS[k].side !== 'mark'); // the marker cuts nothing (lathe.js markStroke)
  for (let k = 0; k < 300; k++) {
    const key = keys[Math.floor(rnd() * keys.length)];
    carve(F, key, { z: rnd() * 8, r: rnd() * 1.6 }, { z: rnd() * 8, r: rnd() * 1.6 }, { seconds: rnd(), wood: rnd() < .5 });
  }
  let inv = true;
  for (let i = 0; i < F.radii.length; i++) if (!(F.bore[i] >= 0 && F.radii[i] >= F.bore[i] - 1e-6)) { inv = false; break; }
  ok(inv, 'radii fell below bore');

  // a bigger drill widens a smaller hole, starting at the free end
  const G = bar(), deep = z => { for (let k = 0; k < 60; k++) { const zt = drillTip(G); carve(G, 'drill', { z: zt, r: 0 }, { z: Math.max(z, zt - .2), r: 0 }, { seconds: .5 }); } };
  setToolSize('hand', 'drill', '6'); deep(5);
  ok(bore_ok(G, 6, .29), 'small drill did not open the hole');
  setToolSize('hand', 'drill', '12'); deep(6.5);
  ok(bore_ok(G, 7.5, .59) && bore_ok(G, 6, .29) && G.bore[idx(6)] < .31, 'a bigger drill did not widen the hole from the free end');
  setToolSize('hand', 'drill', '8');
  // dragging: a finger movement comes back as the bar movement that made it, and an edge-on view gives nothing
  const ez = { x: 40, y: 2 }, er = { x: -3, y: 30 };
  ok(feedLimit('scraper', 1, 2, .001) === 2 && feedLimit('hollow', 1, .2, .001) === .2, 'pulling back is held to the cut rate');
  ok(Math.abs(feedLimit('gouge', 1, .5, .1) - .95) < 1e-9 && Math.abs(feedLimit('hollow', 1, 2, .1) - 1.05) < 1e-9, 'feeding in is not limited');
  const d = dragToBar(ez.x * .5 + er.x * -.2, ez.y * .5 + er.y * -.2, ez, er);
  ok(d && Math.abs(d.z - .5) < 1e-9 && Math.abs(d.r + .2) < 1e-9, 'drag does not map back to the bar');
  ok(dragToBar(5, 5, { x: 40, y: 0 }, { x: 20, y: .1 }) === null, 'edge-on view accepted');
  // the drawn tool stays outside the material, inside the bore for inside tools
  { // sandpaper over a groove and a ridge: never below the bar under it, and down in the groove where it fits
    const s = bar(), dz = s.dz, z = 4;
    for (let i = 0; i < s.radii.length; i++) { const v = (i + .5) * dz; if (v > 3.95 && v < 4.05) s.radii[i] = 1; if (v > 4.1 && v < 4.12) s.radii[i] = 1.8; }
    const p = stripProfile(s.radii, dz, z), n = p.length - 1;
    let under = true;
    for (let i = Math.ceil((z - SAND_W / 2) / dz); (i + .5) * dz < z + SAND_W / 2; i++) {
      const u = ((i + .5) * dz - (z - SAND_W / 2)) / SAND_W * n, a = Math.min(n - 1, Math.floor(u));
      under &&= p[a] + (p[a + 1] - p[a]) * (u - a) >= s.radii[i] - 1e-9;
    }
    ok(under && p[n / 2] < 1.2 && Math.abs(Math.max(...p) - 1.8) < 1e-6, 'sandpaper does not follow the shape under it');
  }
  ok(Math.abs(restOnSurface(bar(), 'gouge', { z: 4, r: .2 }).r - 1.5) < .01, 'gouge drawn inside the bar');
  ok(Math.abs(restOnSurface(bar(1.5, .5), 'hollow', { z: 4, r: 1.2 }).r - .5) < .01, 'hollowing tool drawn inside the wall');
  // holder angle: 0 degrees is the straight tip; a turned edge cuts on the side it leans to; random turns keep radii >= bore
  const Z0 = bar(), Z1 = bar(), zc = { z: 3, r: 1.45 }, zt = { z: 5, r: 1.45 };
  carve(Z0, 'gouge', zc, zt, { seconds: .5 }); carve(Z1, 'gouge', zc, zt, { seconds: .5, angle: 0 });
  ok(Z0.radii.every((v, k) => v === Z1.radii[k]) && restOnSurface(bar(), 'parting', { z: 4, r: .2 }, 0).r === restOnSurface(bar(), 'parting', { z: 4, r: .2 }).r, '0 degree turn changed the cut');
  const shallow = (key, deg) => { const s = bar(), rc = restOnSurface(bar(), key, { z: 4, r: 0 }, deg).r; carve(s, key, { z: 4, r: rc - .02 }, { z: 4, r: rc - .02 }, { seconds: .5, angle: deg }); return s; };
  const deepest = s => { let lo = 0; for (let k = 1; k < s.radii.length; k++) if (s.radii[k] < s.radii[lo]) lo = k; return lo * DZ + DZ / 2; };
  const TL = shallow('scraper', 45), TR = shallow('scraper', -45);
  ok(Math.min(...TL.radii) < 1.5 - 1e-6 && deepest(TL) < 4 && Math.min(...TR.radii) < 1.5 - 1e-6 && deepest(TR) > 4, 'turned scraper does not cut on the side it leans to');
  ok(restOnSurface(bar(), 'scraper', { z: 4, r: .2 }, 45).r > 1.5, 'turned scraper drawn inside the bar');
  const Fa = bar(1.5, .2); let sd = 99; const rn = () => (sd = sd * 16807 % 2147483647) / 2147483647;
  for (let k = 0; k < 300; k++) {
    const key = keys[Math.floor(rn() * keys.length)], angle = 5 * Math.round(rn() * 18 - 9);   // -45 to 45 in 5s
    carve(Fa, key, { z: rn() * 8, r: rn() * 1.6 }, { z: rn() * 8, r: rn() * 1.6 }, { seconds: rn(), wood: rn() < .5, angle });
  }
  let inva = true;
  for (let i = 0; i < Fa.radii.length; i++) if (!(Fa.bore[i] >= 0 && Fa.radii[i] >= Fa.bore[i] - 1e-6)) { inva = false; break; }
  ok(inva, 'turned strokes: radii fell below bore');
  return { ok: bad.length === 0, failures: bad };
}
// bore at z is at least min (or exactly 0 when zero is set)
function bore_ok(stock, z, min, zero = false) {
  const v = stock.bore[Math.floor(z / stock.dz)];
  return zero ? v === 0 : v >= min;
}

// The finger's screen movement (dx, dy) as a movement {z, r} on the bar. ez, er = screen px of 1 cm along z and along r.
// null when the camera sees the two almost in line, where no movement can be told apart.
export function dragToBar(dx, dy, ez, er) {
  const det = ez.x * er.y - er.x * ez.y;
  if (Math.abs(det) < .15 * Math.hypot(ez.x, ez.y) * Math.hypot(er.x, er.y)) return null;
  return { z: (dx * er.y - er.x * dy) / det, r: (ez.x * dy - dx * ez.y) / det };
}

// Radii under the sandpaper, at n+1 points across its width w: the paper is flexible, so it follows the shape.
// Each point takes the highest slice for one step either side, so the straight runs between points never dip into the bar.
export const SAND_W = .4;
export function stripProfile(radii, dz, z, w = SAND_W, n = 32) {
  const N = radii.length, step = w / n, at = v => clamp(Math.floor(v / dz), 0, N - 1);
  return Array.from({ length: n + 1 }, (_, i) => {
    const c = z - w / 2 + i * step;
    let r = 0;
    for (let k = at(c - step), end = at(c + step); k <= end; k++) r = Math.max(r, radii[k]);
    return r;
  });
}

// Where the tool is drawn: at the commanded point, but never inside the material.
export function restOnSurface(stock, key, tip, angle = 0) {
  const { radii, bore, dz } = stock, N = radii.length, tool = HAND_TOOLS[key];
  const ic = clamp(Math.floor(tip.z / dz), 0, N - 1);
  if (!tool) return { z: tip.z, r: radii[ic], surface: radii[ic] };            // sandpaper lies on the surface
  if (tool.side === 'drill') return { z: Math.max(tip.z, drillTip(stock)), r: 0, surface: radii[ic] };
  const deg = tool.side === 'out' ? clampAngle(angle) : 0, o = deg ? turnedOutline(tool.tip, deg) : null;
  const [a, b] = o ? spanOf(tip.z, o, dz, N) : span(tip.z, tool.tip.w, dz, N), inside = tool.side === 'in';
  let r = tip.r;
  for (let i = a; i <= b; i++) {
    const p = offset(tool, o, (i + .5) * dz - tip.z);
    if (inside) { if (bore[i] >= tool.shank) r = Math.min(r, bore[i] + p); }
    else r = Math.max(r, radii[i] - p);
  }
  return { z: tip.z, r, surface: radii[ic] };
}

// r that pulls the tool off the work: outward for outside tools, toward the axis for inside ones.
export const pullsBack = (key, fromR, toR) => HAND_TOOLS[key].side === 'in' ? toR < fromR : toR > fromR;
// How far the tool gets in one stroke: feeding in is held to half the cut rate, pulling back is free.
export function feedLimit(key, fromR, toR, step) {
  if (HAND_TOOLS[key].side === 'drill') return 0;
  return pullsBack(key, fromR, toR) ? toR : Math.min(fromR + step / 2, Math.max(fromR - step / 2, toR));
}

// Through air the tool moves freely; the feed limit starts where it touches the material.
export function skipAir(stock, key, from, to, angle = 0) {
  const inside = HAND_TOOLS[key].side === 'in';
  const touch = restOnSurface(stock, key, { z: to.z, r: inside ? Infinity : 0 }, angle).r;
  const r = inside ? Math.max(from.r, Math.min(to.r, touch)) : Math.min(from.r, Math.max(to.r, touch));
  return { z: from.z, r: Number.isFinite(r) ? r : from.r };
}

// Hand tools: drag on the 3D view (host) and the tool moves by as much as the finger does, so the finger never
// covers the cut. The panel (root) has the tool, grit and view buttons. The pad never carves: it reports strokes to
// onStroke({mode, tool, grit, from, to, seconds}); the caller carves and may return {catch, thin}.
// toScreen(z, r) gives the css px of that point of the bar. The caller calls tick(dt) every frame.
export function createHandPad(root, host, { getState, toScreen, onStroke = () => {}, onView = () => {}, onExit = () => {}, onSpin = () => {}, onReframe = () => {}, onBox = () => {}, blocked = () => false }) {
  root.classList.add('hp');
  root.hidden = true;
  root.innerHTML = `
    <div class="hp-top">
      <span class="hp-read" aria-live="polite"></span>
      <button type="button" data-act="frame" aria-label="Reset view">Fit</button>
      <button type="button" data-undo data-act="undo" disabled aria-label="Undo the last step">Undo</button>
      <button type="button" data-act="cut" aria-pressed="false" aria-label="See inside">Inside</button>
      <button type="button" data-act="box" aria-label="Tool box">Box</button>
      <button type="button" class="primary hp-spin">Run</button>
    </div>
    <div class="hp-hint" aria-live="polite"></div>
    <div class="hp-tools" role="group" aria-label="Tools">
      <button type="button" data-tool="gouge">Gouge</button>
      <button type="button" data-tool="skew">Skew</button>
      <button type="button" data-tool="parting">Parting</button>
      <button type="button" data-tool="scraper">Scraper</button>
      <button type="button" data-tool="drill">Drill</button>
      <button type="button" data-tool="hollow">Hollow</button>
      <button type="button" data-tool="inscrape">Inside scraper</button>
      <button type="button" data-tool="marker">Blue marker</button>
      <button type="button" data-sand aria-pressed="false">Sandpaper</button>
      <button type="button" data-coat aria-pressed="false">Finish</button>
    </div>
    <div class="hp-sizes" role="group" aria-label="Size"></div>
    <div class="hp-turn" role="group" aria-label="Tool angle in the holder" hidden><button type="button" data-turn="-5" aria-label="Turn tool counterclockwise 5 degrees">↺</button><span class="hp-angle" aria-live="polite">0°</span><button type="button" data-turn="5" aria-label="Turn tool clockwise 5 degrees">↻</button></div>
    <div class="hp-grits" role="group" aria-label="Grit" hidden>${GRITS.map(g => `<button type="button" data-grit="${g}" aria-pressed="false">${g}</button>`).join('')}</div>
    <div class="hp-coats" role="group" aria-label="Oil, wax or clear on the wood" hidden><button type="button" data-coatkind="oil" aria-pressed="false">Oil</button><button type="button" data-coatkind="wax" aria-pressed="false">Wax</button><button type="button" data-coatkind="none" aria-pressed="false">Clear</button></div>`;
  const $ = s => root.querySelector(s);
  const readEl = $('.hp-read'), hintEl = $('.hp-hint');
  const toolBtns = [...root.querySelectorAll('[data-tool]')], sandBtn = $('[data-sand]');
  const gritBtns = [...root.querySelectorAll('[data-grit]')], gritRow = $('.hp-grits'), cutBtn = $('[data-act="cut"]'), spinBtn = $('.hp-spin');
  const coatBtn = $('[data-coat]'), coatRow = $('.hp-coats'), coatBtns = [...root.querySelectorAll('[data-coatkind]')];
  const turnRow = $('.hp-turn'), angleEl = $('.hp-angle');

  let mode = 'tool', tool = 'gouge', grit = 240, cutaway = false, angle = 0;   // angle: degrees in the holder, not saved
  let coatKind = 'oil';   // Finish row: 'oil', 'wax' or 'none' (clear). The Finish mode works like sandpaper on the spinning wood
  let tip = { z: 0, r: 0 }, target = null, pid = null, at = null, caught = false, thinNote = false, shown = false, lastText = '', lastHint = '';
  const fingers = new Set();   // a second finger turns or zooms the view and ends the cut

  const key = () => (mode === 'tool' ? tool : 'sand'); // sandpaper and the finish lie on the surface like sandpaper
  const drilling = () => mode === 'tool' && tool === 'drill';
  const rmaxOf = st => Math.max(st.rmax || 0, .5) * 1.15;
  const clear = (st, p) => ({ z: p.z, r: restOnSurface(st, key(), p, angle).r });
  const marking = () => mode === 'tool' && HAND_TOOLS[tool].side === 'mark'; // the blue marker: draws, never cuts
  const turnable = () => mode === 'tool' && HAND_TOOLS[tool].side === 'out';
  // the tool starts just clear of the material, keeping its place along the bar
  function park() {
    const st = getState(), T = HAND_TOOLS[key()];
    const z = clamp(tip.z || st.len / 2, 0, st.len), ic = clamp(Math.floor(z / st.dz), 0, st.radii.length - 1);
    if (drilling()) tip = { z: drillTip(st), r: 0 };
    else if (T?.side === 'in') tip = { z: st.len, r: Math.max(T.shank, st.bore[st.radii.length - 1] - .05) };
    else tip = clear(st, { z, r: st.radii[ic] + .15 }); // a turned edge reaches further in than its centre
  }
  const sizeRow = $('.hp-sizes');
  let sized = '';
  function syncSizes() {
    sizeRow.hidden = mode !== 'tool';
    if (sized !== tool) {
      sized = tool;
      sizeRow.innerHTML = sizeIds('hand', tool).map(id => `<button type="button" data-size="${id}">${tool === 'drill' ? 'Ø' : ''}${id} mm</button>`).join('');
    }
    for (const b of sizeRow.children) { const on = b.dataset.size === sizeOf('hand', tool); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  }
  function sync() {
    syncSizes();
    const onOrder = !getState().free; // an order's stock: only the blue marker is on the bench
    for (const b of toolBtns) { const on = mode === 'tool' && b.dataset.tool === tool; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.disabled = onOrder && b.dataset.tool !== 'marker'; }
    const sand = mode === 'sand';
    sandBtn.classList.toggle('on', sand); sandBtn.setAttribute('aria-pressed', String(sand)); sandBtn.disabled = onOrder;
    for (const b of gritBtns) { const on = +b.dataset.grit === grit; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    gritRow.hidden = !sand;
    const coating = mode === 'coat', st = getState();
    coatBtn.classList.toggle('on', coating); coatBtn.setAttribute('aria-pressed', String(coating)); coatBtn.disabled = onOrder || !st.wood; // oil and wax: free wood only
    for (const b of coatBtns) { const on = b.dataset.coatkind === coatKind; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    coatRow.hidden = !coating;
    turnRow.hidden = !turnable();
    angleEl.textContent = `${angle}°`;
    cutBtn.classList.toggle('on', cutaway); cutBtn.setAttribute('aria-pressed', String(cutaway));
  }
  // readout and hint under the current tool
  function show_(st) {
    const spinText = st.spinning ? 'Stop' : 'Run';
    if (spinBtn.textContent !== spinText) spinBtn.textContent = spinText;
    const ic = clamp(Math.floor(tip.z / st.dz), 0, st.radii.length - 1), wall = st.radii[ic] - st.bore[ic];
    const text = st.bore[ic] > 0 ? `Wall ${mm(wall, 1)} mm` : `Ø ${mm(st.radii[ic] * 2, 1)} mm`;
    if (text !== lastText) { lastText = text; readEl.textContent = text; }
    readEl.classList.toggle('warn', st.bore[ic] > 0 && wall < WALL_MIN - 1e-9);
    let h = mode === 'sand' ? `Sandpaper ${grit}: drag along the bar.` : mode === 'coat' ? (coatKind === 'none' ? 'Clear: rubs the oil or wax off the spinning bar.' : `${coatKind === 'oil' ? 'Oil' : 'Wax'}: rub it on the spinning bar, drag along it.`) : `${HAND_TOOLS[tool].hint} Drag on the lathe; two fingers turn the view.`;
    if (!st.spinning && !marking()) h = 'Lathe stopped: place the tool, then press Run to cut.';
    else if (caught) h = 'Catch: lift, then go in shallower.';
    else if (thinNote) h = 'Thin wall: under 1 mm.';
    if (h !== lastHint) { lastHint = h; hintEl.textContent = h; }
  }
  // One stroke piece. Drill: the tip feeds down from its current bottom, never by more than the drill can cut.
  function send(from, to, seconds) {
    const sand = mode !== 'tool';
    if (marking()) to = clear(getState(), to); // the pen sits on the bar, or lifted off it (no ink then)
    if (!sand && !drilling()) from = skipAir(getState(), tool, from, to, angle);
    const res = onStroke({ mode: mode === 'coat' ? 'coat' : sand ? 'sand' : 'tool', coat: coatKind, tool: sand ? undefined : tool, grit, from, to, seconds, angle });
    tip = res?.at ?? to; // the engine holds the feed back: carry on from where the tool is, not from the finger
    if (res && res.thin) thinNote = true;
    if (res && res.catch) { caught = true; tip = from; }
  }
  function tick(dt) {
    if (!shown) return null;
    const st = getState();
    if (pid !== null && target) {
      if (!st.spinning && !marking()) tip = drilling() ? { z: drillTip(st), r: 0 } : clear(st, target); // a still bar cannot be entered (the marker can draw on it)
      else if (caught) {
        // a caught tool can still come straight out, but cannot travel along the bar until it is lifted
        if (!drilling() && mode === 'tool' && pullsBack(tool, tip.r, target.r)) { target.z = tip.z; send(tip, { ...target }, dt); }
      } else {
        if (drilling()) {
          const from = { z: drillTip(st), r: 0 }, rate = HAND_TOOLS.drill.rate[st.wood ? 'wood' : 'steel'];
          send(from, { z: Math.max(target.z, from.z - rate * dt), r: 0 }, dt);
        } else send(tip, { ...target }, dt);
      }
    }
    show_(st);
    const p = restOnSurface(st, key(), tip, angle);
    const strip = key() === 'sand' ? stripProfile(st.radii, st.dz, p.z).map(r => r / K) : undefined;
    return { strip, tool: key(), z: p.z / K, r: p.r / K, surface: p.surface / K, end: st.len / K, rest: st.rmax / K + .25, k: K, angle };
  }
  const endStroke = () => { pid = null; at = target = null; caught = false; thinNote = false; };
  // turns an outside tool in its holder, 5 degrees a press; the tip lifts clear of the new outline
  function turn(step) {
    const next = clamp(angle + step, -TURN_MAX, TURN_MAX);
    if (!turnable() || next === angle) return;
    angle = next;
    tip = clear(getState(), tip);
  }

  host.addEventListener('pointerdown', e => {
    if (!shown || blocked()) return;
    if (e.pointerType === 'touch') fingers.add(e.pointerId);
    if (pid !== null || fingers.size > 1) return endStroke();
    if (e.button > 0) return;
    pid = e.pointerId;
    try { host.setPointerCapture(pid); } catch (_) { /* synthetic pointer ids cannot be captured */ }
    at = { x: e.clientX, y: e.clientY };
    target = { ...tip };   // from the tool, not from the finger: touching never plunges
    e.preventDefault();
  });
  host.addEventListener('pointermove', e => {
    if (e.pointerId !== pid || !target) return;
    const st = getState(), o = toScreen(tip.z, tip.r), pz = toScreen(tip.z + 1, tip.r), pr = toScreen(tip.z, tip.r + 1);
    const d = dragToBar(e.clientX - at.x, e.clientY - at.y, { x: pz.x - o.x, y: pz.y - o.y }, { x: pr.x - o.x, y: pr.y - o.y });
    at = { x: e.clientX, y: e.clientY };
    if (!d) return;
    target.z = clamp(target.z + d.z, 0, st.len);
    if (drilling()) target.r = 0;
    else if (mode === 'tool' && pullsBack(tool, 0, d.r) && Math.abs(d.r) * RGAIN > Math.abs(d.z) * .5) { // mostly outward, not wobble along the bar
      // away from the work: the finger's full movement, starting from where the tool is
      const base = pullsBack(tool, target.r, tip.r) ? tip.r : target.r;
      target.r = clamp(base + d.r, 0, rmaxOf(st));
    } else target.r = clamp(Math.max(target.r + d.r * RGAIN, tip.r - .3), 0, rmaxOf(st)); // never far ahead of the cut
  });
  const release = e => {
    fingers.delete(e.pointerId);
    if (e.pointerId === pid) endStroke();
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) host.addEventListener(type, release);

  const STEP = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  function onKey(e) {
    if (!shown || blocked()) return;
    if (e.key === 'Escape') { e.stopPropagation(); onExit(); return; }
    if (e.key === 'Enter' && e.target === host) { e.preventDefault(); onSpin(); return; } // Enter on the view: Run or Stop
    if ((e.key === '[' || e.key === ']') && turnable()) { e.preventDefault(); e.stopPropagation(); turn(e.key === ']' ? 5 : -5); return; }
    const d = STEP[e.key];
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const st = getState(), big = e.shiftKey ? 5 : 1;
    const from = drilling() ? { z: drillTip(st), r: 0 } : { ...tip };
    const to = { z: clamp(from.z + d[0] * .05 * big, 0, st.len), r: drilling() ? 0 : clamp(from.r + d[1] * .02 * big, 0, rmaxOf(st)) };
    caught = false;
    if (st.spinning || marking()) send(from, to, .2); else tip = drilling() ? from : clear(st, to);
  }
  root.addEventListener('keydown', onKey);
  host.addEventListener('keydown', onKey);

  function setCutaway(on) { cutaway = on; onView(on); }
  const inside = () => mode === 'tool' && (HAND_TOOLS[tool].side === 'in' || HAND_TOOLS[tool].side === 'drill');
  root.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    // on an order only the blue marker can be chosen
    if (!getState().free && (b.hasAttribute('data-sand') || b.hasAttribute('data-coat') || b.dataset.grit || b.dataset.coatkind || (b.dataset.tool && b.dataset.tool !== 'marker'))) return;
    const wasInside = inside();
    if (b.dataset.tool) {
      if (b.dataset.tool !== tool || mode !== 'tool') angle = 0;   // a new tool starts square in the holder
      tool = b.dataset.tool; mode = 'tool';
      park();
    }
    else if (b.dataset.turn) turn(+b.dataset.turn);
    else if (b.dataset.size) { setToolSize('hand', tool, b.dataset.size); park(); }
    else if (b.dataset.act === 'box') { onBox(); return; }
    else if (b.hasAttribute('data-sand')) { angle = 0; mode = 'sand'; park(); }
    else if (b.dataset.grit) { grit = +b.dataset.grit; mode = 'sand'; }
    else if (b.hasAttribute('data-coat')) { if (!getState().wood) return; angle = 0; mode = 'coat'; park(); }
    else if (b.dataset.coatkind) { if (!getState().wood) return; coatKind = b.dataset.coatkind; mode = 'coat'; }
    else if (b.classList.contains('hp-spin')) { onSpin(); return; }
    else if (b.dataset.act === 'frame') onReframe(inside());
    else if (b.dataset.act === 'cut') setCutaway(!cutaway);
    sync();
    // inside work is hidden without the section view, and outside work is odd with it
    if (inside() !== wasInside) { setCutaway(inside()); onReframe(inside()); sync(); }
  });

  return {
    show() {
      root.hidden = false; shown = true;
      fingers.clear(); endStroke();
      tip = { z: getState().len / 2, r: 0 };
      cutaway = inside(); park(); onView(cutaway); sync(); show_(getState());
    },
    hide() {
      endStroke();
      angle = 0;
      shown = false; root.hidden = true;
      onView(false);
    },
    tick, inside,
    // picked in the tool box
    choose(key, id) {
      if (key !== tool || mode !== 'tool') angle = 0;
      tool = key; mode = 'tool';
      if (id) setToolSize('hand', key, id);
      if (!shown) return;
      park(); setCutaway(inside()); sync(); onReframe(inside());
    },
    isCurrent: (key, id) => tool === key && mode === 'tool' && (!id || sizeOf('hand', key) === id),
    marking,
  };
}
