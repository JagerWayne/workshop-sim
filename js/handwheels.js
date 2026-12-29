// Touch handwheels for the Cut tab: carriage Z, cross slide (diameter dial) and a compound slide.
// Shown in place of the jog pad. The maths is exported and checked by selfCheck(); the DOM is touched only in createHandwheels.
// Check with node (needs ES module syntax detection, Node 22.12+ or 23+):
import { vibrate } from './app/dom.js';
//   node -e "import('./js/handwheels.js').then(m => console.log(m.selfCheck()))"   -> [] means pass

export const DETENTS = 40;                 // detent ticks per turn of a wheel
export const MM_PER_TURN = {               // mm moved per full turn, by mode. x is radial (the dial shows twice it as diameter)
  fine:   { z: 0.5, x: 0.25, c: 0.25 },
  coarse: { z: 2,   x: 1,    c: 1 },
};
export const COMPOUND_MIN = -60, COMPOUND_MAX = 60; // compound angle, degrees from the Z axis
export const SIGN = { z: 1, x: 1, c: 1 };            // -1 flips one wheel; clockwise on screen is plus

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const AXES = ['z', 'x', 'c'];
const KEYS = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: DETENTS, PageDown: -DETENTS };

// Shortest signed change from prev to next (radians), in [-PI, PI).
export function angleDelta(prev, next) {
  return ((next - prev + Math.PI) % TAU + TAU) % TAU - Math.PI;
}

// Whole detents in the turns so far, and the part left over for the next move.
export function takeDetents(turns) {
  const n = Math.trunc(turns * DETENTS);
  return { n, rest: turns - n / DETENTS };
}

// mm moved by n detents on one axis in one mode.
export function mmForDetents(n, mode, axis) {
  return (n * MM_PER_TURN[mode][axis]) / DETENTS;
}

// Compound slide: moving cm along the slide at angleDeg from Z gives a Z move and a radial move.
export function compoundMove(cm, angleDeg) {
  const a = angleDeg * DEG;
  return { dz: cm * Math.cos(a), dx: cm * Math.sin(a) };
}

// Inverse of compoundMove: slide length and angle (deg, from Z) for a Z and radial move. Clamp with clampAngle.
export function compoundDecompose(dz, dx) {
  return { len: Math.hypot(dz, dx), angle: Math.atan2(dx, dz) / DEG };
}

export const clampAngle = deg => Math.min(COMPOUND_MAX, Math.max(COMPOUND_MIN, deg));

// Dial reading in mm. pos and zero are in cm; x is the radius, so its diameter is twice that.
export const dialMm = (pos, zero, axis) => (pos - zero) * (axis === 'x' ? 20 : 10);

function angleAt(el, e) {
  const r = el.getBoundingClientRect();
  return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
}

function wheel(axis, label, small) {
  return `<div class="hw-wheel${small ? ' small' : ''}" role="slider" tabindex="0" data-axis="${axis}" aria-label="${label}">` +
    `<div class="hw-face"></div><span class="hw-index" aria-hidden="true"></span></div>`;
}

// move(dzCm, dxRadiusCm) -> false when the machine refuses (the wheel stops). position() -> {z, x} in cm.
// onStart/onEnd bracket one drag or key step (for undo); onStart runs only once the wheel has moved.
export function createHandwheels(root, { move, position, onStart = () => {}, onEnd = () => {}, sound = () => {} }) {
  root.classList.add('hw');
  root.innerHTML =
    `<div class="hw-col" data-col="z"><div class="hw-read" data-read="z" aria-hidden="true"></div>${wheel('z', 'Carriage Z handwheel')}` +
      `<button type="button" class="hw-zero" data-zero="z"></button></div>` +
    `<div class="hw-col" data-col="x"><div class="hw-read" data-read="x" aria-hidden="true"></div>${wheel('x', 'Cross slide handwheel, diameter')}` +
      `<button type="button" class="hw-zero" data-zero="x"></button></div>` +
    `<div class="hw-col hw-c" data-col="c">` +
      `<div class="hw-mode" role="group" aria-label="Handwheel pitch"><button type="button" data-mode="fine" aria-pressed="true">Fine</button>` +
      `<button type="button" data-mode="coarse" aria-pressed="false">Coarse</button></div>` +
      `<div class="hw-read" data-read="c" aria-hidden="true"></div>${wheel('c', 'Compound slide wheel', true)}` +
      `<input type="range" class="hw-angle" min="${COMPOUND_MIN}" max="${COMPOUND_MAX}" step="1" value="0" aria-label="Compound angle, degrees"></div>`;
  root.hidden = true;

  const st = { mode: 'fine', zero: { z: null, x: null }, cAngle: 0 }; // zero: null = not zeroed, else position in cm
  const angleEl = root.querySelector('.hw-angle');
  const W = {};
  for (const axis of AXES) {
    const el = root.querySelector(`.hw-wheel[data-axis="${axis}"]`);
    W[axis] = { el, face: el.firstElementChild, rot: 0, drag: null, key: false };
  }

  function refresh() {
    const p = position();
    for (const axis of ['z', 'x']) {
      const zeroed = st.zero[axis] !== null;
      const v = dialMm(p[axis], zeroed ? st.zero[axis] : 0, axis).toFixed(2);
      root.querySelector(`[data-read="${axis}"]`).innerHTML =
        `${axis === 'z' ? 'Z' : 'Ø'} ${v} mm<span class="hw-tag">REL</span>`;
      root.querySelector(`[data-col="${axis}"]`).classList.toggle('zeroed', zeroed);
      const btn = root.querySelector(`[data-zero="${axis}"]`);
      btn.textContent = zeroed ? 'Clear zero' : `Zero ${axis.toUpperCase()}`;
      btn.setAttribute('aria-pressed', String(zeroed));
      W[axis].el.setAttribute('aria-valuetext', `${v} mm${zeroed ? ', relative to zero' : ''}`);
    }
    root.querySelector('[data-read="c"]').textContent = `${st.cAngle}°`;
    W.c.el.setAttribute('aria-valuetext', `compound at ${st.cAngle} degrees`);
    angleEl.value = st.cAngle;
  }

  // One move of n detents on an axis. Returns false when the machine refuses.
  function stepAxis(axis, n) {
    const cm = mmForDetents(n * SIGN[axis], st.mode, axis) / 10;
    let ok;
    if (axis === 'c') { const v = compoundMove(cm, st.cAngle); ok = move(v.dz, v.dx); }
    else ok = axis === 'z' ? move(cm, 0) : move(0, cm);
    refresh();
    return ok !== false;
  }

  function flash(el) {
    el.classList.add('refused');
    setTimeout(() => el.classList.remove('refused'), 400);
  }

  function endDrag(axis, refused = false) {
    const w = W[axis], d = w.drag;
    if (!d) return;
    w.drag = null;
    w.el.classList.remove('on');
    if (w.el.hasPointerCapture(d.id)) w.el.releasePointerCapture(d.id);
    if (d.open) onEnd();
    if (refused) { flash(w.el); vibrate([30, 40, 30]); }
  }

  // a held arrow key is one step: the first press opens it, the repeats move the wheel, the keyup (or blur) closes it
  function endKey(axis) {
    const w = W[axis];
    if (!w.key) return;
    w.key = false;
    onEnd();
  }

  // ends every drag and held key now: blur, a hidden tab, hide(), or a feed or thread started from the panel
  function cancel() {
    for (const axis of AXES) { endDrag(axis); endKey(axis); }
  }

  function onDown(axis, e) {
    const w = W[axis];
    if (w.drag || e.button > 0) return;
    e.preventDefault();
    w.el.setPointerCapture(e.pointerId);
    w.drag = { id: e.pointerId, last: angleAt(w.el, e), acc: 0, open: false };
    w.el.classList.add('on');
  }

  function onMove(axis, e) {
    const w = W[axis], d = w.drag;
    if (!d || e.pointerId !== d.id) return;
    const a = angleAt(w.el, e), da = angleDelta(d.last, a);
    d.last = a;
    w.rot += da / DEG;
    w.face.style.transform = `rotate(${w.rot}deg)`;
    const { n, rest } = takeDetents(d.acc + da / TAU);
    d.acc = rest;
    if (!n) return;
    if (!d.open) { onStart(); d.open = true; }
    sound('detent', axis);
    vibrate(4);
    if (!stepAxis(axis, n)) endDrag(axis, true);
  }

  for (const axis of AXES) {
    const w = W[axis];
    w.el.addEventListener('pointerdown', e => onDown(axis, e));
    w.el.addEventListener('pointermove', e => onMove(axis, e));
    // only the finger that started the drag ends it (a second finger's pointerup is ignored)
    const mine = e => e.pointerId === W[axis].drag?.id;
    w.el.addEventListener('pointerup', e => { if (mine(e)) endDrag(axis); });
    w.el.addEventListener('pointercancel', e => { if (mine(e)) endDrag(axis); });
    w.el.addEventListener('lostpointercapture', e => { if (mine(e)) endDrag(axis); });
    w.el.addEventListener('keydown', e => {
      const dir = KEYS[e.key];
      if (!dir) return;
      e.preventDefault();
      e.stopPropagation();
      if (w.drag) return;
      if (!w.key) { w.key = true; onStart(); }
      if (!stepAxis(axis, dir)) flash(w.el);
    });
    w.el.addEventListener('keyup', e => { if (KEYS[e.key]) endKey(axis); });
    w.el.addEventListener('blur', () => endKey(axis));
  }

  angleEl.addEventListener('input', () => { st.cAngle = clampAngle(+angleEl.value); refresh(); });
  angleEl.addEventListener('keydown', e => e.stopPropagation());

  root.querySelectorAll('[data-zero]').forEach(btn => btn.addEventListener('click', () => {
    const axis = btn.dataset.zero;
    st.zero[axis] = st.zero[axis] === null ? position()[axis] : null;
    refresh();
  }));

  root.querySelectorAll('[data-mode]').forEach(btn => btn.addEventListener('click', () => {
    st.mode = btn.dataset.mode;
    root.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
  }));

  return {
    show() { root.hidden = false; refresh(); },
    hide() { root.hidden = true; cancel(); },
    cancel,
    update: refresh,
    resetZero() { st.zero = { z: null, x: null }; refresh(); },
  };
}

// Assertions on the pure maths. Returns the names of failed checks ([] = all pass).
export function selfCheck() {
  const fails = [];
  const ok = (name, cond) => { if (!cond) fails.push(name); };
  const near = (a, b) => Math.abs(a - b) < 1e-9;

  ok('delta across the wrap', near(angleDelta(170 * DEG, -170 * DEG), 20 * DEG));
  ok('delta backwards across the wrap', near(angleDelta(-170 * DEG, 170 * DEG), -20 * DEG));
  ok('delta small step', near(angleDelta(1, 1.5), 0.5));
  ok('one turn is DETENTS detents', takeDetents(1).n === DETENTS && near(takeDetents(1).rest, 0));
  const part = takeDetents(0.03);
  ok('partial detent carried', part.n === 1 && near(part.rest, 0.03 - 1 / DETENTS));
  ok('negative detent carried', takeDetents(-0.03).n === -1 && near(takeDetents(-0.03).rest, -0.03 + 1 / DETENTS));
  ok('fine: one turn is 0.5 mm Z', near(mmForDetents(DETENTS, 'fine', 'z'), 0.5));
  ok('coarse: one turn is 2 mm Z', near(mmForDetents(DETENTS, 'coarse', 'z'), 2));
  ok('one detent fine Z', near(mmForDetents(1, 'fine', 'z'), 0.5 / DETENTS));
  const c = compoundMove(10, 30);
  ok('compound dz', near(c.dz, 10 * Math.cos(30 * DEG)));
  ok('compound dx', near(c.dx, 5));
  const back = compoundDecompose(c.dz, c.dx);
  ok('compound round trip', near(back.len, 10) && near(back.angle, 30));
  ok('compound at 0 is pure Z', near(compoundMove(3, 0).dx, 0));
  ok('clamp limits', clampAngle(90) === 60 && clampAngle(-90) === -60 && clampAngle(12) === 12);
  ok('dial Z mm', near(dialMm(1.5, 0.5, 'z'), 10));
  ok('dial X is diameter', near(dialMm(2.25, 2, 'x'), 5));
  return fails;
}
