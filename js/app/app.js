// The shared app state. Feature modules (js/app/*.js) receive this object and read and write it through app.
// Values that change over time live in app.s, so every module sees the latest one (a destructured copy would go stale).
// Cross-module calls go through app too: app.loadOrder(), app.restart(), and so on, each set by the module that owns it.
import { DATA } from '../data.js';
import { createAudio } from '../audio.js';
import { loadProgress } from '../storage.js';
import { $ } from './dom.js';

export const testing = new URLSearchParams(location.search).has('test');

export function createApp(levels) {
  const progress = testing ? { score: 0, cash: 0, paid: [] } : loadProgress();
  const app = {
    testing, levels, progress,
    paid: new Set(progress.paid),
    audio: createAudio(),
    held: new Map(),       // jog buttons and keys held down: element or key -> [dz, dx]
    s: {
      index: 0,            // the order in levels.json
      assisted: false,     // a preset was loaded: the order pays nothing
      free: null,          // the free-mode part while it is on: not a level, nothing is paid or saved
      empty: !testing && DATA.game.start.empty, // the bare chuck: no stock yet (?test always starts with an order)
      handOn: false,
      measuring: false,
      machine: null,       // the lathe's machine model (bench or desk)
      machineKind: 'bench',
      feedRate: DATA.game.defaults.feed,
      pitch: DATA.game.defaults.pitch,
      stepSize: DATA.game.defaults.jogStep,
      meshOn: !testing && DATA.game.start.mesh, // the wireframe is shown on request
      muted: false,
      savingOffcut: false, // Save after parting exports the cut-off piece, the menu the held one
      offcutExported: false,
      gfx: null,           // saved graphics choice (set by graphics.js)
      liveLevel: null,     // the quality that runs now (auto can step it down)
      fine: false,         // Shift held: jog at a quarter speed
      drawnDro: '',
      drawnPc: -1,
      dprSeen: 1,          // the device pixel ratio the renderer was last sized for
    },
  };
  app.level = () => app.s.free ?? levels[app.s.index];
  app.isLathe = () => app.level().machine === 'lathe';
  app.engine = () => (app.isLathe() ? app.lathe : app.mill);

  let toastTimer;
  app.toast = msg => {
    if ($('#toast').textContent !== msg) $('#toast').textContent = msg; // repeats would flood screen readers
    $('#toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('#toast').classList.remove('show'); $('#toast').textContent = ''; }, DATA.ui.toast.ms);
  };
  app.showCash = () => { $('#score').textContent = app.progress.score; $('#cash').textContent = app.progress.cash; };
  return app;
}
