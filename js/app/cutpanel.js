// The Cut tab of the lathe: the tool, holder angle, spindle speed, power feed and threading, coolant, the Measure and
// Panel tabs, and the control screen's buttons (they run the Cut tab's own controls, so both always agree).
import { LATHE_TOOLS, FEEDS, PITCHES, BAR_R, K, mm } from '../config.js';
import { aim, frame } from '../scene.js';
import { createMeasure } from '../measure.js';
import { createPanel } from '../panel.js';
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
  for (const [k, t] of Object.entries(LATHE_TOOLS)) {
    const b = button($('#tools'), t.name, () => { if (lathe.selectTool(k)) { select($('#tools'), b); $('#thread-tools').hidden = k !== 'thread'; showAngle(); closeSheet(); toolSpeed(); } });
  }
  select($('#tools'), $('#tools').firstChild);
  [...$('#tools').children].forEach((b, i) => {
    const t = Object.values(LATHE_TOOLS)[i];
    b.title = `${t.desc}: ${mm(t.width)} mm wide, max depth ${mm(t.maxDoc)} mm`;
    b.append(Object.assign(document.createElement('small'), { textContent: `${+mm(t.maxDoc, 1)} mm` }));
  });
  $('#rpm').oninput = e => { lathe.rpm = +e.target.value; $('#rpm-out').value = e.target.value; };

  // power feed, threading, coolant
  chips($('#feeds'), FEEDS.map(f => [f, `${f}`]), f => { s.feedRate = f; }, FEEDS.indexOf(s.feedRate));
  chips($('#pitches'), PITCHES.map(v => [v, `${v}`]), v => { s.pitch = v; }, PITCHES.indexOf(s.pitch));
  $('#set-stop').onclick = () => { lathe.stopCycle(); lathe.stopZ = lathe.toolZ; };
  $('#feed-btn').onclick = () => app.held.clear() || lathe.feed ? lathe.stopCycle() : lathe.startFeed(s.feedRate);
  $('#thread-btn').onclick = () => app.held.clear() || lathe.cycle ? lathe.stopCycle() : lathe.startThread(s.pitch);
  const showCoolant = () => {
    $('#coolant-btn .st').textContent = lathe.coolant ? 'ON' : 'OFF';
    setPressed($('#coolant-btn'), lathe.coolant);
  };
  $('#coolant-btn').onclick = () => { lathe.coolant = !lathe.coolant; showCoolant(); };
  $('#feed-stop').onclick = () => lathe.stopCycle(); // always reachable while feeding or threading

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
    ready: () => lathe.rpm > 0 ? 'Stop the spindle before measuring.' : lathe.toolX < BAR_R + .1 * K ? 'Retract the tool before measuring.' : null,
  });

  function showTab(m) {
    s.measuring = m;
    app.held.clear();
    lathe.stopCycle();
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

  /* ---------- control screen ---------- */
  const panel = createPanel({ canvas: $('#lcd'), keys: $('#panel-tab'), lathe, level: app.level });
  // the control screen's own switches: tool, spindle, coolant, feed and reset run the Cut tab's controls
  const cycleTool = () => { const keys = Object.keys(LATHE_TOOLS); $('#tools').children[(keys.indexOf(lathe.toolKey) + 1) % keys.length].click(); };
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
  $('#tab-panel').onclick = openPanel;
  // a tab the user picks moves focus to the first control of its pane
  $('#tab-cut').onclick = () => { showTab(false); lookAtLathe(false); $('.chip')?.focus({ preventScroll: true }); };
  $('#tab-measure').onclick = () => { showTab(true); lookAtLathe(true); app.measure.focus(); };
  $('#stop-spindle').onclick = () => {
    lathe.stopCycle();
    setRpm(0);
    lathe.move(0, Math.max(0, BAR_R + .6 * K - lathe.toolX));
  };

  Object.assign(app, { setRpm, nudgeRpm, toolSpeed, showTab, openPanel, lookAtLathe, panel, measure, showAngle });
}
