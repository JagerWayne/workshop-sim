// Orders: the bare chuck, loading an order onto the machine, next order, Reset Stock, Submit Part and the blueprint.
import { BAR_R, mm } from '../config.js';
import { blueprintSVG } from '../blueprint.js';
import { evaluate } from '../scoring.js';
import { saveProgress } from '../storage.js';
import { aim, clearSparks } from '../scene.js';
import { ask, closeSheet } from '../ui.js';
import { $ } from './dom.js';

export function installOrders(app) {
  const { s, lathe, mill, sim, levels, progress, paid, testing } = app;
  const isLathe = () => app.isLathe();

  // The bare chuck: the stock is hidden, the cut controls are inert, and the two choices show
  function setEmpty(on) {
    s.empty = on;
    lathe.setEmpty(on);
    for (const el of [$('#cut-tab'), $('#panel-tab'), $('#measure-tab'), $('#submit')]) el.inert = on;
    $('#start').hidden = !on;
    $('#topbox').hidden = on || !isLathe();
    if (on) { app.setRpm(0); $('#order').textContent = 'No stock in the chuck'; }
  }
  function loadOrder() {
    app.wheelsCancel?.(); // a coasting wheel stops before the part changes
    if (s.handOn) app.closeHand();
    const l = app.level();
    // name and tolerance always show; the badge and order count are hidden on phones (see style.css)
    $('#order').innerHTML = `<span class="badge">${l.machine}</span> <b></b> <span class="tol">±${mm(l.tolerance)} mm</span><span class="more"> · ${s.index + 1}/${levels.length} · $${l.payout}</span>${paid.has(l.id) ? ' <span class="paid">· paid</span>' : ''}`;
    $('#order b').textContent = l.name;
    if (s.free) $('#order .more').textContent = ' · free mode · nothing paid';
    lathe.group.visible = isLathe();
    mill.group.visible = !isLathe();
    $('#lathe-panel').hidden = !isLathe();
    $('#mill-panel').hidden = isLathe();
    $('#topbox').hidden = !isLathe() || s.empty; // the top view sits under the empty-start card otherwise
    $('#save-part').hidden = !isLathe();
    $('#heat').hidden = !isLathe();
    $('#legend').hidden = true;
    closeSheet();
    app.held.clear();
    app.showTab(false);
    if (isLathe()) app.toolSpeed();
    sim.program = [];
    s.assisted = false;
    app.restart();
    app.clearUndo(); // a new order, stock or restart: its steps are not kept
    app.engine().load(l);
    app.resetWheelZero?.(); // the wheels' readout zero is a display setting: a new order or stock clears it
    clearSparks();
    aim(isLathe() ? [app.benchAim(.6), 0, 0] : [0, .5, 0], isLathe() ? [1, 4.5, 10] : [3, 7.5, 8]); // long bars: aim at the middle
    if (isLathe() && !testing && !s.empty) app.openPanel(); // the control screen is the normal way in
    app.panel.reset();
    app.lever.release();
  }
  // Only lathe parts can be checked for cuts cheaply; for anything else we always ask.
  // .0001 cm: a 0.01 mm diameter step is a radius of .0005 cm, so it still counts as a cut
  const hasCut = () => !isLathe() || lathe.crashes > 0 || lathe.radii.some(r => r < BAR_R - .0001)
    || lathe.knurl.some(Boolean) || lathe.threadDepth.some(d => d > 0) || lathe.shaped || lathe.touched // neither changes the radius
    || lathe.finish.mark.some(Boolean) || lathe.finish.coat.some(Boolean); // blue marker ink and oil or wax are part of the work: asks before it is thrown away
  Object.assign(app, { setEmpty, loadOrder, hasCut });

  $('#start-order').onclick = async () => {
    if (!await app.mayReplaceSaved()) return; // a kept part is thrown away only when the player agrees
    app.forgetPart(); setEmpty(false); loadOrder();
  };
  $('#next-btn').onclick = async () => {
    if (app.busyChucking()) return;
    if (s.free) return app.exitFree();
    if (hasCut() && !await ask('Start the next order? The part you have cut here will be thrown away.', 'Next order', 'Cancel', { destructive: true })) return;
    app.forgetPart();
    s.index = (s.index + 1) % levels.length;
    setEmpty(false);
    loadOrder();
  };
  $('#reset').onclick = async () => {
    if (app.busyChucking()) return;
    if (hasCut() && !await ask('Reset Stock? This clears the cut and any crash count on this part.', 'Reset Stock', 'Cancel', { destructive: true })) return;
    if (!isLathe()) return app.restart();
    app.forgetPart(); // Reset Stock: the cut, the saved copy and its steps go
    app.wheelsCancel?.(); app.resetWheelZero?.();
    const centre = lathe.center;
    lathe.reset();
    app.lever.release();
    if (lathe.center !== centre) app.rebuildMachine(); // a parted bar is whole again: the centre comes back
  };

  $('#submit').onclick = () => {
    if (s.free) return app.toast('Free mode is not checked or paid. Leave it from the menu to submit an order.');
    const l = app.level(), e = app.engine();
    const [actual, target] = isLathe() ? [lathe.radii, lathe.targetRadii] : [mill.heights, mill.targetHeights];
    const missing = isLathe() ? (l.features ?? []).filter(f => !lathe.has(f)) : [];
    if (isLathe()) { lathe.stopCycle(); app.lever.release(); }
    const res = evaluate(l, actual, target, { crashes: e.crashes, assisted: !isLathe() && s.assisted, missing, bore: isLathe() ? lathe.bore : null, targetBore: isLathe() ? lathe.targetBore : null });
    e.showHeat(true);
    const unit = isLathe() ? ' mm' : '', err = `avg error ${isLathe() ? mm(res.avgErr, 3) : res.avgErr.toFixed(3)}${unit}${l.bore ? `, bore error ${mm(res.boreErr, 3)} mm` : ''}`;
    if (missing.length) return app.toast(`FAIL · missing ${missing.map(f => `${f.type} ${+mm(f.z0, 1)}–${+mm(f.z1, 1)} mm`).join(', ')}`);
    if (!res.pass) return app.toast(`FAIL · ${err} is over ${isLathe() ? mm(l.tolerance) : l.tolerance}${unit}`);
    if (res.assisted) return app.toast(`PASS with preset · no pay (${err})`);
    if (paid.has(l.id)) return app.toast(`PASS · already paid for this order (${err})`);
    paid.add(l.id);
    app.forgetPart(); // paid: the part is finished, so it is not kept
    $('#order').insertAdjacentHTML('beforeend', ' <span class="paid">· paid</span>');
    progress.score += res.accuracy;
    progress.cash += res.payout;
    if (!testing) saveProgress({ ...progress, paid: [...paid] });
    app.showCash();
    app.toast(`PASS · ${res.accuracy}% · +$${res.payout}${res.crashes ? ` after ${res.crashes} crash(es)` : ''} (${err})`);
  };

  $('#blueprint-btn').onclick = () => {
    const l = app.level();
    $('#bp-title').textContent = `${l.name} (tolerance ±${mm(l.tolerance)} mm)`;
    $('#bp').innerHTML = blueprintSVG(l);
    $('#modal').showModal();
  };
}
