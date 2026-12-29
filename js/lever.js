// The auto-feed lever on the Panel tab, beside the wheel. Pushed up or down, it drives the axis the switch picks
// (MENU drives Z). Up is the way the wheel and ▲ raise a value. It stays where it is left, like a power feed, and goes
// back to centre when the move stops (see update).
import { K, LEN, BAR_R } from './config.js';

const DEAD = .12; // a small dead zone around centre: the tool stops
const Z_MAX = .5, X_MAX = .05; // real cm/s of the tool: 5 mm/s along Z; 1 mm/s of diameter is 0.5 mm/s of radius
const SPINDLE_MIN = 50; // rpm: the same bar the power feed uses (lathe.startFeed)
const KNOB = 14; // px kept clear of the slot's ends (matches the knob's CSS)

// pull -1 (down) .. 1 (up) -> speed as a fraction of max: zero inside the dead zone, squared beyond it
export function leverSpeed(pull, max) {
  const a = Math.abs(pull);
  if (a <= DEAD) return 0;
  return Math.sign(pull) * max * ((a - DEAD) / (1 - DEAD)) ** 2;
}

export function createLever({ el, lathe, axis, toast, onEngage = () => {} }) {
  let pull = 0; // where the knob is, -1..1
  let drag = false, fitted = ''; // fitted: the tool and angle the lever was engaged with
  const tool = () => `${lathe.toolKey}/${lathe.angle}/${K}`;
  const engaged = () => leverSpeed(pull, 1) !== 0;
  const refuse = () => toast('Start the spindle before engaging the auto feed.');
  function text() {
    const v = leverSpeed(pull, 1);
    if (!v) return 'stopped';
    const dir = v > 0 ? 'up' : 'down';
    return axis() !== 'x' ? `Z ${dir} ${(Math.abs(v) * Z_MAX * K * 10).toFixed(1)} mm/s`
      : `diameter ${dir} ${(Math.abs(v) * X_MAX * K * 20).toFixed(2)} mm/s`;
  }
  function sync() {
    el.style.setProperty('--pos', pull);
    el.setAttribute('aria-valuenow', Math.round(pull * 100));
    el.setAttribute('aria-valuetext', text());
  }
  // false if refused (spindle stopped): the lever stays where it was
  function set(next) {
    const want = Math.max(-1, Math.min(1, next));
    if (leverSpeed(want, 1) && !engaged()) {
      if (lathe.rpm <= SPINDLE_MIN) return false;
      onEngage(); // undo step taken before the lever cuts
      lathe.stopCycle(); // engaging the lever cancels a power feed or thread cycle
      fitted = tool();
    }
    pull = want; sync();
    return true;
  }
  function release() {
    drag = false; // a finger still down must not put it back out
    if (pull) { pull = 0; sync(); }
  }
  // called each frame: moves the tool while the lever is out, and returns it to centre when the move stops
  function update(dt, active) {
    if (!pull) return;
    if (!active || tool() !== fitted || lathe.feed || lathe.cycle || lathe.rpm <= SPINDLE_MIN) return release();
    const v = leverSpeed(pull, 1);
    if (!v) return;
    const z = axis() !== 'x';
    // long bars move K times faster in engine cm, so the screen speed holds (as the jog and the power feed)
    const dz = z ? v * Z_MAX * dt * K : 0, dx = z ? 0 : v * X_MAX * dt * K;
    const crashes = lathe.crashes;
    const ok = lathe.move(dz, dx);
    // the limits lathe.move clamps to (free stock changes them): at one the tool cannot go further
    const atEnd = (dz > 0 && lathe.toolZ >= LEN + .6 * K) || (dz < 0 && lathe.toolZ <= -.5 * K) || (dx > 0 && lathe.toolX >= BAR_R + .7 * K) || (dx < 0 && lathe.toolX <= 0);
    // a refused move, a crash (or overheat) and a limit all stop the lever
    if (!ok || lathe.crashes !== crashes || atEnd) release();
  }

  // a lever left out must not keep cutting when nobody is looking
  addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);
  // y on the slot, from the middle: 1 at the top, -1 at the bottom
  const fromY = e => {
    const r = el.getBoundingClientRect();
    return Math.max(-1, Math.min(1, (r.top + r.height / 2 - e.clientY) / (r.height / 2 - KNOB)));
  };
  el.onpointerdown = e => {
    if (e.button) return;
    if (!set(fromY(e))) return refuse();
    drag = true;
    el.setPointerCapture(e.pointerId);
    el.focus({ preventScroll: true });
  };
  el.onpointermove = e => { if (drag) set(fromY(e)); };
  el.onpointerup = el.onpointercancel = el.onlostpointercapture = () => { drag = false; };
  el.onkeydown = e => {
    const by = { ArrowUp: .2, ArrowDown: -.2 }[e.key];
    if (!by && e.key !== 'Escape' && e.key !== 'Home') return;
    e.preventDefault();
    e.stopPropagation(); // or the arrows would also jog the tool
    if (!by) return release();
    if (!set(pull + by)) refuse();
  };
  sync();
  return { update, release, get engaged() { return engaged(); } };
}
