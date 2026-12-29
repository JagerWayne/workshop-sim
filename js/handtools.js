// Hand tools on the bar: outside (gouge, skew, parting, scraper), inside (drill, hollowing, inside scraper), plus sandpaper.
// carve() is pure (no DOM, runs under node). createHandPad() builds the touch pad inside a host element.
// Stock: radii[i] outer and bore[i] inner radius of slice i (cm, 0 = solid); z = (i + .5) * dz; free end at z = len.
import { DZ, mm } from './config.js';

export const WALL_MIN = .1;                                   // thinnest wall (cm) left without the thin flag
const WALL_KEEP = .03;                                        // cm: the bore never breaks through, so the part stays one piece
export const GRITS = [80, 120, 240, 400, 800, 1200];
const OFF = 60, AXY = 14, PADL = 12, PADR = 12, PADB = 10;    // css px: finger offset below the tip; canvas margins
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const vol = (a, b, dz) => Math.PI * Math.abs(a * a - b * b) * dz;   // cm^3 of the ring between radii a and b

// side: out = cuts radii; in = cuts bore; drill = on axis from the free end. tip.w = half width along z (drill: radius).
// rate = radial cut speed (cm/s) while spinning; limit = deepest pass the tool can take (cm) before a catch.
export const HAND_TOOLS = {
  gouge:    { key: 'gouge', label: 'Gouge', side: 'out', tip: { w: .25, shape: 'round' }, rate: { wood: .5, steel: .08 }, limit: { wood: .12, steel: .03 }, hint: 'Roughing: rounds the bar down.' },
  skew:     { key: 'skew', label: 'Skew', side: 'out', tip: { w: .18, shape: 'bevel' }, rate: { wood: .35, steel: .05 }, limit: { wood: .10, steel: .025 }, hint: 'Clean cuts and shoulders.' },
  parting:  { key: 'parting', label: 'Parting', side: 'out', tip: { w: .04, shape: 'flat' }, rate: { wood: .3, steel: .05 }, limit: { wood: .15, steel: .03 }, hint: 'Narrow groove; cuts deep.' },
  scraper:  { key: 'scraper', label: 'Scraper', side: 'out', tip: { w: .4, shape: 'flat' }, rate: { wood: .15, steel: .02 }, limit: { wood: .03, steel: .008 }, hint: 'Light finishing.' },
  drill:    { key: 'drill', label: 'Drill', side: 'drill', tip: { w: .4, shape: 'round' }, rate: { wood: 1.2, steel: .12 }, limit: { wood: .5, steel: .05 }, hint: 'On axis, from the free end. Drill before hollowing.' },
  hollow:   { key: 'hollow', label: 'Hollowing', side: 'in', tip: { w: .2, shape: 'round' }, shank: .3, rate: { wood: .4, steel: .05 }, limit: { wood: .10, steel: .025 }, hint: 'Needs a drilled pilot; reaches in from the free end.' },
  inscrape: { key: 'inscrape', label: 'Inside scraper', side: 'in', tip: { w: .35, shape: 'flat' }, shank: .3, rate: { wood: .15, steel: .02 }, limit: { wood: .03, steel: .008 }, hint: 'Finishes the inside of the bore.' },
};

const drillZs = new WeakMap();   // radii array -> live drill tip (cm); the bore array cannot hold it
// Lowest point the drill has reached (cm). Carve and the pad both use it.
export function drillTip(stock) {
  const { radii, bore, dz } = stock, top = topOf(radii), len = top * dz;
  let b = top; while (b > 0 && bore[b - 1] > 0) b--;
  if (b === top) return len;
  return Math.min(drillZs.get(radii) ?? len, (b + 1) * dz);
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

function drillCut(stock, tool, mat, sec, to, out, touch) {
  const { radii, bore, dz } = stock, N = radii.length, len = N * dz, top = topOf(radii);
  const zt = drillTip(stock), d = zt - clamp(to.z, 0, len);
  if (d <= 0) return out;
  out.load = d / tool.limit[mat];
  if (out.load > 1) { out.catch = true; return out; }
  const zn = zt - Math.min(d, tool.rate[mat] * sec);
  let b = top; while (b > 0 && bore[b - 1] > 0) b--;
  // Slices whose top is above the new tip get opened; the tip keeps its sub-slice position between calls.
  for (let i = b - 1; i >= 0 && (i + 1) * dz > zn + 1e-12; i--) {
    const S = bore[i], nb = Math.min(Math.max(S, tool.tip.w), radii[i] - WALL_KEEP);
    if (nb <= S) continue;
    bore[i] = nb; out.removed += vol(nb, S, dz); touch(i);
  }
  drillZs.set(radii, zn);
  return out;
}

// Cut the stock with one tool along a straight move from {z,r} to {z,r}, in substeps of at most dz.
// seconds = time spent on the move; wood = true for wood, false for steel. Mutates radii / bore.
// Returns { removed (cm^3), lo, hi (touched slice range, lo > hi if none), load (depth / limit), catch, inside, thin, blocked }.
export function carve(stock, key, from, to, { seconds = .5, wood = true } = {}) {
  const tool = HAND_TOOLS[key];
  if (!tool) throw new Error(`carve: unknown tool "${key}"`);
  const { radii, bore, dz } = stock, N = radii.length, len = N * dz;
  const mat = wood ? 'wood' : 'steel', sec = clamp(Number(seconds) || 0, 0, 2);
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
    const [a, b] = span(z, tool.tip.w, dz, N);
    // Depth of the pass: how far the commanded edge sits past the surface being cut.
    let depth = -Infinity;
    for (let i = a; i <= b; i++) {
      const p = prof(tool.tip, (i + .5) * dz - z);
      if (inside) { if (bore[i] >= tool.shank) depth = Math.max(depth, r - p - bore[i]); }
      else depth = Math.max(depth, radii[i] - r - p);
    }
    out.load = Math.max(out.load, depth / limit);
    if (depth > limit) { out.catch = true; break; }
    if (depth <= 0) continue;
    for (let i = a; i <= b; i++) {
      const p = prof(tool.tip, (i + .5) * dz - z);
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
  const keys = Object.keys(HAND_TOOLS);
  for (let k = 0; k < 300; k++) {
    const key = keys[Math.floor(rnd() * keys.length)];
    carve(F, key, { z: rnd() * 8, r: rnd() * 1.6 }, { z: rnd() * 8, r: rnd() * 1.6 }, { seconds: rnd(), wood: rnd() < .5 });
  }
  let inv = true;
  for (let i = 0; i < F.radii.length; i++) if (!(F.bore[i] >= 0 && F.radii[i] >= F.bore[i] - 1e-6)) { inv = false; break; }
  ok(inv, 'radii fell below bore');
  return { ok: bad.length === 0, failures: bad };
}
// bore at z is at least min (or exactly 0 when zero is set)
function bore_ok(stock, z, min, zero = false) {
  const v = stock.bore[Math.floor(z / stock.dz)];
  return zero ? v === 0 : v >= min;
}

// Touch pad: side view of the half section, tool buttons, sandpaper grits, see-inside and zoom.
// The pad never carves: it reports strokes to onStroke({mode, tool, grit, from, to, seconds}); the host carves
// (carve(...) for mode 'tool') and may return {catch, thin} from onStroke to show a catch or thin wall.
export function createHandPad(root, { getState, onStroke = () => {}, onView = () => {}, onExit = () => {}, onSpin = () => {} }) {
  root.classList.add('hp');
  root.hidden = true;
  root.innerHTML = `
    <div class="hp-top">
      <span class="hp-title">Hand tools</span>
      <span class="hp-read" aria-live="polite"></span>
      <button type="button" class="hp-spin">Run</button>
      <button type="button" class="primary hp-done">Done</button>
    </div>
    <canvas class="hp-cv" tabindex="0" role="application" aria-label="Side view of the bar. Arrow keys move the tool; Shift makes bigger steps."></canvas>
    <div class="hp-hint" aria-live="polite"></div>
    <div class="hp-tools" role="group" aria-label="Tools">
      <button type="button" data-tool="gouge">Gouge</button>
      <button type="button" data-tool="skew">Skew</button>
      <button type="button" data-tool="parting">Parting</button>
      <button type="button" data-tool="scraper">Scraper</button>
      <button type="button" data-tool="drill">Drill</button>
      <button type="button" data-tool="hollow">Hollow</button>
      <button type="button" data-tool="inscrape">Inside scraper</button>
      <button type="button" data-sand aria-pressed="false">Sandpaper</button>
    </div>
    <div class="hp-grits" role="group" aria-label="Grit" hidden>${GRITS.map(g => `<button type="button" data-grit="${g}" aria-pressed="false">${g}</button>`).join('')}</div>
    <div class="hp-view" role="group" aria-label="View">
      <button type="button" data-act="fit">Fit</button>
      <button type="button" data-act="out" aria-label="Zoom out">&minus;</button>
      <button type="button" data-act="in" aria-label="Zoom in">+</button>
      <button type="button" data-act="cut" aria-pressed="false">See inside</button>
    </div>`;
  const $ = s => root.querySelector(s);
  const cv = $('.hp-cv'), ctx = cv.getContext('2d'), readEl = $('.hp-read'), hintEl = $('.hp-hint');
  const toolBtns = [...root.querySelectorAll('[data-tool]')], sandBtn = $('[data-sand]');
  const gritBtns = [...root.querySelectorAll('[data-grit]')], gritRow = $('.hp-grits'), cutBtn = $('[data-act="cut"]'), spinBtn = $('.hp-spin');

  let mode = 'tool', tool = 'gouge', grit = 240, cutaway = false, zoom = 1, centreZ = null;
  let W = 1, H = 1, dpr = 1, sc = 40, z0 = 0;
  let tip = { z: 0, r: 0 }, target = null, pid = null, caught = false, thinNote = false, last = 0, raf = 0, shown = false, lastText = '', lastHint = '';

  const rmaxOf = st => Math.max(st.rmax || 0, .5) * 1.15;
  // Scale and window: fit the whole bar, then zoom about the centre.
  function view(st) {
    if (centreZ === null) centreZ = st.len / 2;
    const rmax = rmaxOf(st);
    const fit = Math.max(1, Math.min((W - PADL - PADR) / st.len, (H - AXY - PADB - OFF) / rmax));
    sc = fit * zoom;
    const visW = (W - PADL - PADR) / sc;
    z0 = clamp(centreZ - visW / 2, Math.min(0, st.len - visW), Math.max(0, st.len - visW));
  }
  const X = z => PADL + (z - z0) * sc, Y = r => AXY + r * sc;
  // The finger sits OFF px below the tip, so the finger never hides the cut. Finger at AXY + OFF is r = 0.
  function aim(x, y, st) {
    return { z: clamp(z0 + (x - PADL) / sc, 0, st.len), r: tool === 'drill' ? 0 : clamp((y - OFF - AXY) / sc, 0, rmaxOf(st)) };
  }
  function measure() {
    W = Math.max(1, Math.round(cv.clientWidth)); H = Math.max(1, Math.round(cv.clientHeight));
    dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  }
  function sync() {
    for (const b of toolBtns) { const on = mode === 'tool' && b.dataset.tool === tool; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    const sand = mode === 'sand';
    sandBtn.classList.toggle('on', sand); sandBtn.setAttribute('aria-pressed', String(sand));
    for (const b of gritBtns) { const on = +b.dataset.grit === grit; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    gritRow.hidden = !sand;
    cutBtn.classList.toggle('on', cutaway); cutBtn.setAttribute('aria-pressed', String(cutaway));
  }
  function draw() {
    if (!shown) return;
    const st = getState();
    view(st);
    const spinText = st.spinning ? 'Stop' : 'Run';
    if (spinBtn.textContent !== spinText) spinBtn.textContent = spinText;
    const { radii, bore, dz, len } = st, N = radii.length;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070c18'; ctx.fillRect(0, 0, W, H);
    ctx.setLineDash([6, 4]); ctx.strokeStyle = '#324468'; ctx.beginPath(); ctx.moveTo(PADL, AXY); ctx.lineTo(W - PADR, AXY); ctx.stroke(); ctx.setLineDash([]);
    // One column per pixel: outer surface is the largest radius, bore the smallest, of the slices in it.
    const cols = Math.ceil(W), outer = new Float32Array(cols), inner = new Float32Array(cols).fill(-1);
    const i0 = clamp(Math.floor(z0 / dz), 0, N - 1), i1 = clamp(Math.ceil((z0 + (W - PADL - PADR) / sc) / dz), 0, N - 1);
    for (let i = i0; i <= i1; i++) {
      const c = clamp(Math.floor(X((i + .5) * dz)), 0, cols - 1);
      outer[c] = Math.max(outer[c], radii[i]);
      inner[c] = inner[c] < 0 ? bore[i] : Math.min(inner[c], bore[i]);
    }
    for (let c = 0; c < cols; c++) {
      if (inner[c] < 0 || outer[c] <= 0) continue;
      const y0 = Y(inner[c]), y1 = Y(outer[c]);
      ctx.fillStyle = '#7c8aa0'; ctx.fillRect(c, y0, 1, y1 - y0);
      if (cutaway && inner[c] > 0) { ctx.fillStyle = 'rgba(56,189,248,.22)'; ctx.fillRect(c, AXY, 1, y0 - AXY); }
    }
    // Tool tip, the finger guide and the finger.
    const T = HAND_TOOLS[tool], tx = X(tip.z), ty = Y(tip.r), fy = ty + OFF, hw = Math.max(3, T.tip.w * sc);
    ctx.setLineDash([3, 3]); ctx.strokeStyle = '#94a3b8'; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx, fy); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = caught ? '#f87171' : '#38bdf8';
    if (T.tip.shape === 'round') { ctx.beginPath(); ctx.arc(tx, ty, Math.max(4, hw * .6), 0, Math.PI * 2); ctx.fill(); }
    else ctx.fillRect(tx - hw, ty - 3, 2 * hw, 6);
    if (pid !== null) { ctx.strokeStyle = '#94a3b8'; ctx.beginPath(); ctx.arc(tx, fy, 7, 0, Math.PI * 2); ctx.stroke(); }
    // Readouts: wall at the tip, and the hint line.
    const ic = clamp(Math.floor(tip.z / dz), 0, N - 1), wall = radii[ic] - bore[ic];
    const text = bore[ic] > 0 ? `Wall ${mm(wall, 1)} mm` : 'Solid';
    if (text !== lastText) { lastText = text; readEl.textContent = text; }
    readEl.classList.toggle('warn', bore[ic] > 0 && wall < WALL_MIN - 1e-9);
    let h = mode === 'sand' ? `Sandpaper ${grit}: rub the outside.` : T.hint;
    if (!st.spinning) h = 'Lathe stopped: place the tool, then start the lathe to cut.';
    else if (caught) h = 'Catch: lift, then go in shallower.';
    else if (thinNote) h = 'Thin wall: under 1 mm.';
    if (h !== lastHint) { lastHint = h; hintEl.textContent = h; }
  }
  // Sends one stroke piece to the host. Drill: the tip feeds down from its current bottom, never by more than the drill can cut.
  function emit(st, dt) {
    const sand = mode === 'sand', mat = st.wood ? 'wood' : 'steel';
    let from, to;
    if (!sand && tool === 'drill') {
      from = { z: drillTip(st), r: 0 };
      to = { z: Math.max(target.z, from.z - HAND_TOOLS.drill.rate[mat] * dt), r: 0 };
    } else { from = tip; to = { ...target }; }
    const res = onStroke({ mode: sand ? 'sand' : 'tool', tool: sand ? undefined : tool, grit, from, to, seconds: dt });
    tip = to;
    if (res && res.thin) thinNote = true;
    if (res && res.catch) { caught = true; tip = from; }
  }
  function frame(now) {
    raf = 0;
    if (!shown) return;
    const st = getState(), dt = clamp((now - last) / 1000, 0, .05);
    last = now;
    if (pid !== null && target) {
      if (!st.spinning) tip = tool === 'drill' && mode !== 'sand' ? { z: drillTip(st), r: 0 } : { ...target };
      else if (!caught) emit(st, dt);
    }
    draw();
    if (pid !== null) raf = requestAnimationFrame(frame);
  }
  const endStroke = () => { pid = null; caught = false; thinNote = false; };

  cv.addEventListener('pointerdown', e => {
    if (!shown || pid !== null || e.button > 0) return;
    const st = getState(); view(st);
    const rc = cv.getBoundingClientRect(), x = e.clientX - rc.left, y = e.clientY - rc.top;
    if (tip.z < z0 || tip.z > z0 + (W - PADL - PADR) / sc) { centreZ = clamp(tip.z, 0, st.len); view(st); }
    pid = e.pointerId;
    try { cv.setPointerCapture(pid); } catch (_) { /* synthetic pointer ids cannot be captured */ }
    target = aim(x, y, st);
    caught = false; thinNote = false;
    tip = tool === 'drill' && mode !== 'sand' ? { z: drillTip(st), r: 0 } : { ...target };   // from = to: no line from the old spot
    last = performance.now();
    if (!raf) raf = requestAnimationFrame(frame);
    e.preventDefault();
  });
  cv.addEventListener('pointermove', e => {
    if (e.pointerId !== pid) return;
    const st = getState(), rc = cv.getBoundingClientRect();
    target = aim(e.clientX - rc.left, e.clientY - rc.top, st);
  });
  const release = e => {
    if (e.pointerId !== pid) return;
    endStroke();
    try { cv.releasePointerCapture(e.pointerId); } catch (_) { /* already released */ }
    draw();
  };
  cv.addEventListener('pointerup', release);
  cv.addEventListener('pointercancel', release);
  cv.addEventListener('lostpointercapture', release);

  const STEP = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.stopPropagation(); onExit(); return; }
    const d = STEP[e.key];
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const st = getState(), big = e.shiftKey ? 5 : 1, sand = mode === 'sand';
    const drill = tool === 'drill' && !sand;
    const from = drill ? { z: drillTip(st), r: 0 } : { ...tip };
    const to = { z: clamp(from.z + d[0] * .05 * big, 0, st.len), r: drill ? 0 : clamp(from.r + d[1] * .02 * big, 0, rmaxOf(st)) };
    caught = false;
    let end = to;
    if (st.spinning) {
      const res = onStroke({ mode: sand ? 'sand' : 'tool', tool: sand ? undefined : tool, grit, from, to, seconds: .2 });
      if (res && res.catch) { caught = true; end = from; } // lift, then go in shallower: the tool stays where it was
      if (res && res.thin) thinNote = true;
    }
    tip = end;
    draw();
  });

  root.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (b.dataset.tool) { tool = b.dataset.tool; mode = 'tool'; if (tool === 'drill') tip = { z: drillTip(getState()), r: 0 }; }
    else if (b.hasAttribute('data-sand')) mode = 'sand';
    else if (b.dataset.grit) { grit = +b.dataset.grit; mode = 'sand'; }
    else if (b.classList.contains('hp-done')) { onExit(); return; }
    else if (b.classList.contains('hp-spin')) { onSpin(); draw(); return; }
    else if (b.dataset.act === 'fit') { zoom = 1; centreZ = getState().len / 2; }
    else if (b.dataset.act === 'in' || b.dataset.act === 'out') {
      zoom = clamp(b.dataset.act === 'in' ? zoom * 1.25 : zoom / 1.25, 1, 8);
      centreZ = clamp(tip.z, 0, getState().len);
    }
    else if (b.dataset.act === 'cut') { cutaway = !cutaway; onView(cutaway); }
    sync(); draw();
  });

  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { measure(); draw(); }).observe(cv);
  else addEventListener('resize', () => { measure(); draw(); });

  return {
    show() {
      root.hidden = false; shown = true;
      measure(); sync();
      const st = getState();
      if (tool === 'drill') tip = { z: drillTip(st), r: 0 };
      draw();
    },
    hide() {
      endStroke();
      cancelAnimationFrame(raf); raf = 0;
      shown = false; root.hidden = true;
    },
    draw,
  };
}
