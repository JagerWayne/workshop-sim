// Turns a user's SVG drawing into a lathe radius profile (cm), ready for a level's `profile`.
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { DATA } from './data.js';

const { maxLen: MAX_LEN, maxDia: MAX_DIA } = DATA.stock.limits, MIN_R = DATA.stock.minRadius; // cm; data/stock.json, the same numbers the stock dialog uses
const TOL = 0.005;  // cm of allowed simplification error (0.05 mm)
const EPS = 1e-4;   // cm; vertices closer than this are the same station
const MARGIN = 0.1; // cm; how far a frame must sit outside the shapes it surrounds

export function parseSVGProfile(text, { axis = 'auto', flip = false } = {}) {
  if (!['auto', 'centre', 'bottom'].includes(axis)) throw new Error('axis must be "auto", "centre" or "bottom".');
  if (typeof text !== 'string' || !text.trim()) throw new Error('The file is empty.');
  // DOMParser builds a detached document, so the drawing never touches the live page.
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (doc.querySelector('parsererror') || root.localName !== 'svg') throw new Error('This is not a readable SVG drawing.');

  const warnings = [];
  const mmPerUnit = drawingScale(root, warnings);
  const loader = new SVGLoader();
  // SVGLoader would otherwise convert unitless values at 90 dpi; 1 px = 1 mm keeps it consistent with the scale above.
  loader.defaultUnit = 'mm';
  loader.defaultDPI = 25.4;
  let paths;
  try { paths = loader.parse(text).paths; } catch (e) { throw new Error(`Could not read the drawing: ${e.message}`); }

  const k = mmPerUnit / 10;
  const outlines = [];
  for (const p of paths) for (const sub of p.subPaths) {
    const pts = [];
    for (const v of sub.getPoints(24)) {
      const q = { x: v.x * k, y: -v.y * k }; // SVG y points down; flip so the profile reads upward
      const last = pts.at(-1);
      if (!last || Math.hypot(q.x - last.x, q.y - last.y) > EPS) pts.push(q);
    }
    if (pts.length < 3) continue;
    const f = pts[0], l = pts.at(-1);
    const gap = Math.hypot(f.x - l.x, f.y - l.y);
    if (!sub.autoClose && gap > EPS) continue; // open strokes: dimension lines, centre lines
    if (gap <= EPS) pts.pop();
    if (pts.length >= 3) outlines.push(makeOutline(pts));
  }

  // A closed rectangle that surrounds other shapes is the border, not the part.
  const contains = (f, o) => o.box.minX > f.box.minX + MARGIN && o.box.maxX < f.box.maxX - MARGIN
    && o.box.minY > f.box.minY + MARGIN && o.box.maxY < f.box.maxY - MARGIN;
  const frames = outlines.filter(f => f.rect && outlines.some(o => o !== f && contains(f, o)));
  if (frames.length) warnings.push('Ignored the border frame.');
  const shapes = outlines.filter(o => !frames.includes(o)).sort((a, b) => b.area - a.area);
  if (!shapes.length) throw new Error('No closed outline found. Draw the part as one closed shape: its outline, with the lathe axis as a side or the bottom edge.');
  if (shapes.length > 1) warnings.push(`Ignored ${shapes.length - 1} smaller closed shape(s) such as text.`);
  const main = shapes[0];
  const { minY, maxY } = main.box;

  // Breakpoints sit on every vertex x, so shoulders (vertical edges) become exact segment ends.
  const edges = [];
  const n = main.pts.length;
  for (let i = 0; i < n; i++) {
    const p = main.pts[i], q = main.pts[(i + 1) % n];
    if (Math.abs(p.x - q.x) > EPS / 2) edges.push({ p, q, lo: Math.min(p.x, q.x), hi: Math.max(p.x, q.x) });
  }
  const yAt = (e, x) => e.p.y + (x - e.p.x) * (e.q.y - e.p.y) / (e.q.x - e.p.x);
  const xs = [];
  for (const x of main.pts.map(p => p.x).sort((a, b) => a - b)) if (!xs.length || x - xs.at(-1) > EPS) xs.push(x);

  const bands = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = xs[i], b = xs[i + 1], m = (a + b) / 2;
    const span = edges.filter(e => e.lo <= m && m <= e.hi);
    if (span.length < 2) throw new Error('The outline has a gap. Close every shape before exporting.');
    const ya = span.map(e => yAt(e, a)), yb = span.map(e => yAt(e, b));
    bands.push({ a, b, topA: Math.max(...ya), botA: Math.min(...ya), topB: Math.max(...yb), botB: Math.min(...yb) });
  }
  if (!bands.length) throw new Error('The outline has no length. Draw the part wider than a point.');
  const len = xs.at(-1) - xs[0];

  let mode = axis;
  if (axis === 'auto') {
    const symmetric = bands.every(b => Math.abs(b.topA + b.botA - minY - maxY) < 0.02 && Math.abs(b.topB + b.botB - minY - maxY) < 0.02);
    const flat = bands.reduce((sum, b) => sum + (Math.abs(b.botA - minY) < 0.02 && Math.abs(b.botB - minY) < 0.02 ? b.b - b.a : 0), 0);
    mode = symmetric ? 'centre' : flat >= 0.95 * len ? 'bottom' : null;
    if (!mode) {
      mode = 'centre';
      warnings.push('Could not tell the lathe axis; treated it as a full side view. Set the axis option if the shape is wrong.');
    }
  }
  const radius = (top, bot) => mode === 'bottom' ? top - minY : (top - bot) / 2;

  // Each band contributes its start and end; equal-x neighbours are jumps (shoulders) and stay as pairs.
  const knots = [];
  bands.forEach((b, i) => {
    if (i === 0) knots.push({ x: b.a, r: radius(b.topA, b.botA) });
    knots.push({ x: b.b, r: radius(b.topB, b.botB) });
    if (bands[i + 1]) knots.push({ x: b.b, r: radius(bands[i + 1].topA, bands[i + 1].botA) });
  });
  const clean = [];
  for (const kn of knots) {
    const last = clean.at(-1);
    if (last && Math.abs(last.x - kn.x) < EPS / 2 && Math.abs(last.r - kn.r) < TOL) continue;
    clean.push(kn);
  }

  let segs = [];
  const flush = piece => { if (piece.length > 1) segs.push(...simplify(piece)); };
  let piece = [clean[0]];
  for (let j = 1; j < clean.length; j++) {
    if (Math.abs(clean[j].x - clean[j - 1].x) < EPS / 2) { flush(piece); piece = [clean[j]]; }
    else piece.push(clean[j]);
  }
  flush(piece);

  const q4 = v => Math.round(v * 1e4) / 1e4;
  const x0 = segs[0].z0;
  segs = segs.map(s => ({ z0: q4(s.z0 - x0), z1: q4(s.z1 - x0), r0: q4(s.r0), r1: q4(s.r1) }));
  const length = segs.at(-1).z1;
  if (flip) segs = segs.reverse().map(s => ({ z0: q4(length - s.z1), z1: q4(length - s.z0), r0: s.r1, r1: s.r0 }));

  if (length < 0.5) throw new Error(`The drawing is only ${length.toFixed(2)} cm long. Check its units (mm, cm or inches).`);
  if (length > MAX_LEN) throw new Error(`The drawing is ${length.toFixed(1)} cm long; the stock is ${MAX_LEN} cm at most. Scale it down.`);
  const maxRadius = Math.max(...segs.flatMap(s => [s.r0, s.r1]));
  const minRadius = Math.min(...segs.flatMap(s => [s.r0, s.r1]));
  if (maxRadius * 2 > MAX_DIA + 1e-9) throw new Error(`The widest part is ${(2 * maxRadius).toFixed(1)} cm across; the stock is ${MAX_DIA} cm at most. Scale it down.`);
  if (minRadius < MIN_R - 1e-9) {
    const bad = segs.find(s => Math.min(s.r0, s.r1) < MIN_R);
    throw new Error(`The thinnest part is ${(2 * minRadius).toFixed(2)} cm across, at z ${bad.z0}–${bad.z1} cm. The lathe needs at least 0.5 cm across (radius ${MIN_R} cm); points or sharp tips can't be turned.`);
  }
  return { profile: segs, length, maxRadius, warnings };
}

// mm per drawing unit: the viewBox is what gets drawn, the width says how big it is in print.
function drawingScale(root, warnings) {
  const toMM = v => {
    const m = /^\s*(\d*\.?\d+(?:e[-+]?\d+)?)\s*(mm|cm|in|pt|pc|px)?\s*$/i.exec(v ?? '');
    return m ? parseFloat(m[1]) * { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 1, '': 1 }[(m[2] ?? '').toLowerCase()] : null;
  };
  const vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const vbW = vb.length === 4 ? vb[2] : 0;
  const wMM = toMM(root.getAttribute('width'));
  if (vbW > 0 && wMM) return wMM / vbW;
  // no viewBox: the coordinates are in the width's own units, so 5in over 5 units is 25.4 mm per unit
  const wNum = parseFloat(root.getAttribute('width'));
  if (!(vbW > 0) && wMM && wNum > 0) return wMM / wNum;
  if (!wMM && !(vbW > 0)) warnings.push('No size on the drawing: assumed 1 unit = 1 mm.');
  return 1;
}

function makeOutline(pts) {
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const box = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  let twiceArea = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    twiceArea += a.x * b.y - b.x * a.y;
  }
  const near = (u, v) => Math.abs(u - v) < EPS * 10;
  const rect = pts.every(p => (near(p.x, box.minX) || near(p.x, box.maxX)) && (near(p.y, box.minY) || near(p.y, box.maxY)));
  return { pts, box, area: Math.abs(twiceArea) / 2, rect };
}

// Douglas-Peucker on radius vs z, run inside one continuous piece so shoulders are never smoothed away.
function simplify(pts) {
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    let worst = -1, at = -1;
    for (let k = i + 1; k < j; k++) {
      const t = (pts[k].x - pts[i].x) / (pts[j].x - pts[i].x);
      const dev = Math.abs(pts[k].r - (pts[i].r + t * (pts[j].r - pts[i].r)));
      if (dev > worst) { worst = dev; at = k; }
    }
    if (worst > TOL) { keep[at] = true; stack.push([i, at], [at, j]); }
  }
  const out = [];
  let prev = 0;
  for (let k = 1; k < pts.length; k++) {
    if (!keep[k]) continue;
    out.push({ z0: pts[prev].x, z1: pts[k].x, r0: pts[prev].r, r1: pts[k].r });
    prev = k;
  }
  return out;
}
