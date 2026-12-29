// Handwheels on the Cut tab: a toggle puts them in place of the jog pad (js/handwheels.js, css/handwheels.css).
// The wheels move the tool with the pad's rules: lathe.move refuses blocked moves and records crashes the same way.
// One drag is one undo step: the drag holds the step open (undo.js holdUndo) until the wheel lets go.
import { createHandwheels } from '../handwheels.js';
import { setPressed } from './dom.js';
import { $ } from './dom.js';

export function installWheels(app) {
  const { lathe, s } = app;
  const root = $('#hw'), steps = $('#steps'), pad = $('#pad'), toggle = $('#hw-toggle');

  const wheels = createHandwheels(root, {
    // the wheel's move is in cm: Z along the bar, and the radius across (the dial reads the diameter)
    // a cut that parts the bar is a successful move, not a refusal: lathe.move returns false there
    move: (dz, dx) => { app.beginUndo(); const was = lathe.parted, ok = lathe.move(dz, dx); return ok || (!was && lathe.parted); },
    position: () => ({ z: lathe.toolZ, x: lathe.toolX }),
    onStart: () => { app.holdUndo(1); app.beginUndo(); lathe.stopCycle(); },
    onEnd: () => app.holdUndo(-1),
  });

  // the jog pad and the wheels share the space: the step chips go with the pad
  const show = on => {
    s.wheels = on;
    steps.hidden = pad.hidden = on;
    if (on) wheels.show(); else wheels.hide();
    setPressed(toggle, on);
    toggle.textContent = on ? 'Jog pad' : 'Wheels';
  };
  toggle.onclick = () => show(!s.wheels);
  // a drag cannot outlive the window: leaving the page or hiding the tab ends it, so its undo step closes
  window.addEventListener('blur', () => wheels.cancel());
  document.addEventListener('visibilitychange', () => { if (document.hidden) wheels.cancel(); });
  show(false);

  // the readout follows the engine (a move from the pad, a feed, a cut or an undo changes it); the zero is display-only
  app.wheelsUpdate = () => { if (s.wheels && app.isLathe()) wheels.update(); };
  app.resetWheelZero = () => wheels.resetZero();
  app.wheelsCancel = () => wheels.cancel();
}
