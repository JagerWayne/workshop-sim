// The Cut tab of the lathe: the tool, holder angle, spindle speed, power feed and threading, coolant, the Measure and
// Panel tabs, and the control screen's buttons (they run the Cut tab's own controls, so both always agree).
import { LATHE_TOOLS, FEEDS, PITCHES, BAR_R, K, mm, sizeIds, sizeOf, toolAt, KNURL_DESIGNS, KNURL_PITCHES } from '../config.js';
import { aim, frame, scene, camera, controls, renderer, view } from '../scene.js';
import { createToolBox } from '../toolbox.js';
import { createMeasure } from '../measure.js';
import { createPanel } from '../panel.js';
import { createLever } from '../lever.js';
import { realismOn, wearOf, sharpen } from '../realism.js';
import { closeSheet } from '../ui.js';
import { $, button, chips, select, setPressed } from './dom.js';

export function installCutPanel(app) {
  const { lathe, s } = app;

  /* ---------- tool, holder, speed ---------- */
  const showAngle = () => {
    $('#angle').value = lathe.angle;
    $('#angle-out').textContent = `${lathe.angle}°`;
  };
  const turnHolder = a => { lathe.setAngle(a); showAngle(); };
  $('#angle').oninput = e => turnHolder(Number(e.target.value));
  $('#angle-down').onclick = () => turnHolder(lathe.angle - 5);
  $('#angle-up').onclick = () => turnHolder(lathe.angle + 5);
  const toolKeys = Object.keys(LATHE_TOOLS);
  for (const k of toolKeys) {
    const b = button($('#tools'), LATHE_TOOLS[k].name, () => {
      const centre = lathe.center;
      if (lathe.selectTool(k)) { if (lathe.center !== centre) app.rebuildMachine(); select($('#tools'), b); $('#thread-tools').hidden = k !== 'thread'; showAngle(); showSizes(); toolSpeed(); }
    });
    b.append(document.createElement('small'));
  }
  select($('#tools'), $('#tools').firstChild);
  // what a size really cuts on the bar in the chuck: the machine's tools are drawn, and cut, K times larger on big bars
  const sizeText = (key, id) => { const t = toolAt('lathe', key, id); return t.noseRadius ? `R${+mm(t.noseRadius * K, 1)}` : `${+mm(t.width * K, 1)}`; };
  // the sizes of the fitted tool, under the tool buttons; thread is chosen by pitch (Feed sheet)
  function showSizes() {
    const key = lathe.toolKey, ids = sizeIds('lathe', key);
    [...$('#tools').children].forEach((b, i) => {
      const t = LATHE_TOOLS[toolKeys[i]];
      b.title = `${t.desc}: ${mm(t.width * K)} mm wide, max depth ${mm(t.maxDoc)} mm`;
      // drill and boring: the size you picked (the same number as the size buttons); other tools: the deepest cut
      b.lastChild.textContent = t.kind === 'drill' || t.kind === 'boring' ? `${+mm(t.width * K, 1)} mm` : `${+mm(t.maxDoc, 1)} mm`;
    });
    $('#size-title').hidden = !ids.length;
    $('#size-title').textContent = LATHE_TOOLS[key].noseRadius ? 'Nose radius (mm)' : LATHE_TOOLS[key].kind === 'drill' ? 'Drill diameter (mm)' : LATHE_TOOLS[key].kind === 'boring' ? 'Boring insert (mm)' : K > 1 ? 'Cutting width on this bar (mm)' : 'Cutting width (mm)';
    $('#tool-sizes').textContent = '';
    for (const id of ids) button($('#tool-sizes'), sizeText(key, id), () => app.pickSize(key, id)).dataset.v = id;
    select($('#tool-sizes'), $('#tool-sizes').querySelector(`[data-v="${sizeOf('lathe', key)}"]`));
    $('#knurl-opts').hidden = LATHE_TOOLS[key].kind !== 'knurl';
    app.syncWear?.();
  }
  app.pickSize = (key, id) => { const ok = lathe.selectSize(key, id); showSizes(); return ok; };
  chips($('#knurl-designs'), KNURL_DESIGNS.map(d => [d.id, d.label]), v => lathe.setKnurl(v, lathe.knurlPitch), KNURL_DESIGNS.findIndex(d => d.id === lathe.knurlDesign));
  chips($('#knurl-pitches'), KNURL_PITCHES.map(v => [v, `${v}`]), v => lathe.setKnurl(lathe.knurlDesign, v), KNURL_PITCHES.indexOf(lathe.knurlPitch));
  $('[data-sheet="tool"]').addEventListener('click', showSizes); // the bar (and so K) may have changed since last time
  showSizes();
  $('#rpm').oninput = e => { lathe.rpm = +e.target.value; $('#rpm-out').value = e.target.value; };

  // power feed, threading, coolant
  chips($('#feeds'), FEEDS.map(f => [f, `${f}`]), f => { s.feedRate = f; }, FEEDS.indexOf(s.feedRate));
  chips($('#pitches'), PITCHES.map(v => [v, `${v}`]), v => { s.pitch = v; }, PITCHES.indexOf(s.pitch));
  $('#set-stop').onclick = () => { lathe.stopCycle(); lathe.stopZ = lathe.toolZ; };
  // a power feed or a thread cycle is one undo step from its start until it has stopped (undo.js keeps the step open while
  // lathe.feed or lathe.cycle runs, so a Stop click ends that same step rather than adding one)
  $('#feed-btn').onclick = () => { app.wheelsCancel?.(); app.beginUndo(); return app.held.clear() || lathe.feed ? lathe.stopCycle() : lathe.startFeed(s.feedRate); };
  $('#thread-btn').onclick = () => { app.wheelsCancel?.(); app.beginUndo(); return app.held.clear() || lathe.cycle ? lathe.stopCycle() : lathe.startThread(s.pitch); };
  const showCoolant = () => {
    $('#coolant-btn .st').textContent = lathe.coolant ? 'ON' : 'OFF';
    setPressed($('#coolant-btn'), lathe.coolant);
  };
  $('#coolant-btn').onclick = () => { lathe.coolant = !lathe.coolant; showCoolant(); };
  // the steady rest: fitted where the tool is, on free stock (lathe.setSteady is one undo step)
  const showSteady = () => {
    const b = $('#steady-btn');
    b.textContent = lathe.steady === null ? 'Steady rest: off' : 'Steady rest: on';
    setPressed(b, lathe.steady !== null);
    b.disabled = !app.s.free || lathe.faceplate;
  };
  $('#steady-btn').onclick = () => { app.wheelsCancel?.(); lathe.setSteady(lathe.steady === null); showSteady(); };
  app.syncSteady = showSteady;
  $('#feed-stop').onclick = () => { lathe.stopCycle(); app.lever.release(); }; // always reachable while feeding, threading or with the lever out

  // measuring
  const setRpm = v => { lathe.rpm = v; $('#rpm').value = v; $('#rpm-out').value = v; };
  const nudgeRpm = d => setRpm(Math.min(+$('#rpm').max, Math.max(0, lathe.rpm + d)));
  // each tool picks its own speed and caps the control, so it cannot be run far too fast
  function toolSpeed() {
    const t = LATHE_TOOLS[lathe.toolKey], cap = lathe.rpmCap();
    $('#rpm').max = Math.min(t.maxRpm, cap);
    setRpm(Math.min(t.rpm, cap));
  }
  $('#rpm-down').onclick = () => nudgeRpm(-10);
  $('#rpm-up').onclick = () => nudgeRpm(10);
  const measure = createMeasure({
    panel: $('#measure'), group: lathe.group, surface: z => lathe.surface(z),
    onReady: ok => { $('#stop-spindle').parentElement.hidden = ok; },
    ready: () => lathe.rpm > 0 ? 'Stop the spindle before measuring.' : lathe.toolX < BAR_R + .1 * K ? 'Retract the tool before measuring.' : null,
  });

  function showTab(m) {
    s.measuring = m;
    app.held.clear();
    lathe.stopCycle();
    app.lever.release();
    closeSheet();
    $('#side-panel').classList.toggle('measuring', m); // the reading needs the room the footer would take
    $('#cut-tab').hidden = m;
    $('#measure-tab').hidden = !m;
    $('#panel-tab').hidden = true;
    select($('#tab-cut').parentElement, $(m ? '#tab-measure' : '#tab-cut'));
    measure.show(m && app.isLathe());
  }
  // seen from the tailstock side and closer, the gauge frames show their shape
  const lookAtLathe = m => aim([app.benchAim(.8), 0, 0], m ? [6.5, 4, 9] : [1, 4.5, 10]);

  /* ---------- realism: the edge wear of the fitted tool, and Sharpen (one undo step). Hidden while realism is off. ---------- */
  app.syncWear = () => {
    $('#wear-row').hidden = !realismOn() || !app.isLathe();
    const text = `Edge ${Math.round((1 - wearOf(lathe.wear, lathe.toolKey)) * 100)}% sharp`;
    if ($('#wear-out').textContent !== text) $('#wear-out').textContent = text;
  };
  $('#sharpen-btn').onclick = () => {
    if (wearOf(lathe.wear, lathe.toolKey) === 0) return app.toast('This edge is already sharp.');
    app.undoable(() => sharpen(lathe.wear, lathe.toolKey)); // the wear is part of the saved cut, so Undo brings it back
    app.syncWear();
    app.toast('Tool sharpened.', 'ok');
  };

  /* ---------- tool box: every tool in every size, in 3D ---------- */
  const toolBox = createToolBox({
    scene, camera, controls, renderer, view,
    onPick(kind, key, id) {
      toolBox.close(); // first, so the camera is back before the pick moves it again
      if (kind === 'hand') {
        if (!s.free && key !== 'marker') return app.toast('On an order only the blue marker is used. Free stock takes the other hand tools.', 'warn');
        app.handPad.choose(key, id);
        if (!s.handOn) app.openHand();
        return;
      }
      app.closeHand();
      $('#tools').children[toolKeys.indexOf(key)].click();
      if (id && lathe.toolKey === key) app.pickSize(key, id);
    },
    isCurrent: (kind, key, id) => (kind === 'hand' ? app.handPad.isCurrent(key, id) : lathe.toolKey === key && (!id || sizeOf('lathe', key) === id)),
  });
  app.openToolBox = kind => {
    if (app.busyChucking() || !app.isLathe()) return;
    app.held.clear();
    lathe.stopCycle();
    if (s.measuring) showTab(false);
    closeSheet();
    toolBox.open(kind);
  };
  $('#toolbox-btn').onclick = () => app.openToolBox('lathe');
  $('#box-btn').onclick = () => app.openToolBox('lathe'); // the Cut tab's own Box button, next to Undo
  app.toolBox = toolBox;

  /* ---------- control screen ---------- */
  const panel = createPanel({ canvas: $('#lcd'), keys: $('#panel-tab'), lathe, level: app.level, onAxis: () => app.lever?.release() });
  app.lever = createLever({ el: $('#lever'), lathe, axis: () => panel.axis, toast: msg => app.toast(msg), onEngage: () => app.beginUndo() });
  // the control screen's own switches: tool, spindle, coolant, feed and reset run the Cut tab's controls
  // the next tool that the lathe accepts (a tool may be refused: the one in the way, or a part that cannot take it)
  const cycleTool = () => {
    const keys = Object.keys(LATHE_TOOLS), at = keys.indexOf(lathe.toolKey);
    for (let i = 1; i <= keys.length; i++) {
      const before = lathe.toolKey;
      $('#tools').children[(at + i) % keys.length].click();
      if (lathe.toolKey !== before) break;
    }
  };
  $('#p-tool').onclick = cycleTool;
  $('#p-rpm-down').onclick = () => nudgeRpm(-10);
  $('#p-rpm-up').onclick = () => nudgeRpm(10);
  // STOP stops the spindle and any feed or thread cycle; RUN brings the tool's own speed back (the tool stays where it is)
  $('#p-spin').onclick = () => { if (lathe.rpm > 0) { lathe.stopCycle(); setRpm(0); } else toolSpeed(); };
  $('#p-coolant').onclick = () => $('#coolant-btn').click();
  $('#p-feed').onclick = () => { if (lathe.feed || lathe.cycle) lathe.stopCycle(); else $('#feed-btn').click(); };
  $('#p-reset').onclick = () => $('#reset').click();
  $('#p-submit').onclick = () => $('#submit').click();
  function openPanel() {
    showTab(false);
    lookAtLathe(false);
    $('#cut-tab').hidden = true;
    $('#panel-tab').hidden = false;
    $('#side-panel').classList.add('measuring'); // same room as the measure tab: no footer
    select($('#tab-cut').parentElement, $('#tab-panel'));
    panel.update();
    frame(); // switching tabs and back in one step is invisible to the ResizeObserver
  }
  // the Hand tab leaves the hand tools when another is picked
  $('#tab-panel').onclick = () => { app.closeHand(); openPanel(); };
  // a tab the user picks moves focus to the first control of its pane
  $('#tab-cut').onclick = () => { app.closeHand(); showTab(false); lookAtLathe(false); $('.chip')?.focus({ preventScroll: true }); };
  $('#tab-measure').onclick = () => { app.closeHand(); showTab(true); lookAtLathe(true); app.measure.focus(); };
  $('#stop-spindle').onclick = () => {
    lathe.stopCycle();
    setRpm(0);
    lathe.move(0, Math.max(0, BAR_R + .6 * K - lathe.toolX));
  };

  // after an undo or a restore: the tool, holder, sizes, thread row and speed limit on the screen follow the engine
  app.syncControls = () => {
    select($('#tools'), $('#tools').children[toolKeys.indexOf(lathe.toolKey)]);
    $('#thread-tools').hidden = lathe.toolKey !== 'thread';
    showAngle(); showSizes();
    $('#rpm').max = Math.min(LATHE_TOOLS[lathe.toolKey].maxRpm, lathe.rpmCap());
    setRpm(lathe.rpm);
    showSteady();
  };

  Object.assign(app, { setRpm, nudgeRpm, toolSpeed, showTab, openPanel, lookAtLathe, panel, measure, showAngle });
}
