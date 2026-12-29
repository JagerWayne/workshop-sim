// Drum scroll wheels for the Cut tab, in the style of a CAM app: carriage Z, tool table (compound slide) and cross slide X.
// Replaces js/handwheels.js. The motion maths is pure and checked by selfCheck() (node: [] = pass);
// the DOM is touched only inside createScrollWheels. Scroll sign: positive = +Z (carriage, tool table)
// or into the work (cross: the diameter reading falls).
// Rule: every requested graduation is delivered, at limited speed. The drum turns only by what the
// machine actually moved (position() before and after each move), so it never shows distance that was refused or clamped.
import { chips, vibrate } from './app/dom.js';

export const GRAD_PX = 12;                   // drum pixels per graduation (minor ruler spacing)
export const MULTS = [0.01, 0.1, 1, 10];     // mm per graduation
export const COMPOUND_MIN = -60, COMPOUND_MAX = 60;
export const HOLD_MS = 250, HOLD_SLOP = 2;   // the finger must stay within HOLD_SLOP px for HOLD_MS to autoscroll
export const RAMP_S = 1.8;                   // autoscroll reaches full speed after this long
export const FLICK_PX_S = 600;               // a release faster than this flicks: its inertia is added as distance
export const COAST_TAU = 0.35;               // s of inertia a flick adds (at most this much travel at full speed)
export const DT_MAX = 1 / 30;                // s, longest step: a frame hitch cannot jump the tool
export const FLUSH_CM = 1e-6;                // smaller moves are summed before move() is called
const EPS_MM = 1e-7;                         // backlog below this has arrived
const DEG = Math.PI / 180;

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const modPx = (a, b) => ((a % b) + b) % b;
const smooth = p => { const q = clamp(p, 0, 1); return q * q * (3 - 2 * q); };

// speed limits (mm/s) scale with the graduation: x10 glides at 25 mm/s of Z and 8 mm/s of diameter; x0.01 is very fine
export const vmaxZ = mult => Math.min(25, 5 * mult);
export const vmaxD = mult => Math.min(8, 1.6 * mult);
// the compound slide: its radial speed must stay within 4 mm/s and its Z speed within vz
export function slideVmax(vz, angleDeg) {
  const s = Math.abs(Math.sin(angleDeg * DEG)), c = Math.abs(Math.cos(angleDeg * DEG));
  return Math.min(vz, s > 1e-9 ? 4 / s : Infinity, c > 1e-9 ? vz / c : Infinity);
}

// Speed for a backlog: the peak of a move that speeds up and stops within b (v^2 = a*b), so it arrives smoothly.
export const backlogSpeed = (b, acc, vmax, dt) =>
  b === 0 ? 0 : Math.sign(b) * Math.min(vmax, Math.sqrt(acc * Math.abs(b)), Math.abs(b) / dt);
export const holdSpeed = (vmax, t) => vmax * smooth(t / RAMP_S);

export const createMotion = vmax => ({ vmax, b: 0, v: 0, hold: 0, holdT: 0 });
export const isIdle = m => !m.hold && m.b === 0 && m.v === 0;

// a drag, key or flick amount (mm) joins the backlog; nothing is dropped
export function pushMotion(m, mm) { m.b += mm; }
// autoscroll only starts once the backlog is spent (the caller checks b === 0), so it never discards distance
export function startHold(m, dir) { m.hold = Math.sign(dir); m.holdT = 0; }
export function stopHold(m) { m.hold = 0; m.holdT = 0; }
// inertia from a real flick, as distance: [] of zero below FLICK_PX_S
export function flickMm(pxPerS, mult, vmax) {
  if (Math.abs(pxPerS) < FLICK_PX_S) return 0;
  return clamp(pxToMm(pxPerS, mult), -vmax, vmax) * COAST_TAU;
}

// Advances one wheel by dt seconds. Returns the mm (of scroll) it moved, signed. Never more than was asked:
// the backlog is spent exactly; autoscroll is speed-limited and ramps up; on release it eases out.
export function stepMotion(m, dt) {
  dt = clamp(dt, 0, DT_MAX);
  if (dt <= 0) return 0;
  let target;
  if (m.hold) { m.holdT += dt; target = m.hold * holdSpeed(m.vmax, m.holdT); }
  else target = backlogSpeed(m.b, 4 * m.vmax, m.vmax, dt);
  target = clamp(target, -m.vmax, m.vmax);
  const acc = 4 * m.vmax;
  const rate = Math.abs(target) < Math.abs(m.v) ? 3 * acc : acc; // stopping eases out quickly
  m.v += clamp(target - m.v, -rate * dt, rate * dt);
  const full = m.v * dt;
  let d = full;
  if (!m.hold && m.b !== 0) {
    if (Math.sign(full) === Math.sign(m.b) && Math.abs(full) > Math.abs(m.b)) d = m.b; // never past the request
    m.b -= d;
    if (Math.abs(m.b) < EPS_MM) { d += m.b; m.b = 0; }
    if (m.b === 0 && d !== full) m.v = 0;
  }
  return d;
}

// finger speed (px/s) from the samples [[ms, px]] of the last 100 ms; stale samples give 0
export function fingerVelocity(samples, t) {
  let s = 0;
  for (const [ts, px] of samples) if (ts >= t - 100) s += px;
  return s / 0.1;
}

export const pxToMm = (px, mult) => px * mult / GRAD_PX;
export const pxFromMm = (mm, mult) => mm * GRAD_PX / mult;

// scroll mm -> tool move in cm: [Z] for carriage, the slide for the tool table, radius for the cross slide
export function scrollToCm(kind, mm, angleDeg = 0) {
  if (kind === 'top') return compoundMove(mm / 10, angleDeg);
  if (kind === 'x') return { dz: 0, dx: -mm / 20 };       // scrolling up: the diameter falls
  return { dz: mm / 10, dx: 0 };
}
export function compoundMove(cm, angleDeg) {
  const a = angleDeg * DEG;
  return { dz: cm * Math.cos(a), dx: cm * Math.sin(a) };
}
// the scroll (mm) the machine really moved between two positions (cm): the drum turns by this, not by the request
export function deliveredMm(kind, a, b, angleDeg = 0) {
  const dz = b.z - a.z, dx = b.x - a.x;
  if (kind === 'top') { const t = angleDeg * DEG; return (dz * Math.cos(t) + dx * Math.sin(t)) * 10; }
  if (kind === 'x') return -dx * 20;
  return dz * 10;
}
// Reading in mm since zero. pos and zero are cm; x is the radius, so the reading is the diameter change.
export const dialMm = (axis, pos, zero) => (pos - zero) * (axis === 'x' ? 20 : 10);

// the key that steps a drum: +1 or -1 graduation; PageUp/PageDown step ten
export function keyStep(kind, key) {
  const plus = kind === 'x' ? 'ArrowUp' : 'ArrowRight', minus = kind === 'x' ? 'ArrowDown' : 'ArrowLeft';
  if (key === plus) return 1;
  if (key === minus) return -1;
  if (key === 'PageUp') return 10;
  if (key === 'PageDown') return -10;
  return 0;
}

// Assertions on the pure maths. Returns the names of failed checks ([] = all pass).
export function selfCheck() {
  const fails = [];
  const ok = (name, c) => { if (!c) fails.push(name); };
  const near = (a, b, t = 1e-9) => Math.abs(a - b) <= t;
  const DT = 1 / 60;
  // steps a motion until idle and reports what it did
  function run(m, want, dt = DT, max = 200000) {
    const r = { sum: 0, steps: 0, peakSpeed: 0, peakDv: 0, over: false, idle: false };
    let prev = m.v;
    for (; r.steps < max && !isIdle(m); r.steps++) {
      const d = stepMotion(m, dt);
      r.sum += d;
      r.peakSpeed = Math.max(r.peakSpeed, Math.abs(d) / dt);
      r.peakDv = Math.max(r.peakDv, Math.abs(m.v - prev));
      prev = m.v;
      if (want && r.sum * Math.sign(want) > Math.abs(want) + 1e-9) r.over = true;
    }
    r.idle = isIdle(m);
    return r;
  }

  // every requested amount arrives in full, within the speed and acceleration limits, never overshooting
  for (const [vmax, mm] of [[25, 10], [5, 0.7], [0.05, 0.01], [8, -3], [25, 0.2], [25, 0.02]]) {
    const m = createMotion(vmax);
    pushMotion(m, mm);
    const r = run(m, mm);
    ok(`backlog ${vmax}/${mm} arrives in full`, r.idle && near(r.sum, mm, 1e-9));
    ok(`backlog ${vmax}/${mm} speed limit`, r.peakSpeed <= vmax + 1e-9);
    ok(`backlog ${vmax}/${mm} acceleration limit`, r.peakDv <= 3 * 4 * vmax * DT + 1e-9);
    ok(`backlog ${vmax}/${mm} no overshoot`, !r.over);
  }
  { // a long fast swipe is delivered in full, not dropped
    const m = createMotion(25); pushMotion(m, 300); const r = run(m, 300);
    ok('fast swipe is delivered in full', r.idle && near(r.sum, 300, 1e-7));
  }
  { const m = createMotion(5); pushMotion(m, 10); const d = stepMotion(m, 1); ok('dt hitch is clamped', Math.abs(d) <= 5 * DT_MAX + 1e-12); }
  { const m = createMotion(5); pushMotion(m, 3); pushMotion(m, 2); ok('pushes add up', m.b === 5); }

  // autoscroll: slow start, ramps to the maximum, never faster
  {
    const m = createMotion(10);
    startHold(m, 1);
    const s = [];
    for (let i = 0; i < 180; i++) { stepMotion(m, DT); s.push(m.v); }
    ok('hold starts slow', s[5] < 1);
    ok('hold ramps up', s.every((v, i) => i === 0 || v + 1e-12 >= s[i - 1]));
    ok('hold reaches full speed', s[179] >= 0.95 * 10);
    ok('hold never beyond vmax', Math.max(...s) <= 10 + 1e-9);
    stopHold(m);
    for (let i = 0; i < 40; i++) stepMotion(m, DT);
    ok('hold release eases to rest', m.v === 0 && isIdle(m));
  }
  { const m = createMotion(10); startHold(m, -1); const d = stepMotion(m, DT); ok('hold direction', d < 0); }

  // flicks: only above a real speed, and their inertia is distance that is delivered
  ok('slow release is not a flick', flickMm(100, 1, 5) === 0);
  ok('flick adds inertia', near(flickMm(900, 1, 5), 5 * COAST_TAU));
  ok('flick sign follows the swipe', flickMm(-900, 1, 5) < 0);

  // graduation speeds and signs
  ok('x0.01 Z speed is very fine', vmaxZ(0.01) < 0.1);
  ok('x10 Z speed is 25 mm/s', vmaxZ(10) === 25);
  ok('x10 diameter speed is 8 mm/s', vmaxD(10) === 8);
  ok('slide speed limited by the X limit', slideVmax(25, 60) <= 4 / Math.sin(60 * DEG) + 1e-9);
  ok('slide at 0 deg runs at Z speed', slideVmax(25, 0) === 25);
  ok('Z: 10 mm is 1 cm', near(scrollToCm('z', 10).dz, 1));
  ok('cross: scroll up reduces the radius', near(scrollToCm('x', 1).dx, -0.05));
  ok('cross reading is the diameter', near(dialMm('x', 2 + scrollToCm('x', 1).dx, 2), -1));
  ok('top at 90 deg moves radially', near(scrollToCm('top', 10, 90).dx, 1) && near(scrollToCm('top', 10, 90).dz, 0));
  ok('delivered: Z', near(deliveredMm('z', { z: 0, x: 2 }, { z: 0.3, x: 2 }), 3));
  ok('delivered: cross scroll up is diameter down', near(deliveredMm('x', { z: 0, x: 2 }, { z: 0, x: 1.95 }), 1));
  ok('delivered: top travel is along the slide', near(deliveredMm('top', { z: 0, x: 2 }, { z: 0, x: 2.5 }, 90), 5));
  ok('delivered: a refused move is zero', deliveredMm('top', { z: 1, x: 2 }, { z: 1, x: 2 }, 40) === 0);
  ok('dial Z mm', near(dialMm('z', 1.5, 0.5), 10));
  ok('dial X is diameter', near(dialMm('x', 2.25, 2), 5));
  ok('drum: one graduation is 12 px', near(pxToMm(GRAD_PX, 1), 1) && near(pxFromMm(pxToMm(7, 0.1), 0.1), 7));
  ok('x0.01: 12 px is 0.01 mm', near(pxToMm(12, 0.01), 0.01));
  ok('phase wraps', near(modPx(-1, GRAD_PX), GRAD_PX - 1));
  ok('keys: right and up are +', keyStep('z', 'ArrowRight') === 1 && keyStep('x', 'ArrowUp') === 1);
  ok('keys: the other axis is ignored', keyStep('z', 'ArrowUp') === 0 && keyStep('x', 'ArrowRight') === 0);
  ok('stale finger samples give no speed', fingerVelocity([[0, 10]], 200) === 0);
  ok('finger speed', near(fingerVelocity([[190, 6]], 200), 60));
  ok('compound dx', near(compoundMove(10, 30).dx, 5));
  return fails;
}

// ---------- the widget ----------

const fmt = v => (Math.abs(v) < 0.005 ? 0 : v).toFixed(2);

export function createScrollWheels(root, { move, position, onStart = () => {}, onEnd = () => {}, sound = () => {} }) {
  const q = sel => root.querySelector(sel);
  root.classList.add('sw');
  root.innerHTML =
    `<div class="sw-left">` +
      `<div class="sw-sel" data-sel="z" role="group" aria-label="Z: mm per graduation"></div>` +
      `<section class="sw-w" data-w="carriage"><div class="sw-head"><b>Carriage</b><span class="sw-d"></span><span class="sw-read"></span></div>` +
        `<div class="sw-row"><div class="sw-drum" data-drum="carriage" role="slider" tabindex="0" aria-label="Carriage drum, Z"><i class="sw-hair"></i></div>` +
        `<button type="button" class="sw-zero" data-zero="carriage" aria-label="Zero carriage">→0</button></div></section>` +
      `<section class="sw-w" data-w="top"><div class="sw-head"><b>Tool table</b><span class="sw-d"></span><span class="sw-read"></span></div>` +
        `<div class="sw-row"><div class="sw-drum" data-drum="top" role="slider" tabindex="0" aria-label="Tool table drum, travel"><i class="sw-hair"></i></div>` +
        `<button type="button" class="sw-zero" data-zero="top" aria-label="Zero tool table travel">→0</button></div>` +
        `<label class="sw-angle"><span>Angle</span><input type="range" class="sw-ang" min="${COMPOUND_MIN}" max="${COMPOUND_MAX}" step="1" value="0" aria-label="Compound angle, degrees"><output>0°</output></label></section>` +
    `</div>` +
    `<div class="sw-right">` +
      `<div class="sw-sel x" data-sel="x" role="group" aria-label="X: mm of diameter per graduation"></div>` +
      `<section class="sw-w" data-w="cross"><div class="sw-head"><b>Cross slide</b><span class="sw-d"></span><span class="sw-read"></span></div>` +
        `<div class="sw-row v"><div class="sw-drum v" data-drum="cross" role="slider" tabindex="0" aria-label="Cross slide drum, diameter"><i class="sw-hair"></i></div>` +
        `<button type="button" class="sw-zero" data-zero="cross" aria-label="Zero cross slide">→0</button></div></section>` +
    `</div>`;
  root.hidden = true;

  const angleEl = q('.sw-ang'), angleOut = q('.sw-angle output');
  const ws = [], by = {};
  const add = (name, kind) => {
    const blk = q(`[data-w="${name}"]`);
    const w = {
      name, kind, group: kind === 'x' ? 'x' : 'z', key: kind === 'x' ? 'x' : 'z', horizontal: kind !== 'x',
      el: q(`[data-drum="${name}"]`), readEl: blk.querySelector('.sw-read'), dEl: blk.querySelector('.sw-d'),
      zeroBtn: q(`[data-zero="${name}"]`), m: createMotion(1),
      ph: 0, zero: null, travel: 0, pz: 0, px: 0, drag: null, keyDir: 0, keyArm: 0, tick: null, buzz: 0,
    };
    ws.push(w); by[name] = w;
  };
  add('carriage', 'z'); add('top', 'top'); add('cross', 'x');

  const mult = { z: 1, x: 1 };
  let angle = 0, open = false, epoch = 0, rafId = 0, lastT = null;
  const now = () => performance.now();

  const tune = w => {
    const vz = vmaxZ(mult.z);
    w.m.vmax = w.kind === 'x' ? vmaxD(mult.x) : w.kind === 'top' ? slideVmax(vz, angle) : vz;
  };
  ws.forEach(tune);

  const busy = w => !!(w.drag || w.keyDir || w.pz || w.px || !isIdle(w.m));
  // a gesture is open from its first move until everything has stopped
  function settle() { if (open && !ws.some(busy)) { open = false; onEnd(); } }
  function ensureLoop() { if (!rafId) rafId = requestAnimationFrame(frame); }

  // ends the drag; a real flick adds its inertia as distance (a slow release adds nothing: the backlog simply finishes)
  function endDrag(w, flick) {
    const d = w.drag;
    if (!d) return;
    w.drag = null;
    w.el.classList.remove('on');
    if (w.el.hasPointerCapture(d.id)) w.el.releasePointerCapture(d.id);
    if (d.holding) stopHold(w.m);
    else if (flick) pushMotion(w.m, flickMm(fingerVelocity(d.samples, now()), mult[w.group], w.m.vmax));
  }
  // stops one wheel at once: its drag, autoscroll, backlog and pending move
  function halt(w) {
    if (w.drag) endDrag(w, false);
    Object.assign(w.m, { b: 0, v: 0, hold: 0, holdT: 0 });
    w.pz = 0; w.px = 0; w.keyDir = 0; w.keyArm = 0;
  }
  function refuse(w) {
    halt(w);
    w.el.classList.add('refused');
    setTimeout(() => w.el.classList.remove('refused'), 400);
    vibrate([30, 40, 30]);
  }
  // Sends the summed move. The drum turns by what the machine really moved; a refusal stops the wheel.
  function flush(w) {
    const z = w.pz, x = w.px;
    w.pz = 0; w.px = 0;
    if (!z && !x) return true;
    const e = epoch;
    if (!open) { open = true; onStart(); if (e !== epoch) return false; }
    const before = position();
    const ok = move(z, x);
    if (e !== epoch) return false;
    const after = position();
    const got = deliveredMm(w.kind, before, after, angle);
    w.ph += pxFromMm(got, mult[w.group]);
    if (w.kind === 'top') w.travel = (w.travel ?? 0) + got; // only this wheel's own moves, as on a real top slide
    if (ok === false) { refuse(w); return false; }
    return true;
  }
  function endKey(w) {
    if (!w.keyDir) return;
    w.keyDir = 0; w.keyArm = 0;
    stopHold(w.m);
    ensureLoop();
  }
  // A press autoscrolls only when the finger has truly rested for HOLD_MS and the backlog is spent.
  // Its direction is the swipe's (never against the drag); a press without a swipe uses the pressed half.
  function checkHold(w, t) {
    const d = w.drag;
    if (!d || d.holding || t - d.at < HOLD_MS || w.m.b !== 0) return;
    d.holding = true;
    let dir = d.swipe;
    if (!dir) {
      const r = w.el.getBoundingClientRect();
      dir = w.horizontal ? (d.ax < r.left + r.width / 2 ? -1 : 1) : (d.ay > r.top + r.height / 2 ? -1 : 1);
    }
    startHold(w.m, dir);
  }
  function tickSound(w, t) {
    const k = Math.floor(w.ph / GRAD_PX);
    if (w.tick === null) { w.tick = k; return; }
    if (k === w.tick) return;
    w.tick = k;
    if (t - w.buzz > 60) { w.buzz = t; sound('detent', w.kind); vibrate(4); }
  }
  const paint = w => {
    const s = w.horizontal ? w.ph : -w.ph;
    w.el.style.setProperty('--mn', `${modPx(s, GRAD_PX)}px`);
    w.el.style.setProperty('--mj', `${modPx(s, 5 * GRAD_PX)}px`);
  };

  function refresh() {
    const p = position();
    for (const w of ws) {
      let mm;
      if (w.kind === 'top') mm = w.travel ?? 0;
      else { if (w.zero === null) w.zero = p[w.key]; mm = dialMm(w.key, p[w.key], w.zero); }
      w.readEl.textContent = `${w.kind === 'x' ? 'Ø ' : ''}${fmt(mm)} mm`;
      w.dEl.textContent = `D = ${mult[w.group]} mm`;
      w.el.setAttribute('aria-valuetext', `${fmt(mm)} mm`);
      paint(w);
    }
    angleOut.textContent = `${angle > 0 ? '+' : ''}${angle}°`;
    angleEl.value = angle;
  }

  // one animation frame: the backlog, autoscroll and key holds move the tool; the gesture closes when all stop
  function frame(t) {
    rafId = 0;
    const dt = lastT === null ? 0 : (t - lastT) / 1000;
    lastT = t;
    const e = epoch;
    for (const w of ws) {
      checkHold(w, t);
      if (w.keyArm && t >= w.keyArm && w.m.b === 0) { w.keyArm = 0; startHold(w.m, w.keyDir); }
      const d = stepMotion(w.m, dt);
      if (d) { const c = scrollToCm(w.kind, d, angle); w.pz += c.dz; w.px += c.dx; }
      if (Math.max(Math.abs(w.pz), Math.abs(w.px)) >= FLUSH_CM || ((w.pz || w.px) && isIdle(w.m))) flush(w);
      if (e !== epoch) return; // a callback cancelled everything
      tickSound(w, t);
    }
    refresh();
    if (ws.some(busy)) rafId = requestAnimationFrame(frame);
    else { lastT = null; settle(); }
  }

  function onDown(w, e) {
    if (w.drag || e.button > 0) return; // a second finger on the same drum is ignored
    e.preventDefault();
    w.el.setPointerCapture(e.pointerId);
    w.drag = { id: e.pointerId, lx: e.clientX, ly: e.clientY, ax: e.clientX, ay: e.clientY, at: now(), holding: false, swipe: 0, samples: [] };
    w.el.classList.add('on');
    stopHold(w.m); // the finger takes over from autoscroll; any backlog still finishes
    w.keyDir = 0; w.keyArm = 0;
    ensureLoop();
  }
  function onMove(w, e) {
    const d = w.drag;
    if (!d || e.pointerId !== d.id) return;
    const t = now();
    const spx = w.horizontal ? e.clientX - d.lx : d.ly - e.clientY; // + is the drum's + direction
    d.lx = e.clientX; d.ly = e.clientY;
    if (Math.hypot(e.clientX - d.ax, e.clientY - d.ay) > HOLD_SLOP) {
      // any real movement restarts the rest timer and sets the swipe direction; it also ends an autoscroll
      d.ax = e.clientX; d.ay = e.clientY; d.at = t;
      if (spx) d.swipe = Math.sign(spx);
      if (d.holding) { d.holding = false; stopHold(w.m); }
    }
    if (d.holding || !spx) return;
    d.samples.push([t, spx]);
    while (d.samples.length && d.samples[0][0] < t - 150) d.samples.shift();
    pushMotion(w.m, pxToMm(spx, mult[w.group])); // the drum turns when the machine moves, not here
    ensureLoop();
  }

  function cancel() {
    epoch++;
    for (const w of ws) halt(w);
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    lastT = null;
    if (open) { open = false; onEnd(); }
  }
  function setMult(g, v) {
    mult[g] = v;
    for (const w of ws) if (w.group === g) { halt(w); tune(w); }
    refresh();
    settle();
  }

  for (const w of ws) {
    const mine = e => !!w.drag && e.pointerId === w.drag.id;
    w.el.addEventListener('pointerdown', e => onDown(w, e));
    w.el.addEventListener('pointermove', e => onMove(w, e));
    w.el.addEventListener('pointerup', e => { if (mine(e)) { endDrag(w, true); ensureLoop(); } });
    w.el.addEventListener('pointercancel', e => { if (mine(e)) { endDrag(w, false); ensureLoop(); } });
    w.el.addEventListener('lostpointercapture', e => { if (mine(e)) { endDrag(w, false); ensureLoop(); } });
    w.el.addEventListener('contextmenu', e => e.preventDefault()); // a long press is a hold, not a menu
    w.el.addEventListener('keydown', e => {
      const n = keyStep(w.kind, e.key);
      if (!n) return;
      e.preventDefault(); e.stopPropagation();
      if (w.drag || e.repeat || w.keyDir) return;
      w.keyDir = Math.sign(n); w.keyArm = now() + HOLD_MS;
      pushMotion(w.m, n * mult[w.group]);
      ensureLoop();
    });
    w.el.addEventListener('keyup', e => { if (keyStep(w.kind, e.key)) endKey(w); });
    w.el.addEventListener('blur', () => endKey(w));
    w.zeroBtn.addEventListener('click', () => {
      if (w.kind === 'top') w.travel = 0; else w.zero = position()[w.key];
      refresh();
    });
  }

  chips(q('[data-sel="z"]'), MULTS.map(v => [String(v), `x${v}`]), v => setMult('z', +v), 2);
  chips(q('[data-sel="x"]'), MULTS.map(v => [String(v), `x${v}`]), v => setMult('x', +v), 2);

  angleEl.addEventListener('input', () => {
    angle = clampAngle(+angleEl.value);
    const top = by.top;
    halt(top); tune(top);
    refresh();
    settle();
  });
  angleEl.addEventListener('keydown', e => e.stopPropagation());

  window.addEventListener('blur', cancel);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });

  return {
    show() { root.hidden = false; refresh(); },
    hide() { root.hidden = true; cancel(); },
    update: refresh,
    cancel,
    // the zero is taken again at the next reading; the tool table's travel starts again from here
    resetZero() { for (const w of ws) { w.zero = null; w.travel = 0; } refresh(); },
  };
}

export const clampAngle = deg => clamp(deg, COMPOUND_MIN, COMPOUND_MAX);
