// The machines and the 3D set: the lathe and mill engines, the bench and desk lathes, the work lamp, the swarf,
// the bench mirror, the render pipeline and the top view. Sets app.lathe, app.mill, app.sim, app.graphics and the
// machine helpers (rebuildMachine, applyBench, benchAim, placeLamp, makeMachine).
import { BAR_R, K, LEN, machineFor } from '../config.js';
import { DATA } from '../data.js';
import { camera, renderer, scene, view, lamp } from '../scene.js';
import { LatheEngine } from '../lathe.js';
import { CncMillEngine, GCodeSimulator } from '../mill.js';
import { createDeskLathe } from '../deskLathe.js';
import { createMachine } from '../machine.js';
import { createChips, BENCH } from '../chips.js';
import { createPlanarReflection } from '../render/planarReflection.js';
import { createPipeline } from '../render/pipeline.js';
import { createOverheadCamera } from '../render/overheadCamera.js';
import { createWorkshop } from '../workshop.js';
import { createTopView } from '../topview.js';
import { createToolChest } from '../toolchest.js';
import { $, vibrate } from './dom.js';

export function createWorld(app) {
  const { s, testing } = app;
  // the chips the cut throws off come from the engines' sound and chip hooks
  const hooks = {
    toast: app.toast,
    sound: name => { app.audio[name](); if (name === 'crash') vibrate(60); },
    chips: (...a) => app.swarf.emit(...a),
    clearChips: () => app.swarf?.clear(),
    severed: () => { app.setRpm(0); rebuildMachine(); if (!testing) app.keepOrDiscard(); },
    undoable: fn => app.undoable(fn), // a panel offset or index change is one undo step (lathe.setOffset, indexTo)
    steadyChanged: () => app.syncSteady?.(), // the rest was fitted, taken off, reset, or fell away with the part
  };
  app.sound = hooks.sound; // the sound and haptic cue for a crash, shared with the hand tools
  app.lathe = new LatheEngine(hooks);
  app.mill = new CncMillEngine(hooks);
  app.sim = new GCodeSimulator(app.mill);
  const { lathe } = app;

  // the bench lathe, or the desk lathe for small free stock (see machineFor in config.js); same interface
  const makeMachine = () => {
    s.machineKind = machineFor({ free: s.free, len: LEN, r: BAR_R });
    return (s.machineKind === 'desk' ? createDeskLathe : createMachine)(lathe.group, lathe.center);
  };
  s.machine = makeMachine();
  // the tube's light sits in the fixture, over the bed (group units + the group's x offset)
  const placeLamp = () => {
    const [x, y, z] = s.machine.tubeCentre;
    lamp.position.set(lathe.group.position.x + x, y, z);
    lamp.angle = DATA.scene.lamp.angle; lamp.penumbra = DATA.scene.lamp.penumbra; // a tube lights a wide area, not a spot
    // the desk lathe's lamp hangs lower, so its spot is brighter on the tool: the desk value is set in data/scene.json
    lamp.intensity = s.machineKind === 'desk' ? DATA.scene.lamp.intensity.desk : DATA.scene.lamp.intensity.bench;
    s.machine.setLamp(lamp.visible);
  };
  placeLamp();
  createOverheadCamera(lathe.carriage); // moves with the tool; on layer 1, so the top view never sees it
  app.swarf = createChips(lathe.group);
  app.shop = createWorkshop(scene);
  // the bench top (chips.js puts it at y -3.16); the mirror is skipped when the bench is off-screen
  app.reflection = createPlanarReflection(renderer, { scene, camera, y: BENCH.top, center: DATA.scene.reflection.center, size: DATA.scene.reflection.size, strength: DATA.scene.reflection.strength }); // the lathe bed
  // Low (and ?test) is the direct path; the HDR path and its passes are switched on for Medium/High in the settings step
  app.graphics = { hdr: !testing, ssao: !testing, reflection: !testing, volumetrics: !testing, bloom: !testing, tonemap: !testing };
  app.pipeline = createPipeline({ renderer, scene, camera, view, reflection: app.reflection, lamp, settings: app.graphics });
  app.topView = createTopView($('#topscreen'), { pipeline: app.pipeline, settings: app.graphics });
  // the tool box standing behind the lathe: a tap on it opens the tool tray, except while something else has the screen
  app.toolChest = createToolChest({ scene, camera, renderer, onOpen: () => app.openToolBox('lathe'),
    blocked: () => app.toolBox.active || app.chuck.active || !app.isLathe() || app.s.handOn || app.s.measuring || !!document.querySelector('dialog[open]') });

  // Replaces the machine with a new one for the current stock (its bed and tailstock are sized for the length).
  function rebuildMachine() {
    s.machine.dispose();
    s.machine = makeMachine();
    placeLamp();
    applyBench();
  }
  // The desk lathe stands on its own bench: the swarf, the bench mirror and the camera follow it; the bench lathe gets its values back.
  const deskBench = () => { const D = DATA.scene.deskBench, L = LEN / K; return { x0: D.x0, x1: L + D.lengthPad, z0: D.z0, z1: D.z1, top: D.top, floor: D.floor, tray: null }; };
  function applyBench() {
    if (s.machineKind === 'desk') {
      const e = deskBench();
      app.swarf.setBench(e);
      app.reflection.place(e.top, [(e.x0 + e.x1) / 2, 0], [e.x1 - e.x0, e.z1 - e.z0]);
    } else {
      app.swarf.setBench(BENCH);
      app.reflection.place(BENCH.top, DATA.scene.reflection.center, DATA.scene.reflection.size);
    }
  }
  // the bed centre of the bench lathe (its old offsets) or of the desk lathe
  const benchAim = off => (s.machineKind === 'desk' ? (LEN / K + .85) / 2 : off + (LEN / K - 8) / 2);

  Object.assign(app, { placeLamp, makeMachine, rebuildMachine, applyBench, benchAim });
}
