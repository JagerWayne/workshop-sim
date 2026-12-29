// Scroll wheels on the Cut tab: the default control (js/scrollwheels.js). The Arrows toggle puts the jog pad and step row back.
// The wheels move the tool with the pad's rules: lathe.move refuses blocked moves and records crashes the same way.
// One drag is one undo step: the drag holds the step open (undo.js holdUndo) until the wheel lets go.
import { createScrollWheels } from '../scrollwheels.js';
import { $ } from './dom.js';

export function installWheels(app) {
  const { lathe, s } = app;
  const root = $('#sw'), steps = $('#steps'), pad = $('#pad'), toggle = $('#hw-toggle');
  const jogHead = $('.jog-head'), utility = $('#reset').parentElement;
  // the controls belong to a chuck, the tool box, a hand tool, measuring or an open dialog: no move (the pad's keys stand aside the same way)
  const owned = () => app.chuck.active || app.toolBox.active || s.handOn || s.measuring || !!document.querySelector('dialog[open]');

  const wheels = createScrollWheels(root, {
    // the wheel's move is in cm: Z along the bar, and the radius across (the dial reads the diameter)
    // a cut that parts the bar is a successful move, not a refusal: lathe.move returns false there
    move: (dz, dx) => {
      if (owned()) return false;
      app.beginUndo();
      const was = lathe.parted, ok = lathe.move(dz, dx);
      return ok || (!was && lathe.parted);
    },
    position: () => ({ z: lathe.toolZ, x: lathe.toolX }),
    onStart: () => { app.holdUndo(1); app.beginUndo(); lathe.stopCycle(); },
    onEnd: () => app.holdUndo(-1),
  });

  // the wheels and the jog pad share the space: the step chips go with the pad. The toggle sits in the row that is showing.
  // Wheel mode: the arrow row is gone, and the toggle joins Undo, Box, Coolant and Reset in the one slim row.
  const show = on => {
    s.wheels = on;
    steps.hidden = pad.hidden = jogHead.hidden = on;
    if (on) { utility.append(toggle); wheels.show(); } else { jogHead.append(toggle); wheels.hide(); }
    toggle.textContent = on ? 'Arrows' : 'Wheels';
  };
  toggle.onclick = () => show(!s.wheels);
  show(s.wheels);
  // a drag cannot outlive the window: leaving the page or hiding the tab ends it, so its undo step closes
  window.addEventListener('blur', () => wheels.cancel());
  document.addEventListener('visibilitychange', () => { if (document.hidden) wheels.cancel(); });
  // a tab change ends a drag in hand
  for (const b of [$('#tab-cut'), $('#tab-measure'), $('#tab-panel'), $('#hand-btn')]) b.addEventListener('click', () => wheels.cancel());

  // the readout follows the engine (a move from the pad, a feed, a cut or an undo changes it); the zero is display-only
  app.wheelsUpdate = () => { if (s.wheels && app.isLathe()) wheels.update(); };
  app.resetWheelZero = () => wheels.resetZero();
  app.wheelsCancel = () => wheels.cancel();
}
