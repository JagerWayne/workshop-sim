// Jogging: the step chips, the jog pad, the arrow keys and WASD. Keys belong to sliders, selects, text and open dialogs.
import { DATA } from '../data.js';
import { $, chips } from './dom.js';

export function installInput(app) {
  const { lathe, s, held } = app;
  // the audio context needs a user gesture before it may play
  addEventListener('pointerdown', () => app.audio.unlock());
  addEventListener('keydown', () => app.audio.unlock());

  // jog: 0 = hold to move continuously, otherwise one exact step per press. Values are cm (1 mm = .1); X is shown and
  // stepped as diameter. Default 1 mm (game.json defaults.jogStep). The panel's step switch clicks these same buttons, so both always agree.
  const JOG = DATA.game.controls.jogSteps;
  const jogLabel = v => (v ? String(+(v * 10).toFixed(2)) : 'Hold'); // shown in mm: .1 cm is 1
  chips($('#steps'), JOG.map(v => [v, jogLabel(v)]), v => { s.stepSize = v; app.held.clear(); }, JOG.indexOf(s.stepSize));
  // one press of a step is one undo step (app.undoable); a hold opens its step at the press (app.beginUndo)
  const stepJog = ([dz, dx], size) => app.undoable(() => { lathe.stopCycle(); lathe.move(dz * size, dx * size / 2); });

  for (const b of document.querySelectorAll('[data-jog]')) {
    const d = b.dataset.jog.split(',').map(Number);
    b.onpointerdown = e => {
      if (e.button) return;
      if (s.stepSize) return stepJog(d, s.stepSize);
      app.beginUndo();
      lathe.stopCycle();
      b.setPointerCapture(e.pointerId);
      app.held.set(b, d);
    };
    b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => app.held.delete(b);
    b.onclick = e => { if (!e.detail) stepJog(d, s.stepSize || DATA.game.defaults.jogStep); }; // Enter/Space on a focused button
    b.oncontextmenu = e => e.preventDefault(); // a long press on a phone must not open the menu
  }
  const KEYS = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] };
  // keys belong to sliders, selects, text and open dialogs while those have focus or are open
  // the control screen takes the arrows itself (panel.js), so the tool does not also jog
  const keysBelongElsewhere = e => e.target.closest?.('input, select, textarea, [contenteditable], dialog') || document.querySelector('dialog[open]') || !$('#panel-tab').hidden || app.chuck.active || app.toolBox.active || s.handOn || s.empty;
  addEventListener('keydown', e => {
    s.fine = e.shiftKey;
    if (!KEYS[e.code] || keysBelongElsewhere(e) || !app.isLathe() || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (s.measuring) return;
    if (!s.stepSize) { app.beginUndo(); lathe.stopCycle(); held.set(e.code, KEYS[e.code]); }
    else if (!e.repeat) stepJog(KEYS[e.code], s.stepSize);
  });
  addEventListener('keyup', e => { s.fine = e.shiftKey; held.delete(e.code); });
  addEventListener('blur', () => { held.clear(); s.fine = false; });
}
