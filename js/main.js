// App wiring: loads the levels, builds the shared app state and the machines, then installs each feature module
// (js/app/*.js) in the order they were written, and starts the workshop. Feature code lives in js/app/.
import { loadLevels } from './levels.js';
import { initUI } from './ui.js';
import { governorSelfCheck } from './render/settings.js';
import { createApp, testing } from './app/app.js';
import { createWorld } from './app/world.js';
import { installCutPanel } from './app/cutpanel.js';
import { installWheels } from './app/wheels.js';
import { installGcode } from './app/gcode.js';
import { installOrders } from './app/orders.js';
import { installFreeStock } from './app/freestock.js';
import { installHand } from './app/hand.js';
import { installUndo } from './app/undo.js';
import { installExport } from './app/export.js';
import { installMenu, installFullscreen } from './app/menu.js';
import { installGraphics } from './app/graphics.js';
import { installInput } from './app/input.js';
import { installLoop } from './app/loop.js';
import { $, vibrate } from './app/dom.js';

let levels;
try {
  const all = await loadLevels();
  levels = testing ? all : all.filter(l => l.enabled); // the self-test also covers machines that are switched off
} catch (e) {
  const box = $('#fatal');
  box.textContent = `Could not load the levels. ${e.message}`;
  box.hidden = false;
  vibrate([80, 40, 80]);
  document.title = 'SELF-TEST FAIL';
  throw e;
}
initUI();

const app = createApp(levels);
createWorld(app);
installCutPanel(app);
installWheels(app);
installGcode(app);
installOrders(app);
installFreeStock(app);
installHand(app);
installUndo(app);
installExport(app);
installMenu(app);
installFullscreen();
installGraphics(app);
installInput(app);
installLoop(app);

// start: the bare chuck (or the first order), then the page is ready
app.showCash();
app.loadOrder();
if (app.s.empty) app.setEmpty(true); // the bare chuck is the start, not an order
$('#loading').hidden = true;
document.body.dataset.ready = '1'; // index.html's fallback checks this before showing a start-up error
if (testing) {
  governorSelfCheck(); // throws, and so fails the self-test start, if the quality rules break
  const { selfTest } = await import('./selftest.js');
  selfTest({ levels, lathe: app.lathe, mill: app.mill, sim: app.sim, load: i => { app.s.index = i; app.loadOrder(); } });
}
