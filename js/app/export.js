// Export part: the machined part in 3MF, OBJ, GLB or STL, and the cut-off piece after parting (Save or Discard).
import { BAR_R } from '../config.js';
import { WOOD } from '../lathe.js';
import { bakeWood } from '../wood.js';
import { bakeFinish } from '../finish.js';
import { bakePaint } from '../modelimport.js';
import { createExportDialog } from '../exportdialog.js';
import { ask } from '../ui.js';
import { $ } from './dom.js';

export function installExport(app) {
  const { lathe, s } = app;

  // The cut-off piece is saved or thrown away; the stock in the chuck stays as it is either way.
  async function keepOrDiscard() {
    if (!lathe.offcut) return; // faced off the very end: nothing fell
    const save = await ask('A piece was cut off. Save it or discard it?', 'Save', 'Discard', { destructive: 'no' });
    if (save) {
      s.savingOffcut = true; s.offcutExported = false;
      exportDialog.open();
      $('#export').addEventListener('close', () => {
        s.savingOffcut = false;
        if (!s.offcutExported) keepOrDiscard(); // cancelled: ask again rather than lose the piece
      }, { once: true });
    } else if (save === false) { lathe.offcut.dispose(); lathe.offcut = null; app.toolSpeed(); } // RUN again
  }
  // the machined part for export; wood gets its grain baked into a texture (STL has none, so it skips the bake)
  function makePart(format) {
    const piece = s.savingOffcut && lathe.offcut;
    const geometry = piece ? piece.clone() : lathe.partGeometry(), name = `${app.level().id}${lathe.material === 'steel' ? '' : `-${lathe.material}`}${piece ? '-cutoff' : ''}`;
    if (lathe.paint && format !== 'stl') {
      const baked = bakePaint(geometry, lathe.paint);
      geometry.dispose();
      return { geometry: baked.geometry, textureCanvas: bakeFinish(baked.canvas, lathe.finish), name };
    }
    // aluminium and brass keep their colour in the GLB (steel and wood use the default grey and the grain, as before)
    const color = lathe.material === 'steel' || lathe.wood ? undefined : parseInt(lathe.mat.color.slice(1), 16);
    if (!lathe.wood || format === 'stl') return { geometry, name, color };
    const baked = bakeWood(geometry, { axis: 'y', radius: BAR_R, tone: WOOD.tone, seed: WOOD.seed, plank: lathe.faceplate });
    geometry.dispose();
    return { geometry: baked.geometry, textureCanvas: bakeFinish(baked.canvas, lathe.finish), name };
  }
  // the cut-off piece counts as saved only once its file has downloaded
  const exportDialog = createExportDialog({ toast: app.toast, makePart, saved: () => { s.offcutExported = s.savingOffcut; } });
  Object.assign(app, { keepOrDiscard, exportDialog });

  $('#save-part').onclick = () => { if (s.empty) return app.toast('Put stock in the chuck first.', 'warn'); s.savingOffcut = false; exportDialog.open(); };
}
