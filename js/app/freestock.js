// Free mode: any size or shape of stock from the Free stock dialog, chucking it with the key, and leaving free mode.
// Nothing in free mode is paid or checked. The part is kept on this device (undo.js) so it can be continued. Leaving restores the default bar; levels and progress are never touched.
import { DATA } from '../data.js';
import { camera, controls, view } from '../scene.js';
import { createChucking } from '../chucking.js';
import { createFreeDialog } from '../freemode.js';
import { ask, closeSheet } from '../ui.js';
import { $ } from './dom.js';

export function installFreeStock(app) {
  const { lathe, s } = app;

  // the chucking scene: the stock is fitted to the chuck before it can be cut (free mode only)
  app.chuck = createChucking({ lathe, camera, controls, view, toast: app.toast, rebuild: () => app.rebuildMachine(), done: chuckDone });
  const busyChucking = () => app.chuck.active && (app.toast('Finish chucking the stock first: Done or Skip.', 'warn'), true);
  function startChucking() {
    app.closeHand();
    app.held.clear();
    closeSheet();
    app.chuck.start();
  }
  // Done or Skip: the offset and jaws stay with the stock; the tailstock centre comes back; the spindle runs at the tool's speed
  function chuckDone({ clamp, axis, offset }) {
    lathe.clamp = clamp;
    lathe.chuckAxis = axis;
    lathe.reset();
    app.clearUndo();
    app.requestSave(); // the chucked part is kept
    app.rebuildMachine();
    app.toolSpeed();
    app.openPanel(); // back to the control screen and its view of the lathe
    app.toast(lathe.faceplate ? 'Screwed to the faceplate: no tailstock, and a floor under the bore.' : `Chucked on the ${lathe.jawN}-jaw chuck: ${offset > 0 ? `offset ${offset.toFixed(2)} mm` : 'centred'}.`);
  }
  async function startFree({ len, r, part, model, name, material = 'steel', faceplate = false }) {
    if (busyChucking()) return;
    if (app.hasCut() && !await ask('Start free mode? The part you have cut here will be thrown away.', 'Free mode', 'Cancel', { destructive: true })) return;
    if (!app.hasCut() && !await app.mayReplaceSaved()) return; // a kept part is thrown away only when the player agrees
    let profile = [{ z0: 0, z1: len, r0: r, r1: r }];
    if (part) {
      // a shorter part is turned from a full-diameter bar at the chuck end
      const pad = len - part.length;
      profile = [...(pad > 1e-6 ? [{ z0: 0, z1: pad, r0: r, r1: r }] : []), ...part.profile.map(p => ({ ...p, z0: p.z0 + pad, z1: p.z1 + pad }))];
      profile.at(-1).z1 = len;
    }
    app.forgetPart(); // a new stock: the old part and its steps go
    s.free = { id: 'free', name, machine: 'lathe', tolerance: DATA.game.freeTolerance, payout: 0, profile, features: [] };
    lathe.setStock(len, r, { free: true, material, model, faceplate });
    app.rebuildMachine();
    app.setEmpty(false);
    app.loadOrder();
    app.toast(`${DATA.materials.stock[material].label} stock: ${Math.round(len * 100) / 10} mm long, ${model?.section ? model.section.map(v => Math.round(v * 200) / 10).join(' × ') : `Ø${Math.round(r * 200) / 10}`} mm. Nothing is paid.${model ? ' Imported models and square bars are not kept between visits.' : ' The part is kept on this device.'}`);
    // a bowl blank is screwed to its faceplate: no chucking to do
    if (faceplate) chuckDone({ clamp: Array(lathe.jawN).fill(1), axis: [0, 0], offset: 0 });
    else startChucking();
  }
  async function exitFree() {
    if (busyChucking()) return;
    if (app.hasCut() && !await ask('Leave free mode? The part you have cut here will be thrown away.', 'Leave free mode', 'Cancel', { destructive: true })) return;
    app.forgetPart();
    s.free = null;
    lathe.setStock(DATA.stock.default.len, DATA.stock.default.radius);
    app.rebuildMachine();
    app.loadOrder();
  }
  const freeDialog = createFreeDialog({ onStart: startFree, toast: app.toast });
  Object.assign(app, { busyChucking, startChucking, exitFree, startFree });

  $('#start-free').onclick = () => freeDialog.open();
  $('#free-btn').onclick = () => (busyChucking() || freeDialog.open());
  // from the menu, on free stock that has not been cut: chuck it again (a new random runout)
  $('#chuck-btn').onclick = () => {
    if (busyChucking()) return;
    if (!s.free) return app.toast('Chucking is for free-mode stock. Pick Free stock first.');
    if (lathe.faceplate) return app.toast('A bowl blank is screwed to its faceplate: it needs no chucking.');
    if (lathe.touched) return app.toast('Chuck the stock before cutting it.');
    startChucking();
  };
}
