// Hand tools and sanding: free, centred, round stock only. The 3D tool is dragged on the view; the engine does the cutting.
import * as THREE from 'three';
import { BAR_R, DZ, LEN, K } from '../config.js';
import { camera, controls, renderer, view, frame } from '../scene.js';
import { createHandModels } from '../handmodels.js';
import { createHandPad } from '../handtools.js';
import { closeSheet } from '../ui.js';
import { $, select } from './dom.js';

export function installHand(app) {
  const { lathe, s } = app;

  // why hand tools cannot be used on the stock, or null
  function handWhy() {
    if (!s.free && !handPad.marking()) return 'Hand tools are for free-mode stock. Pick Free stock first.'; // an order takes the blue marker only
    if (lathe.long) return 'Hand tools need stock up to 10 cm long.';
    const rough = lathe.notRound();
    return rough ? `Hand tools need a round, centred part: ${rough}.` : null;
  }
  function handStroke(stroke) {
    if (handWhy()) return {};
    app.beginUndo(); // one step per stroke: taken at its first piece, closed when the pointer or key lifts (undo.js)
    const before = lathe.center, res = lathe.handStroke(stroke);
    if (lathe.center !== before) app.rebuildMachine(); // the tailstock centre backs off for inside work
    if (res.catch) app.sound('crash');
    return res;
  }
  const host = renderer.domElement, at = new THREE.Vector3();
  const models = createHandModels(lathe.group);
  function toScreen(z, r) {
    lathe.group.localToWorld(at.set(z / K, 0, r / K)).project(camera);
    return { x: (at.x + 1) / 2 * host.clientWidth, y: (1 - at.y) / 2 * host.clientHeight };
  }
  // look down on the work from the operator's side, with the whole bar across the screen.
  // Drill and inside tools come in from the free end, so room is left there for them.
  let endRoom = false;
  function reframe(inside = endRoom) {
    endRoom = inside;
    frame();
    const len = LEN / K, width = len + (inside ? 7 : 2.5);
    const dist = width / (2 * Math.tan(camera.fov * Math.PI / 360) * camera.aspect);
    controls.target.set(lathe.group.position.x + len / 2 + (inside ? 2.3 : 0), 0, 0);
    camera.position.set(0, .85, .53).multiplyScalar(Math.min(controls.maxDistance, Math.max(8, dist))).add(controls.target);
  }
  const handPad = createHandPad($('#hand-tab'), host, {
    getState: () => ({ radii: lathe.radii, bore: lathe.bore, dz: DZ, len: LEN, rmax: BAR_R, spinning: lathe.rpm > 50, wood: lathe.mat.hand === 'wood', free: s.free }),
    toScreen,
    onStroke: stroke => handStroke(stroke),
    onView: on => { lathe.cutaway = on; lathe.dirty = true; },
    onExit: () => { closeHand(); $('#hand-btn').focus(); }, // Escape: focus goes back to the Hand tab
    onSpin: () => $('#p-spin').click(),
    onReframe: reframe,
    onBox: () => app.openToolBox('hand'),
    blocked: () => !!app.toolBox.active, // taps on the tool box are not strokes
  });
  // while by hand, one finger (or the left button) moves the tool; two fingers (or the right button) turn the view
  let before = null;
  function handControls(on) {
    if (on) {
      before = { pos: camera.position.clone(), target: controls.target.clone(), one: controls.touches.ONE, two: controls.touches.TWO, left: controls.mouseButtons.LEFT, right: controls.mouseButtons.RIGHT };
      Object.assign(controls.touches, { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE });
      Object.assign(controls.mouseButtons, { LEFT: null, RIGHT: THREE.MOUSE.ROTATE });
      host.tabIndex = 0;
      host.setAttribute('aria-label', 'Hand tool on the bar. Arrow keys move it; Shift makes bigger steps.');
    } else if (before) {
      Object.assign(controls.touches, { ONE: before.one, TWO: before.two });
      Object.assign(controls.mouseButtons, { LEFT: before.left, RIGHT: before.right });
      camera.position.copy(before.pos); controls.target.copy(before.target);
      host.removeAttribute('tabindex'); host.removeAttribute('aria-label');
      before = null;
    }
    view.classList.toggle('handing', on);
  }
  app.handFrame = dt => { if (s.handOn) models.set(handPad.tick(dt)); };
  function openHand() {
    if (app.busyChucking()) return;
    if (s.empty) return app.toast('Put stock in the chuck first.', 'warn');
    if (s.handOn) return;
    if (!s.free) handPad.choose('marker'); // on an order the Hand tab opens on the blue marker
    const why = handWhy();
    if (why) return app.toast(why, 'warn');
    if (s.measuring) $('#tab-cut').click(); // also puts the camera back
    app.showTab(false); // leaves measuring, closes the sheet, stops any feed
    app.held.clear();
    closeSheet();
    lathe.stopCycle();
    s.handOn = true;
    $('#cut-tab').hidden = true;
    $('#panel-tab').hidden = true;
    $('#measure-tab').hidden = true;
    select($('#tab-cut').parentElement, $('#hand-btn'));
    $('#side-panel').classList.add('handing');
    handControls(true);
    handPad.show();
    reframe(handPad.inside());
  }
  function closeHand() {
    if (!s.handOn) return;
    s.handOn = false;
    handPad.hide();
    models.set(null);
    handControls(false);
    $('#side-panel').classList.remove('handing');
    app.showTab(false); // back to the Cut tab
  }
  Object.assign(app, { openHand, closeHand, handPad });

  $('#hand-btn').onclick = openHand;
}
