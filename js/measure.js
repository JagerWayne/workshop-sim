// Measuring tools for the turned part: vernier caliper, outside micrometer, steel rule, thread pitch gauge.
// surface(z) works in cm (1 unit = 1 cm = 10 mm); positions and readings here are mm.
import * as THREE from 'three';

const PITCHES = [1, 1.25, 1.5, 2, 2.5, 3];
const KNIFE = .03, ANVIL = .6, STEP = .005;   // cm: 0.3 mm knife jaw, 6 mm flat anvil, 0.05 mm sample spacing
const MAX = 80;                               // mm, bar length
const KIND = {
  'cal-od': { pts: 1, dec: 2, scale: 'vernier' },
  'cal-depth': { pts: 2, dec: 2, scale: 'vernier' },
  'cal-length': { pts: 2, dec: 2, scale: 'vernier' },
  mic: { pts: 1, dec: 2, scale: 'micro' },
  rule: { pts: 2, dec: 1, scale: 'rule' },
  pitch: { pts: 1, dec: 0, scale: '' },
};
const TOOLS = [['cal', 'Caliper'], ['mic', 'Micrometer'], ['rule', 'Steel rule'], ['pitch', 'Pitch gauge']];
const MODES = [['od', 'Ø outside'], ['depth', 'Groove depth'], ['length', 'Length']];

// Midpoints of 0.05 mm slices, so a position on a slice boundary never picks up float noise.
const mid = z => z + STEP / 2;
// Largest radius (cm) under a jaw `w` cm wide centred on z. A knife can sit in a groove; a 6 mm anvil always meets the land.
export function maxRadius(surface, z, w) {
  const n = Math.round(w / STEP);
  let r = 0;
  for (let i = 0; i < n; i++) r = Math.max(r, surface(z - w / 2 + (i + .5) * w / n).r);
  return r;
}
// Integer ticks first, then split, so 17.9999995 reads as 18.00 on the scale.
export const quantMM = (mm, tick) => Math.round(mm / tick) * tick;
// Reading in mm for the caliper, micrometer and rule. a, b are mm positions.
export function measureMM(kind, surface, a, b) {
  const za = a / 10, zb = b / 10;
  switch (kind) {
    case 'cal-od': return quantMM(20 * maxRadius(surface, za, KNIFE), .02);
    case 'mic': return quantMM(20 * maxRadius(surface, za, ANVIL), .01);
    case 'cal-depth': return quantMM(10 * Math.abs(maxRadius(surface, za, KNIFE) - maxRadius(surface, zb, KNIFE)), .02);
    case 'cal-length': return quantMM(Math.abs(b - a), .02);
    case 'rule': return quantMM(Math.abs(b - a), .5);
    default: return null;
  }
}
export const pitchMatch = pitch => PITCHES.find(p => Math.abs(p - pitch) < .01) ?? null;
export function pitchText(s) { // s = surface(z)
  if (!s.depth || !s.pitch) return 'No thread here';
  const p = pitchMatch(s.pitch);
  return p ? `Matches ${p} mm pitch` : `${s.pitch} mm pitch: no gauge leaf matches`;
}

/* ---------- scales (inline SVG, numbers only) ---------- */
const PX = 30;                                // px per mm on the vernier strip
const ln = (x, y1, y2, hi, dx = 0) => `<line x1="${x + dx}" x2="${x + dx}" y1="${y1}" y2="${y2}"${hi ? ' class="hi"' : ''}/>`;
const tx = (x, y, s) => `<text x="${x}" y="${y}">${s}</text>`;
const svg = (w, body) => `<svg viewBox="0 0 ${w} 96" width="${w}" aria-hidden="true">${body}</svg>`;

// Vernier: 50 divisions over 49 mm. Vernier line k sits at reading + 0.98k; the aligned line is k = t%50.
// Wide and scrolled to the aligned line, so each division stays readable.
function vernierSVG(mm) {
  const t = Math.round(mm * 50), F = Math.floor(t / 50), n = t % 50, base = F - 2, w = 56 * PX;
  let s = '';
  for (let m = base; m <= base + 55; m++) s += ln((m - base) * PX, 6, m % 5 ? 24 : 30) + (m % 5 || m < 0 ? '' : tx((m - base) * PX, 42, m));
  const zero = (t / 50 - base) * PX; // vernier zero; line k then lies at zero + 0.98k, and line n meets mark F+n
  for (let k = 0; k <= 50; k++) {
    const x = zero + .98 * k * PX;
    if (x >= 0 && x <= w) s += ln(x, 52, 76, k === n) + (k % 10 ? '' : tx(x, 90, k));
  }
  return svg(w, s);
}
// Micrometer: sleeve (whole mm above the datum, halves below) and thimble (50 divisions, 0.01 mm).
function microSVG(mm) {
  const t = Math.round(mm * 100), S = Math.floor(t / 50) * .5, n = t % 50;
  let s = '';
  for (let h = Math.round(S * 2) - 14; h <= Math.round(S * 2) + 14; h++) {
    const m = h / 2, x = 150 + (m - S) * 22, whole = Number.isInteger(m);
    if (x >= 0 && x <= 300 && m >= 0) s += ln(x, 6, whole ? 26 : 16) + (whole ? tx(x, 40, m) : '');
  }
  s += ln(150, 0, 34, true);
  for (let k = n - 25; k <= n + 25; k++) {
    const x = 150 + (k - n) * 6, d = ((k % 50) + 50) % 50;
    if (x >= 0 && x <= 300) s += ln(x, 50, d % 5 ? 64 : 74, k === n) + (d % 10 ? '' : tx(x, 90, d));
  }
  return svg(300, s);
}
// Steel rule: graduations every 0.5 mm in a 30 mm window, pointer at the length.
function ruleSVG(mm) {
  const t = Math.round(mm * 2);
  let s = '';
  for (let h = t - 30; h <= t + 30; h++) {
    const m = h / 2, x = 150 + (m - mm) * 10, whole = Number.isInteger(m);
    if (x >= 0 && x <= 300 && m >= 0) s += ln(x, 6, whole ? 34 : 22) + (whole && m % 5 === 0 ? tx(x, 52, m) : '');
  }
  return svg(300, s + ln(150, 0, 60, true));
}
const SCALES = { vernier: vernierSVG, micro: microSVG, rule: ruleSVG };

export function createMeasure({ panel, group, surface, ready }) {
  const st = { tool: 'cal', mode: 'od', pos: [20, 50], active: 0, valueOn: false };
  const kindOf = () => (st.tool === 'cal' ? `cal-${st.mode}` : st.tool);

  /* ---------- UI (built once) ---------- */
  const el = (tag, parent, props = {}, attrs = {}) => {
    const n = Object.assign(document.createElement(tag), props);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    parent.append(n);
    return n;
  };
  const btn = (row, label, onClick, aria) => el('button', row, { type: 'button', textContent: label, onclick: onClick }, aria ? { 'aria-label': aria } : {});
  const mark = (b, on) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); };
  const chooser = (row, entries, pick) => { // returns a function that marks the current choice
    const bs = entries.map(([k, t, aria]) => btn(row, t, () => { pick(k); refresh(); }, aria));
    return cur => entries.forEach(([k], i) => mark(bs[i], k === cur));
  };
  panel.classList.add('ms');
  const toolRow = el('div', panel, { className: 'ms-row' }, { role: 'group', 'aria-label': 'Tool' });
  const markTool = chooser(toolRow, TOOLS, k => { st.tool = k; });
  const modeRow = el('div', panel, { className: 'ms-row' }, { role: 'group', 'aria-label': 'Caliper mode' });
  const markMode = chooser(modeRow, MODES, k => { st.mode = k; });
  const posRow = el('div', panel, { className: 'ms-row' });
  const slider = el('input', posRow, { type: 'range', min: 0, max: MAX, step: .1, oninput: () => setPos(+slider.value) }, { 'aria-label': 'Position in millimetres' });
  const out = el('output', posRow, { className: 'ms-pos' });
  const ptRow = el('div', panel, { className: 'ms-row' }, { role: 'group', 'aria-label': 'Point to move' });
  const markPt = chooser(ptRow, [[0, 'A', 'Point A'], [1, 'B', 'Point B']], k => { st.active = k; });
  const fineRow = el('div', panel, { className: 'ms-row' }, { role: 'group', 'aria-label': 'Fine adjust' });
  [[-1, '−1', 'Minus 1 mm'], [-.1, '−0.1', 'Minus 0.1 mm'], [.1, '+0.1', 'Plus 0.1 mm'], [1, '+1', 'Plus 1 mm']]
    .forEach(([d, t, aria]) => btn(fineRow, t, () => setPos(st.pos[st.active] + d), aria));
  const scroll = el('div', panel, { className: 'ms-scale' }, { tabindex: 0, role: 'img', 'aria-label': 'Instrument scale' });
  const valRow = el('div', panel, { className: 'ms-row ms-val' });
  const valBtn = btn(valRow, 'Show value', () => { st.valueOn = !st.valueOn; refresh(); });
  const big = el('b', valRow), small = el('small', valRow);
  const status = el('p', panel, { className: 'ms-status' }, { role: 'status' });

  /* ---------- 3D gauge: x = along the bar, y = radial (up), z = width ---------- */
  const gauge = new THREE.Group();
  gauge.visible = false;
  group.add(gauge);
  // Gauges are deliberately oversized, outlined and drawn over the part so they read on a phone.
  const part = (w, h, d, color) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .95, depthTest: false }));
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x0b1020, transparent: true, depthTest: false })));
    m.renderOrder = 5;
    m.children[0].renderOrder = 6;
    m.visible = false; gauge.add(m); return m;
  };
  const YELLOW = 0xfacc15, ORANGE = 0xfb923c, CYAN = 0x22d3ee;
  const jaws = [part(.1, .7, .4, YELLOW), part(.1, .7, .4, YELLOW)];
  const anvils = [part(.6, .3, .4, CYAN), part(.6, .3, .4, CYAN)];
  const arms = [part(.16, .2, 1, ORANGE), part(.16, .2, 1, ORANGE)];
  const beam = part(.3, 1, .16, ORANGE), head = part(.7, .55, .24, YELLOW);
  const marks = [part(.14, 1, .14, CYAN), part(.14, 1, .14, ORANGE)];
  const bar = part(1, .34, .08, YELLOW), drop = part(.22, 1, .22, ORANGE), leaf = part(.8, .14, .7, 0x34d399);
  function place(kind) {
    const [a, b] = st.pos.map(p => p / 10);
    const at = (m, x, y, z) => { m.visible = true; m.position.set(x, y, z); return m; };
    gauge.children.forEach(m => { m.visible = false; });
    const ra = maxRadius(surface, mid(a), KNIFE), rb = maxRadius(surface, mid(b), KNIFE);
    // jaws or anvils touch at +-r; the frame passes in front of the part (+Z, towards the camera)
    const frame = (tips, r, height) => {
      const out = r + height, front = r + .6;
      tips.forEach((m, i) => at(m, a, (i ? -1 : 1) * (r + height / 2), 0));
      arms.forEach((m, i) => { at(m, a, (i ? -1 : 1) * (out - .1), front / 2).scale.z = front; });
      at(beam, a, 0, front).scale.y = 2 * out;
      at(head, a, out + .15, front);
    };
    if (kind === 'cal-od') frame(jaws, ra, .7);
    else if (kind === 'mic') frame(anvils, maxRadius(surface, mid(a), ANVIL), .3);
    else if (kind === 'pitch') at(leaf, a, ra + .07, .2);
    else {
      const top = Math.max(ra, rb) + .7;
      const post = (m, x, r) => { at(m, x, (r + top) / 2, 0).scale.y = top - r; };
      post(marks[0], a, ra);
      if (KIND[kind].pts > 1) post(marks[1], b, rb);
      if (kind === 'cal-depth') at(drop, a, (ra + rb) / 2, .2).scale.y = Math.max(Math.abs(ra - rb), .04);
      if (KIND[kind].pts > 1) at(bar, (a + b) / 2, top, 0).scale.x = Math.max(Math.abs(b - a), .15);
    }
  }

  /* ---------- reading and DOM ---------- */
  let last = '';
  function readNow(kind) {
    if (kind === 'pitch') return { mm: null, text: pitchText(surface(mid(st.pos[0] / 10))) };
    const mm = measureMM(kind, surface, st.pos[0], st.pos[1]);
    return { mm, text: mm === 0 && (kind === 'cal-od' || kind === 'mic') ? 'No part at this position' : '' };
  }
  function update() {
    const why = ready(), kind = kindOf(), k = KIND[kind];
    gauge.visible = !why;
    if (why) {
      if (last !== why) { last = why; status.textContent = why; scroll.innerHTML = ''; big.textContent = small.textContent = ''; }
      return;
    }
    place(kind);
    const { mm, text } = readNow(kind);
    // Radii are in the key: while cutting or in depth mode the gauge and reading can change without the reading text changing.
    const key = [kind, mm, text, st.valueOn, st.pos, maxRadius(surface, mid(st.pos[0] / 10), KNIFE), maxRadius(surface, mid(st.pos[1] / 10), KNIFE)].join('|');
    if (key === last) return;
    last = key;
    status.textContent = '';
    const hasScale = mm !== null && !text && k.scale;
    scroll.innerHTML = hasScale ? SCALES[k.scale](mm) : '';
    // Aligned mark F+n sits at (n+2)*PX in the strip (base = F-2): centre it, so the user only scrolls for other readings.
    if (hasScale && k.scale === 'vernier') scroll.scrollLeft = (Math.round(mm * 50) % 50 + 2) * PX - scroll.clientWidth / 2;
    const shown = text || (mm === null ? '' : `${mm.toFixed(k.dec)} mm`);
    big.textContent = st.valueOn ? shown : '';
    small.textContent = st.valueOn && mm !== null && !text ? `${(mm / 10).toFixed(k.dec + 1)} cm` : '';
  }

  function refresh() {
    const pts = KIND[kindOf()].pts;
    if (pts < 2) st.active = 0;
    markTool(st.tool); markMode(st.mode); markPt(st.active);
    modeRow.hidden = st.tool !== 'cal';
    ptRow.hidden = pts < 2;
    slider.value = st.pos[st.active];
    out.textContent = `${pts > 1 ? 'AB'[st.active] + ' ' : ''}${st.pos[st.active].toFixed(1)} mm`;
    mark(valBtn, st.valueOn);
  }
  function setPos(v) {
    st.pos[st.active] = Math.min(MAX, Math.max(0, Math.round(v * 10) / 10));
    refresh();
  }
  refresh();

  return {
    show(on) {
      panel.hidden = !on;
      gauge.visible = on;
      last = '';
      if (on) refresh();
    },
    update,
  };
}
