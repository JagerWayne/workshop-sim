// App wiring: HUD, side panels, input and the frame loop.
import { LATHE_TOOLS, SAFE, FEEDS, PITCHES, BAR_R, K, LEN, DZ, CHUCK_Z, CHUCK_R, mm, machineFor } from './config.js';
import { createDeskLathe } from './deskLathe.js';
import { createChips, BENCH } from './chips.js';
import { renderer, scene, camera, controls, aim, updateSparks, clearSparks, lamp, keyLight, rimLight, view, frame } from './scene.js';
import { snapKeyShadow, setShadowSize } from './render/shadows.js';
import { loadGraphics, saveGraphics, effective, createGovernor, governorSelfCheck, LEVELS } from './render/settings.js';
import { createPlanarReflection } from './render/planarReflection.js';
import { createPipeline } from './render/pipeline.js';
import { createOverheadCamera } from './render/overheadCamera.js';
import { createMachine } from './machine.js';
import { createPanel } from './panel.js';
import { bakeWood } from './wood.js';
import { bakeFinish } from './finish.js';
import { bakePaint } from './modelimport.js';
import { createExportDialog } from './exportdialog.js';
import { createWorkshop, setSceneryLevel } from './workshop.js';
import { createTopView } from './topview.js';
import { loadLevels, presetFor } from './levels.js';
import { DATA } from './data.js';
import { LatheEngine, WOOD } from './lathe.js';
import { CncMillEngine, GCodeSimulator } from './mill.js';
import { evaluate } from './scoring.js';
import { blueprintSVG } from './blueprint.js';
import { createAudio } from './audio.js';
import { createMeasure } from './measure.js';
import { loadProgress, saveProgress } from './storage.js';
import { initUI, openSheet, closeSheet, setChipValues, ask } from './ui.js';
import { createFreeDialog } from './freemode.js';
import { createChucking } from './chucking.js';
import { createHandPad } from './handtools.js';

const $ = s => document.querySelector(s);
const testing = new URLSearchParams(location.search).has('test');
const setPressed = (b, on) => { b.setAttribute('aria-pressed', on); b.classList.toggle('on', on); };
const vibrate = ms => navigator.vibrate?.(ms); // feature-detected: not on iOS or desktop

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

/* ---------- state ---------- */
const progress = testing ? { score: 0, cash: 0, paid: [] } : loadProgress();
const paid = new Set(progress.paid);
let index = 0, assisted = false;
let free = null; // the free-mode part while it is on: not a level, nothing is paid or saved
const level = () => free ?? levels[index];
let empty = !testing && DATA.game.start.empty; // the bare chuck: no stock yet (?test always starts with an order; game.json start)
const isLathe = () => level().machine === 'lathe';

const audio = createAudio();
let toastTimer;
function toast(msg) {
  if ($('#toast').textContent !== msg) $('#toast').textContent = msg; // repeats would flood screen readers
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').classList.remove('show'); $('#toast').textContent = ''; }, DATA.ui.toast.ms);
}
let swarf;
const hooks = { toast, sound: name => { audio[name](); if (name === 'crash') vibrate(60); }, chips: (...a) => swarf.emit(...a), clearChips: () => swarf?.clear(),
  severed: () => { setRpm(0); rebuildMachine(); if (!testing) keepOrDiscard(); } };
const lathe = new LatheEngine(hooks);
const mill = new CncMillEngine(hooks);
const sim = new GCodeSimulator(mill);
// the bench lathe, or the desk lathe for small free stock (see machineFor in config.js); same interface
let machineKind = 'bench';
const makeMachine = () => {
  machineKind = machineFor({ free, len: LEN, r: BAR_R });
  return (machineKind === 'desk' ? createDeskLathe : createMachine)(lathe.group, lathe.center);
};
let machine = makeMachine();
// the tube's light sits in the fixture, over the bed (group units + the group's x offset)
const placeLamp = () => {
  const [x, y, z] = machine.tubeCentre;
  lamp.position.set(lathe.group.position.x + x, y, z);
  lamp.angle = DATA.scene.lamp.angle; lamp.penumbra = DATA.scene.lamp.penumbra; // a tube lights a wide area, not a spot
  // the desk lathe's lamp hangs lower, so its spot is brighter on the tool: scale it down to match the bench lathe's
  lamp.intensity = machineKind === 'desk' ? DATA.scene.lamp.intensity.desk : DATA.scene.lamp.intensity.bench;
  machine.setLamp(lamp.visible);
};
placeLamp();
createOverheadCamera(lathe.carriage); // moves with the tool; on layer 1, so the top view never sees it
swarf = createChips(lathe.group);
const shop = createWorkshop(scene);
// the bench top (chips.js puts it at y -3.16); the mirror is skipped when the bench is off-screen
const reflection = createPlanarReflection(renderer, { scene, camera, y: BENCH.top, center: DATA.scene.reflection.center, size: DATA.scene.reflection.size, strength: DATA.scene.reflection.strength }); // the lathe bed (data/scene.json reflection)
// Low (and ?test) is the direct path; the HDR path and its passes are switched on for Medium/High in the settings step
const graphics = { hdr: !testing, ssao: !testing, reflection: !testing, volumetrics: !testing, bloom: !testing, tonemap: !testing };
const pipeline = createPipeline({ renderer, scene, camera, view, reflection, lamp, settings: graphics });
const topView = createTopView($('#topscreen'), { pipeline, settings: graphics });
const engine = () => isLathe() ? lathe : mill;

const showCash = () => { $('#score').textContent = progress.score; $('#cash').textContent = progress.cash; };

/* ---------- builders ---------- */
const button = (parent, text, onclick, label) => {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = text; b.onclick = onclick;
  if (label) b.setAttribute('aria-label', label);
  parent.append(b);
  return b;
};
const select = (parent, chosen) => [...parent.children].forEach(c => {
  c.classList.toggle('on', c === chosen);
  c.setAttribute('aria-pressed', c === chosen);
});
const chips = (parent, entries, onPick, initial = 0) => {
  entries.forEach(([value, text]) => { const b = button(parent, text, () => { onPick(value); select(parent, b); }); b.dataset.v = value; });
  select(parent, parent.children[initial]);
};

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

// jog: 0 = hold to move continuously, otherwise one exact step per press. Values are cm (1 mm = .1); X is shown and
// stepped as diameter. Default 1 mm. The panel's step switch clicks these same buttons, so both always agree.
const JOG = DATA.game.controls.jogSteps;
let stepSize = DATA.game.defaults.jogStep;
const jogLabel = v => (v ? String(+(v * 10).toFixed(2)) : 'Hold'); // shown in mm: .1 cm is 1
chips($('#steps'), JOG.map(v => [v, jogLabel(v)]), v => { stepSize = v; held.clear(); }, JOG.indexOf(stepSize));
const stepJog = ([dz, dx], size) => { lathe.stopCycle(); lathe.move(dz * size, dx * size / 2); };

// power feed, threading, coolant
let feedRate = DATA.game.defaults.feed, pitch = DATA.game.defaults.pitch;
chips($('#feeds'), FEEDS.map(f => [f, `${f}`]), f => { feedRate = f; }, FEEDS.indexOf(feedRate));
chips($('#pitches'), PITCHES.map(v => [v, `${v}`]), v => { pitch = v; }, PITCHES.indexOf(pitch));
$('#set-stop').onclick = () => { lathe.stopCycle(); lathe.stopZ = lathe.toolZ; };
$('#feed-btn').onclick = () => held.clear() || lathe.feed ? lathe.stopCycle() : lathe.startFeed(feedRate);
$('#thread-btn').onclick = () => held.clear() || lathe.cycle ? lathe.stopCycle() : lathe.startThread(pitch);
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
let measuring = false;
function showTab(m) {
  measuring = m;
  held.clear();
  lathe.stopCycle();
  closeSheet();
  $('#side-panel').classList.toggle('measuring', m); // the reading needs the room the footer would take
  $('#cut-tab').hidden = m;
  $('#measure-tab').hidden = !m;
  $('#panel-tab').hidden = true;
  select($('#tab-cut').parentElement, $(m ? '#tab-measure' : '#tab-cut'));
  measure.show(m && isLathe());
}
// seen from the tailstock side and closer, the gauge frames show their shape
const lookAtLathe = m => aim([benchAim(.8), 0, 0], m ? [6.5, 4, 9] : [1, 4.5, 10]);
const panel = createPanel({ canvas: $('#lcd'), keys: $('#panel-tab'), lathe, level });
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
$('#tab-cut').onclick = () => { showTab(false); lookAtLathe(false); };
$('#tab-measure').onclick = () => { showTab(true); lookAtLathe(true); };
$('#stop-spindle').onclick = () => {
  lathe.stopCycle();
  setRpm(0);
  lathe.move(0, Math.max(0, BAR_R + .6 * K - lathe.toolX));
};

// G-code builder: no typing, only chips and steppers
const draft = { cmd: 'G00', x: 0, y: 0, z: SAFE, r: 1 };
chips($('#cmds'), ['G00', 'G01', 'G02', 'G03', 'M03', 'M05', 'T1', 'T2', 'T3'].map(c => [c, c]), c => { draft.cmd = c; });
for (const [axis, lo, hi, inc] of [['x', -3, 3, .25], ['y', -3, 3, .25], ['z', .2, SAFE, .1], ['r', .25, 4, .25]]) {
  const row = document.createElement('div');
  row.className = 'row step';
  $('#steppers').append(row);
  let out;
  const bump = d => { draft[axis] = +Math.max(lo, Math.min(hi, draft[axis] + d)).toFixed(2); out.textContent = `${axis.toUpperCase()} ${draft[axis]}`; };
  button(row, '−', () => bump(-inc), `decrease ${axis}`);
  out = row.appendChild(document.createElement('output'));
  button(row, '+', () => bump(inc), `increase ${axis}`);
  bump(0);
}

/* ---------- program list ---------- */
const blockText = b => b.x === undefined ? b.cmd : `${b.cmd} X${b.x} Y${b.y} Z${b.z}${b.r ? ' R' + b.r : ''}`;
let drawnPc = -1;
const markDone = () => {
  [...$('#program').children].forEach((li, i) => li.classList.toggle('done', i < sim.pc));
  drawnPc = sim.pc;
};
function renderProgram() {
  const at = [...$('#program').children].indexOf(document.activeElement.parentElement);
  $('#program').replaceChildren(...sim.program.map((b, i) => {
    const li = document.createElement('li');
    button(li, blockText(b), () => { sim.program.splice(i, 1); restart(); }, `delete block ${blockText(b)}`);
    return li;
  }));
  if (at >= 0) ($('#program').children[Math.min(at, sim.program.length - 1)]?.firstChild ?? $('#add')).focus();
  markDone();
}
// Editing the program restarts it from fresh stock.
function restart() {
  sim.rewind();
  mill.reset();
  sim.drawPath();
  renderProgram();
}
$('#add').onclick = () => {
  const { cmd, x, y, z, r } = draft;
  sim.program.push(!cmd.startsWith('G') ? { cmd } : cmd > 'G01' ? { cmd, x, y, z, r } : { cmd, x, y, z });
  sim.drawPath();
  renderProgram();
};
$('#preset').onclick = () => {
  sim.program = presetFor(level());
  assisted = true;
  restart();
  toast('Preset loaded for practice: this order pays nothing until you Clear and write your own.');
};
$('#clear').onclick = () => { sim.program = []; assisted = false; restart(); };
$('#step').onclick = () => sim.pc < sim.program.length ? sim.stepOnce() : toast('End of program');
$('#run').onclick = () => {
  if (!sim.program.length) return toast('Program is empty');
  if (!sim.running && sim.pc >= sim.program.length) restart();
  sim.running = !sim.running;
};

/* ---------- orders ---------- */
// The bare chuck: the stock is hidden, the cut controls are inert, and the two choices show
function setEmpty(on) {
  empty = on;
  lathe.setEmpty(on);
  for (const el of [$('#cut-tab'), $('#panel-tab'), $('#measure-tab'), $('#actions')]) el.inert = on;
  $('#start').hidden = !on;
  if (on) { setRpm(0); $('#order').textContent = 'No stock in the chuck'; }
}
function loadOrder() {
  if (handOn) closeHand();
  const l = level();
  // name and tolerance always show; the badge and order count are hidden on phones (see style.css)
  $('#order').innerHTML = `<span class="badge">${l.machine}</span> <b></b> <span class="tol">±${mm(l.tolerance)} mm</span><span class="more"> · ${index + 1}/${levels.length} · $${l.payout}</span>${paid.has(l.id) ? ' <span class="paid">· paid</span>' : ''}`;
  $('#order b').textContent = l.name;
  if (free) $('#order .more').textContent = ' · free mode · nothing paid or saved';
  lathe.group.visible = isLathe();
  mill.group.visible = !isLathe();
  $('#lathe-panel').hidden = !isLathe();
  $('#mill-panel').hidden = isLathe();
  $('#topbox').hidden = !isLathe();
  $('#save-part').hidden = !isLathe();
  $('#heat').hidden = !isLathe();
  $('#legend').hidden = true;
  closeSheet();
  held.clear();
  showTab(false);
  if (isLathe()) toolSpeed();
  sim.program = [];
  assisted = false;
  restart();
  engine().load(l);
  clearSparks();
  aim(isLathe() ? [benchAim(.6), 0, 0] : [0, .5, 0], isLathe() ? [1, 4.5, 10] : [3, 7.5, 8]); // long bars: aim at the middle
  if (isLathe() && !testing && !empty) openPanel(); // the control screen is the normal way in
  panel.reset();
}
// Only lathe parts can be checked for cuts cheaply; for anything else we always ask.
// .0001 cm: a 0.01 mm diameter step is a radius of .0005 cm, so it still counts as a cut
const hasCut = () => !isLathe() || lathe.crashes > 0 || lathe.radii.some(r => r < BAR_R - .0001)
  || lathe.knurl.includes(1) || lathe.threadDepth.some(d => d > 0) || lathe.shaped || lathe.touched; // neither changes the radius
/* ---------- free mode ---------- */
// Free stock: any length and diameter from the dialog, or an SVG part. Nothing is paid, saved or checked.
// Leaving restores the 8 cm x 30 mm bar; the levels, paid list and save are never touched.
function rebuildMachine() {
  machine.dispose();
  machine = makeMachine(); // its bed and tailstock are sized for the stock length
  placeLamp();
  applyBench();
}
// The desk lathe stands on its own bench: the swarf, the bench mirror and the camera follow it; the bench lathe gets its values back.
const deskBench = () => { const D = DATA.scene.deskBench, L = LEN / K; return { x0: D.x0, x1: L + D.lengthPad, z0: D.z0, z1: D.z1, top: D.top, floor: D.floor, tray: null }; };
function applyBench() {
  if (machineKind === 'desk') {
    const e = deskBench();
    swarf.setBench(e);
    reflection.place(e.top, [(e.x0 + e.x1) / 2, 0], [e.x1 - e.x0, e.z1 - e.z0]);
  } else {
    swarf.setBench(BENCH);
    reflection.place(BENCH.top, DATA.scene.reflection.center, DATA.scene.reflection.size);
  }
}
// the bed centre of the bench lathe (its old offsets) or of the desk lathe
const benchAim = off => (machineKind === 'desk' ? (LEN / K + .85) / 2 : off + (LEN / K - 8) / 2);
// the chucking scene: the stock is fitted to the chuck before it can be cut (free mode only)
const chuck = createChucking({ lathe, camera, controls, view, toast, rebuild: () => rebuildMachine(), done: chuckDone });
const busyChucking = () => chuck.active && (toast('Finish chucking the stock first: Done or Skip.'), true);
function startChucking() {
  held.clear();
  closeSheet();
  chuck.start();
}
// Done or Skip: the offset and jaws stay with the stock; the tailstock centre comes back; the spindle runs at the tool's speed
function chuckDone({ clamp, axis, offset }) {
  lathe.clamp = clamp;
  lathe.chuckAxis = axis;
  lathe.reset();
  rebuildMachine();
  toolSpeed();
  openPanel(); // back to the control screen and its view of the lathe
  toast(`Chucked on the ${lathe.jawN}-jaw chuck: ${offset > 0 ? `offset ${offset.toFixed(2)} mm` : 'centred'}.`);
}
async function startFree({ len, r, part, model, name, wood = false }) {
  if (busyChucking()) return;
  if (hasCut() && !await ask('Start free mode? The part you have cut here will be thrown away.', 'Free mode')) return;
  let profile = [{ z0: 0, z1: len, r0: r, r1: r }];
  if (part) {
    // a shorter part is turned from a full-diameter bar at the chuck end
    const pad = len - part.length;
    profile = [...(pad > 1e-6 ? [{ z0: 0, z1: pad, r0: r, r1: r }] : []), ...part.profile.map(s => ({ ...s, z0: s.z0 + pad, z1: s.z1 + pad }))];
    profile.at(-1).z1 = len;
  }
  free = { id: 'free', name, machine: 'lathe', tolerance: DATA.game.freeTolerance, payout: 0, profile, features: [] };
  lathe.setStock(len, r, { free: true, wood, model });
  rebuildMachine();
  setEmpty(false);
  loadOrder();
  toast(`${wood ? 'Wood' : 'Steel'} stock: ${Math.round(len * 100) / 10} mm long, ${model?.section ? model.section.map(v => Math.round(v * 200) / 10).join(' × ') : `Ø${Math.round(r * 200) / 10}`} mm. Nothing is paid or saved.`);
  startChucking();
}
async function exitFree() {
  if (busyChucking()) return;
  if (hasCut() && !await ask('Leave free mode? The part you have cut here will be thrown away.', 'Leave free mode')) return;
  free = null;
  lathe.setStock(DATA.stock.default.len, DATA.stock.default.radius);
  rebuildMachine();
  loadOrder();
}
const freeDialog = createFreeDialog({ onStart: startFree, toast });
// Hand tools & sanding: free, centred, round stock only. The pad reports strokes; the engine does the cutting.
let handOn = false;
const handPad = createHandPad($('#hand-tab'), {
  getState: () => ({ radii: lathe.radii, bore: lathe.bore, dz: DZ, len: LEN, rmax: BAR_R, spinning: lathe.rpm > 50, wood: lathe.wood }),
  onStroke: s => handStroke(s),
  onView: on => { lathe.cutaway = on; lathe.dirty = true; },
  onExit: () => closeHand(),
  onSpin: () => $('#p-spin').click(),
});
// why hand tools cannot be used on the stock, or null
function handWhy() {
  if (!free) return 'Hand tools are for free-mode stock. Pick Free stock first.';
  if (lathe.bar || lathe.model || lathe.section || lathe.long || lathe.offsetCm) return 'Hand tools need round, centred stock up to 10 cm long. Not off-centre, rectangular, imported or longer stock.';
  return null;
}
function handStroke(s) {
  if (handWhy()) return {};
  const before = lathe.center, res = lathe.handStroke(s);
  if (lathe.center !== before) rebuildMachine(); // the tailstock centre backs off for inside work
  if (res.catch) hooks.sound('crash');
  return res;
}
function openHand() {
  if (busyChucking()) return;
  if (empty) return toast('Put stock in the chuck first.');
  const why = handWhy();
  if (why) return toast(why);
  held.clear();
  closeSheet();
  lathe.stopCycle();
  handOn = true;
  $('#cut-tab').hidden = true;
  $('#panel-tab').hidden = true;
  $('#measure-tab').hidden = true;
  $('#side-panel').classList.add('handing');
  handPad.show();
}
function closeHand() {
  if (!handOn) return;
  handOn = false;
  handPad.hide();
  $('#side-panel').classList.remove('handing');
  showTab(false); // back to the Cut tab
}
$('#hand-btn').onclick = openHand;
$('#hand-btn-p').onclick = openHand;
$('#start-free').onclick = () => freeDialog.open();
$('#start-order').onclick = () => { setEmpty(false); loadOrder(); };
$('#free-btn').onclick = () => (busyChucking() || freeDialog.open());
// from the menu, on free stock that has not been cut: chuck it again (a new random runout)
$('#chuck-btn').onclick = () => {
  if (busyChucking()) return;
  if (!free) return toast('Chucking is for free-mode stock. Pick Free stock first.');
  if (lathe.touched) return toast('Chuck the stock before cutting it.');
  startChucking();
};

$('#next-btn').onclick = async () => {
  if (busyChucking()) return;
  if (free) return exitFree();
  if (hasCut() && !await ask('Start the next order? The part you have cut here will be thrown away.', 'Next order')) return;
  index = (index + 1) % levels.length;
  setEmpty(false);
  loadOrder();
};
// The cut-off piece is saved or thrown away; the stock in the chuck stays as it is either way.
async function keepOrDiscard() {
  if (!lathe.offcut) return; // faced off the very end: nothing fell
  const save = await ask('A piece was cut off. Save it or discard it?', 'Save', 'Discard');
  if (save) {
    savingOffcut = true; offcutExported = false;
    exportDialog.open();
    $('#export').addEventListener('close', () => {
      savingOffcut = false;
      if (!offcutExported) keepOrDiscard(); // cancelled: ask again rather than lose the piece
    }, { once: true });
  } else if (save === false) { lathe.offcut.dispose(); lathe.offcut = null; toolSpeed(); } // RUN again
}
$('#reset').onclick = async () => {
  if (busyChucking()) return;
  if (hasCut() && !await ask('Reset Stock? This clears the cut and any crash count on this part.', 'Reset Stock')) return;
  if (!isLathe()) return restart();
  const held = lathe.center;
  lathe.reset();
  if (lathe.center !== held) rebuildMachine(); // a parted bar is whole again: the centre comes back
};

$('#submit').onclick = () => {
  if (free) return toast('Free mode is not checked or paid. Leave it from the menu to submit an order.');
  const l = level(), e = engine();
  const [actual, target] = isLathe() ? [lathe.radii, lathe.targetRadii] : [mill.heights, mill.targetHeights];
  const missing = isLathe() ? (l.features ?? []).filter(f => !lathe.has(f)) : [];
  if (isLathe()) lathe.stopCycle();
  const res = evaluate(l, actual, target, { crashes: e.crashes, assisted: !isLathe() && assisted, missing });
  e.showHeat(true);
  const unit = isLathe() ? ' mm' : '', err = `avg error ${isLathe() ? mm(res.avgErr, 3) : res.avgErr.toFixed(3)}${unit}`;
  if (missing.length) return toast(`FAIL · missing ${missing.map(f => `${f.type} ${+mm(f.z0, 1)}–${+mm(f.z1, 1)} mm`).join(', ')}`);
  if (!res.pass) return toast(`FAIL · ${err} is over ${isLathe() ? mm(l.tolerance) : l.tolerance}${unit}`);
  if (res.assisted) return toast(`PASS with preset · no pay (${err})`);
  if (paid.has(l.id)) return toast(`PASS · already paid for this order (${err})`);
  paid.add(l.id);
  $('#order').insertAdjacentHTML('beforeend', ' <span class="paid">· paid</span>');
  progress.score += res.accuracy;
  progress.cash += res.payout;
  if (!testing) saveProgress({ ...progress, paid: [...paid] });
  showCash();
  toast(`PASS · ${res.accuracy}% · +$${res.payout}${res.crashes ? ` after ${res.crashes} crash(es)` : ''} (${err})`);
};

$('#blueprint-btn').onclick = () => {
  const l = level();
  $('#bp-title').textContent = `${l.name} (tolerance ±${mm(l.tolerance)} mm)`;
  $('#bp').innerHTML = blueprintSVG(l);
  $('#modal').showModal();
};
let meshOn = !testing && DATA.game.start.mesh; // the wireframe is shown on request (game.json start.mesh)
setPressed($('#mesh-btn'), meshOn);
$('#mesh-btn').onclick = e => {
  meshOn = !meshOn;
  setPressed(e.currentTarget, meshOn);
};
let muted = false;
$('#mute-btn').onclick = e => {
  muted = !muted;
  audio.setMuted(muted);
  setPressed(e.currentTarget, !muted);
};
// the machined part for export; wood gets its grain baked into a texture (STL has none, so it skips the bake)
let savingOffcut = false, offcutExported = false; // Save after parting exports the cut-off piece, the menu the held one
function makePart(format) {
  offcutExported = savingOffcut;
  const piece = savingOffcut && lathe.offcut;
  const geometry = piece ? piece.clone() : lathe.partGeometry(), name = `${level().id}${lathe.wood ? '-wood' : ''}${piece ? '-cutoff' : ''}`;
  if (lathe.paint && format !== 'stl') {
    const baked = bakePaint(geometry, lathe.paint);
    geometry.dispose();
    return { geometry: baked.geometry, textureCanvas: bakeFinish(baked.canvas, lathe.finish), name };
  }
  if (!lathe.wood || format === 'stl') return { geometry, name };
  const baked = bakeWood(geometry, { axis: 'y', radius: BAR_R, tone: WOOD.tone, seed: WOOD.seed });
  geometry.dispose();
  return { geometry: baked.geometry, textureCanvas: bakeFinish(baked.canvas, lathe.finish), name };
}
const exportDialog = createExportDialog({ toast, makePart });
$('#save-part').onclick = () => { if (empty) return toast('Put stock in the chuck first.'); savingOffcut = false; exportDialog.open(); };
$('#zoom-btn').onclick = () => topView.zoom();
$('#top-btn').onclick = e => {
  const box = $('#topscreen');
  box.hidden = !box.hidden;
  setPressed(e.currentTarget, !box.hidden);
};
$('#lamp-btn').onclick = e => {
  lamp.visible = !lamp.visible;
  machine.setLamp(lamp.visible);
  setPressed(e.currentTarget, lamp.visible);
};

/* ---------- graphics ---------- */
// The saved choice is the player's; liveLevel is what runs now (auto can step it down). ?test is always Low.
let gfx = testing ? { level: 'low', auto: false, fps: false, overrides: {} } : loadGraphics();
let liveLevel = gfx.level;
const governor = createGovernor(); // reads frame times for the auto step-down
let dprSeen = devicePixelRatio;
function applyGraphics() {
  const cfg = effective(liveLevel, gfx.overrides);
  Object.assign(graphics, cfg); // the pipeline and the top view read this object
  graphics.volumetrics = false; // the work lamp is a tube now: no spot-cone shafts
  renderer.setPixelRatio(Math.min(devicePixelRatio, cfg.dpr));
  dprSeen = devicePixelRatio;
  frame();
  setShadowSize(keyLight, cfg.shadow);
  rimLight.visible = cfg.rim;
  setSceneryLevel(shop, cfg.scenery);
  governor.reset();
  paintGraphics();
}
function paintGraphics() {
  const on = (b, v) => { b.setAttribute('aria-pressed', v); b.classList.toggle('on', v); };
  document.querySelectorAll('[data-level]').forEach(b => on(b, b.dataset.level === gfx.level));
  document.querySelectorAll('[data-effect]').forEach(b => on(b, !!effective(liveLevel, gfx.overrides)[b.dataset.effect]));
  on($('#gfx-auto'), gfx.auto);
  on($('#gfx-fps'), gfx.fps);
}
function saveAndApply() {
  if (!testing) saveGraphics(gfx);
  applyGraphics();
}
document.querySelectorAll('[data-level]').forEach(b => b.onclick = () => {
  gfx = { ...gfx, level: b.dataset.level, auto: false, overrides: {} }; // a level picked by hand turns auto off
  liveLevel = gfx.level;
  saveAndApply();
});
$('#gfx-auto').onclick = () => {
  gfx = { ...gfx, auto: !gfx.auto };
  liveLevel = gfx.auto ? gfx.level : liveLevel;
  saveAndApply();
};
$('#gfx-fps').onclick = () => { gfx = { ...gfx, fps: !gfx.fps }; saveAndApply(); };
document.querySelectorAll('[data-effect]').forEach(b => b.onclick = () => {
  const e = b.dataset.effect;
  gfx = { ...gfx, overrides: { ...gfx.overrides, [e]: !effective(liveLevel, gfx.overrides)[e] } };
  saveAndApply();
});
applyGraphics();
addEventListener('pointerdown', () => audio.unlock());
addEventListener('keydown', () => audio.unlock());

/* ---------- jog input ---------- */
const held = new Map();
let fine = false;
for (const b of document.querySelectorAll('[data-jog]')) {
  const d = b.dataset.jog.split(',').map(Number);
  b.onpointerdown = e => {
    if (e.button) return;
    if (stepSize) return stepJog(d, stepSize);
    lathe.stopCycle();
    b.setPointerCapture(e.pointerId);
    held.set(b, d);
  };
  b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => held.delete(b);
  b.onclick = e => { if (!e.detail) stepJog(d, stepSize || DATA.game.defaults.jogStep); }; // Enter/Space on a focused button
  b.oncontextmenu = e => e.preventDefault(); // a long press on a phone must not open the menu
}
const KEYS = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] };
// keys belong to sliders, selects, text and open dialogs while those have focus or are open
// the control screen takes the arrows itself (panel.js), so the tool does not also jog
const keysBelongElsewhere = e => e.target.closest?.('input, select, textarea, [contenteditable], dialog') || document.querySelector('dialog[open]') || !$('#panel-tab').hidden || chuck.active || handOn || empty;
addEventListener('keydown', e => {
  fine = e.shiftKey;
  if (!KEYS[e.code] || keysBelongElsewhere(e) || !isLathe() || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  if (measuring) return;
  if (!stepSize) { lathe.stopCycle(); held.set(e.code, KEYS[e.code]); }
  else if (!e.repeat) stepJog(KEYS[e.code], stepSize);
});
addEventListener('keyup', e => { fine = e.shiftKey; held.delete(e.code); });
addEventListener('blur', () => { held.clear(); fine = false; });

/* ---------- frame loop ---------- */
function update(dt) {
  if (isLathe()) {
    const speed = (fine ? .25 : 1) * dt * K; // long bars jog K times faster in engine cm, so the screen speed holds
    for (const [dz, dx] of held.values()) lathe.move(dz * speed * 1.5, dx * speed * .5);
  } else sim.tick(dt);
  chuck.update(dt);
  engine().step(dt);
  if (!$('#panel-tab').hidden) {
    panel.update();
    const lit = Math.ceil(Math.min(1, lathe.strain) * 8 - .2);
    document.querySelectorAll('#leds i').forEach((led, i) => led.classList.toggle('on', i < lit));
    $('#leds').classList.toggle('over', lathe.strain >= .97);
  }
  if (isLathe()) {
    const [vz, vx] = lathe.view(lathe.toolZ, lathe.toolX);
    machine.update(vz, vx, lathe.stockPivot.rotation.x, measuring, lathe.angle * Math.PI / 180, lathe.shape.shift / K);
    swarf.step(dt);
    lathe.toolParts.visible = !measuring;
    lamp.target.position.set(vz + lathe.group.position.x, 0, vx * .5);
  }
  audio.setSpindle(isLathe() ? lathe.rpm : mill.spindleOn && sim.running ? 1400 : 0);
  if (sim.pc !== drawnPc) markDone();
  updateSparks(dt);
  $('#legend').hidden = !engine().heated;
  engine().targetMesh.visible = meshOn && !engine().heated && !measuring && !(isLathe() && (lathe.bar || lathe.parted)) && !chuck.active; // the wireframe would muddy the heatmap; a grid part has no round target
  const p = mill.pos;
  const dro = isLathe()
    ? `Z ${mm(lathe.toolZ)}<small>${lathe.toolZ.toFixed(3)} cm</small>  Ø ${mm(lathe.toolX * 2)}<small>mm</small>`
    : `X${p.x.toFixed(2)} Y${p.y.toFixed(2)} Z${p.z.toFixed(2)} ${mill.toolId}`;
  if (dro !== drawnDro) $('#dro-panel').innerHTML = drawnDro = dro;
  if (isLathe()) {
    $('#heat').value = lathe.heat;
    $('#feed-btn').textContent = lathe.feed ? 'Stop feed' : 'Start feed';
    $('#thread-btn').textContent = lathe.cycle ? `Stop (pass ${lathe.cycle.pass}/5)` : 'Start thread cycle';
    $('#feed-stop').hidden = !(lathe.feed || lathe.cycle);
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
      feed: lathe.cycle ? `P${lathe.cycle.pitch}` : `${feedRate.toFixed(2)}${lathe.feed ? ' on' : ''}`,
    });
    const stop = `Feed and threading stop at Z ${mm(lathe.stopZ, 1)} mm.`;
    if ($('#stop-out').textContent !== stop) $('#stop-out').textContent = stop;
    if (measuring) measure.update();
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
  if (r < 1e-6) p.y = rIn; else { const s = rIn / r; p.y *= s; p.z *= s; }
  camera.lookAt(t);
}
let drawnDro = '';
let last = performance.now();
let fpsFrames = 0, fpsSince = performance.now();
renderer.setAnimationLoop(now => {
  const rawMs = now - last;
  const dt = Math.min(.05, rawMs / 1000);
  last = now;
  update(dt);
  controls.update();
  if (isLathe()) keepOrbitClear();
  snapKeyShadow(keyLight, controls.target);
  pipeline.render({ lathe: isLathe(), heated: engine().heated });
  if (isLathe()) {
    // follow the tool, or the gauge while measuring
    const z = measuring ? Number($('#measure input[type=range]')?.value ?? 0) / 10 : lathe.toolZ; // real cm
    topView.render(z / K + lathe.group.position.x, measuring ? 0 : lathe.toolX / K, lathe.heated); // crosshair = tool tip
  }
  // quality: step down when the median frame misses 60 fps; a change of pixel ratio is applied at once
  if (!testing && gfx.auto && governor.frame(rawMs, !document.hidden) && liveLevel !== 'low') {
    liveLevel = LEVELS[LEVELS.indexOf(liveLevel) - 1];
    applyGraphics();
  }
  if (devicePixelRatio !== dprSeen) applyGraphics();
  fpsFrames++;
  const t = performance.now();
  if (t - fpsSince >= 500) {
    const fps = Math.round(fpsFrames * 1000 / (t - fpsSince));
    fpsFrames = 0; fpsSince = t;
    const el = $('#fps');
    el.hidden = !gfx.fps;
    el.textContent = `${fps} fps · ${liveLevel.toUpperCase()}${gfx.auto ? ' auto' : ''}`;
  }
});

showCash();
loadOrder();
if (empty) setEmpty(true); // the bare chuck is the start, not an order
$('#loading').hidden = true;
document.body.dataset.ready = '1'; // index.html's fallback checks this before showing a start-up error
if (testing) {
  governorSelfCheck(); // throws, and so fails the self-test start, if the quality rules break
  const { selfTest } = await import('./selftest.js');
  selfTest({ levels, lathe, mill, sim, load: i => { index = i; loadOrder(); } });
}

