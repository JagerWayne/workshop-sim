// The frame loop: moves the machine and the cut, updates the readouts and the control screen, renders the view and the
// top view, and steps the quality down when the frames are too slow.
import { LATHE_TOOLS, BAR_R, K, LEN, CHUCK_R, CHUCK_Z, mm } from '../config.js';
import { controls, camera, keyLight, lamp, renderer, updateSparks } from '../scene.js';
import { snapKeyShadow } from '../render/shadows.js';
import { LEVELS } from '../render/settings.js';
import { setChipValues } from '../ui.js';
import { $, setPressed } from './dom.js';

export function installLoop(app) {
  const { lathe, s, testing } = app;
  const isLathe = () => app.isLathe();

  function update(dt) {
    const { sim, mill } = app;
    if (isLathe()) {
      const speed = (s.fine ? .25 : 1) * dt * K; // long bars jog K times faster in engine cm, so the screen speed holds
      for (const [dz, dx] of app.held.values()) lathe.move(dz * speed * 1.5, dx * speed * .5);
    } else sim.tick(dt);
    app.lever.update(dt, isLathe() && !$('#panel-tab').hidden && !app.chuck.active && !app.toolBox.active && !document.querySelector('dialog[open]'));
    app.chuck.update(dt);
    app.engine().step(dt);
    if (!$('#panel-tab').hidden) {
      app.panel.update();
      const lit = Math.ceil(Math.min(1, lathe.strain) * 8 - .2);
      document.querySelectorAll('#leds i').forEach((led, i) => led.classList.toggle('on', i < lit));
      $('#leds').classList.toggle('over', lathe.strain >= .97);
    }
    if (isLathe()) {
      const [vz, vx] = lathe.view(lathe.toolZ, lathe.toolX);
      // a drill or boring bar is held on the axis, not in the post: the post is hidden and the holder is not shifted
      s.machine.update(vz, vx, lathe.stockPivot.rotation.x, s.measuring || s.handOn || lathe.insideTool, lathe.angle * Math.PI / 180, lathe.insideTool ? 0 : lathe.shape.shift / K);
      s.machine.setTail(lathe.center, lathe.toolKey === 'drill' ? LATHE_TOOLS.drill.width * 10 : 0, vz);
      app.swarf.step(dt);
      lathe.toolParts.visible = !s.measuring && !s.handOn; // by hand, the machine's own tool is put away
      app.handFrame(dt);
      lamp.target.position.set(vz + lathe.group.position.x, 0, vx * .5);
    }
    app.undoTick(); // closes the undo step of a jog, stroke, feed or lever once it has stopped
    app.audio.setSpindle(isLathe() ? lathe.rpm : mill.spindleOn && sim.running ? 1400 : 0);
    if (sim.pc !== s.drawnPc) app.markDone();
    updateSparks(dt);
    $('#legend').hidden = !app.engine().heated;
    app.engine().targetMesh.visible = s.meshOn && !app.engine().heated && !s.measuring && !(isLathe() && (lathe.bar || lathe.parted)) && !app.chuck.active; // the wireframe would muddy the heatmap; a grid part has no round target
    const p = mill.pos;
    const dro = isLathe()
      ? `<span class="axis"><b>Z:</b> <em>${mm(lathe.toolZ)}</em> <u>mm</u><small>${lathe.toolZ.toFixed(3)} cm</small></span><span class="axis"><b>Ø:</b> <em>${mm(lathe.toolX * 2)}</em> <u>mm</u></span>`
      : `X${p.x.toFixed(2)} Y${p.y.toFixed(2)} Z${p.z.toFixed(2)} ${mill.toolId}`;
    if (dro !== s.drawnDro) { $('#dro-panel').innerHTML = s.drawnDro = dro; app.wheelsUpdate?.(); app.syncWear?.(); } // the wheels' readout follows the tool
    $('#feed-stop').hidden = !(isLathe() && (lathe.feed || lathe.cycle || app.lever.engaged)); // also off on a mill order
    if (isLathe()) {
      $('#heat').value = lathe.heat;
      $('#feed-btn').textContent = lathe.feed ? 'Stop feed' : 'Start feed';
      $('#thread-btn').textContent = lathe.cycle ? `Stop (pass ${lathe.cycle.pass}/5)` : 'Start thread cycle';
      // control screen: the same state, in the buttons of the panel
      const setText = (sel, t) => { if ($(sel).textContent !== t) $(sel).textContent = t; };
      setText('#p-tool', `TOOL ${LATHE_TOOLS[lathe.toolKey]?.name ?? ''}`);
      setText('#p-spin', lathe.rpm > 0 ? 'STOP' : 'RUN');
      setPressed($('#p-feed'), !!(lathe.feed || lathe.cycle));
      setPressed($('#p-coolant'), lathe.coolant);
      setText('#p-coolant', lathe.coolant ? 'COOL ON' : 'COOL');
      setChipValues({
        tool: LATHE_TOOLS[lathe.toolKey]?.name ?? '–',
        angle: `${lathe.angle}°`,
        rpm: `${lathe.rpm}`,
        feed: lathe.cycle ? `P${lathe.cycle.pitch}` : `${s.feedRate.toFixed(2)}${lathe.feed ? ' on' : ''}`,
      });
      const stop = `Feed and threading stop at Z ${mm(lathe.stopZ, 1)} mm.`;
      if ($('#stop-out').textContent !== stop) $('#stop-out').textContent = stop;
      if (s.measuring) app.measure.update();
    }
    $('#run').textContent = sim.running ? 'Pause' : 'Run';
  }

  // Orbit, pan and zoom must not put the camera inside the chuck or the bar (view units, bar axis = world X).
  // The target stays over the bar's length; a camera inside the cylinder around the chuck and bar is pushed out.
  function keepOrbitClear() {
    const g = lathe.group.position.x, t = controls.target;
    const x0 = g + CHUCK_Z - 1.2, x1 = g + LEN / K + .5;
    t.x = Math.min(x1, Math.max(x0, t.x));
    const rIn = Math.max(CHUCK_R + .1, BAR_R / K + lathe.off.e / K + .3); // jaws reach CHUCK_R; bar plus offset
    const p = camera.position;
    if (p.x < x0 || p.x > x1) return;
    const r = Math.hypot(p.y, p.z);
    if (r >= rIn) return;
    if (r < 1e-6) p.y = rIn; else { const s2 = rIn / r; p.y *= s2; p.z *= s2; }
    camera.lookAt(t);
  }

  let last = performance.now();
  let fpsFrames = 0, fpsSince = performance.now();
  renderer.setAnimationLoop(now => {
    const rawMs = now - last;
    const dt = Math.min(.05, rawMs / 1000);
    last = now;
    update(dt);
    controls.update();
    app.toolBox.update(); // after the controls, which would otherwise nudge its camera
    app.toolChest.setVisible(isLathe() && !app.toolBox.active); app.toolChest.update(dt); // out of the tray camera's way
    if (isLathe() && !app.toolBox.active) keepOrbitClear();
    snapKeyShadow(keyLight, controls.target);
    app.pipeline.render({ lathe: isLathe(), heated: app.engine().heated });
    if (isLathe()) {
      // follow the tool, or the gauge while measuring
      const z = s.measuring ? Number($('#measure input[type=range]')?.value ?? 0) / 10 : lathe.toolZ; // real cm
      app.topView.render(z / K + lathe.group.position.x, s.measuring ? 0 : lathe.toolX / K, lathe.heated); // crosshair = tool tip
    }
    // quality: step down when the median frame misses 60 fps; a change of pixel ratio is applied at once
    if (!testing && s.gfx.auto && app.governor.frame(rawMs, !document.hidden) && s.liveLevel !== 'low') {
      s.liveLevel = LEVELS[LEVELS.indexOf(s.liveLevel) - 1];
      app.applyGraphics();
    }
    if (devicePixelRatio !== s.dprSeen) app.applyGraphics();
    fpsFrames++;
    const t = performance.now();
    if (t - fpsSince >= 500) {
      const fps = Math.round(fpsFrames * 1000 / (t - fpsSince));
      fpsFrames = 0; fpsSince = t;
      const el = $('#fps');
      el.hidden = !s.gfx.fps;
      el.textContent = `${fps} fps · ${s.liveLevel.toUpperCase()}${s.gfx.auto ? ' auto' : ''}`;
    }
  });
  app.update = update;
}
