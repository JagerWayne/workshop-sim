// Hand tools and sanding: free, centred, round stock only. The pad reports strokes; the engine does the cutting.
import { BAR_R, DZ, LEN } from '../config.js';
import { createHandPad } from '../handtools.js';
import { closeSheet } from '../ui.js';
import { $ } from './dom.js';

export function installHand(app) {
  const { lathe, s } = app;

  // why hand tools cannot be used on the stock, or null
  function handWhy() {
    if (!s.free) return 'Hand tools are for free-mode stock. Pick Free stock first.';
    if (lathe.bar || lathe.model || lathe.section || lathe.long || lathe.offsetCm) return 'Hand tools need round, centred stock up to 10 cm long. Not off-centre, rectangular, imported or longer stock.';
    return null;
  }
  function handStroke(stroke) {
    if (handWhy()) return {};
    const before = lathe.center, res = lathe.handStroke(stroke);
    if (lathe.center !== before) app.rebuildMachine(); // the tailstock centre backs off for inside work
    if (res.catch) app.sound('crash');
    return res;
  }
  const handPad = createHandPad($('#hand-tab'), {
    getState: () => ({ radii: lathe.radii, bore: lathe.bore, dz: DZ, len: LEN, rmax: BAR_R, spinning: lathe.rpm > 50, wood: lathe.wood }),
    onStroke: stroke => handStroke(stroke),
    onView: on => { lathe.cutaway = on; lathe.dirty = true; },
    onExit: () => { closeHand(); $('#hand-btn').focus(); }, // Done or Escape: focus goes back to the button that opened the pad
    onSpin: () => $('#p-spin').click(),
  });
  function openHand() {
    if (app.busyChucking()) return;
    if (s.empty) return app.toast('Put stock in the chuck first.', 'warn');
    const why = handWhy();
    if (why) return app.toast(why, 'warn');
    app.held.clear();
    closeSheet();
    lathe.stopCycle();
    s.handOn = true;
    $('#cut-tab').hidden = true;
    $('#panel-tab').hidden = true;
    $('#measure-tab').hidden = true;
    $('#side-panel').classList.add('handing');
    handPad.show();
  }
  function closeHand() {
    if (!s.handOn) return;
    s.handOn = false;
    handPad.hide();
    $('#side-panel').classList.remove('handing');
    app.showTab(false); // back to the Cut tab
  }
  Object.assign(app, { closeHand, handPad });

  $('#hand-btn').onclick = openHand;
  $('#hand-btn-p').onclick = openHand;
}
