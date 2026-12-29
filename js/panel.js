// Machine-style control screen: a six-line dot-matrix LCD driven by arrows, OK and Back, or by the axis switch
// (Z, Ø or MENU). The wheel and left/right drive whichever axis is picked. It works the ordinary controls
// (by clicking them), so rules and state stay in one place. Step size lives in the Cut tab's #steps row.
import { glyph } from './font5x7.js';
import { guideSteps } from './guide.js';
import { LATHE_TOOLS, PITCHES, FEEDS } from './config.js';
import { DATA } from './data.js';
import { vibrate } from './app/dom.js';

const COLS = 24, BODY = 4, W = COLS * 6 + 1, H = 56; // 6 rows (title, 4 of body, hint), in LCD dots
// the LCD's colours and dot size are data/ui.json lcd (dotPx = CSS pixels per dot, rounded down to whole device pixels)
const { ink: INK, off: OFF, bg: BG, dotPx: SIZE } = DATA.ui.lcd;
const $ = s => document.querySelector(s);
const press = sel => $(sel).click();
const choose = (list, i) => $(list).children[i].click();
const setPressed = (b, on) => { if (b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', on); b.classList.toggle('on', on); };
// each line of the input starts its own screen line
const wrap = text => text.split('\n').flatMap(part => part.split(' ').reduce((lines, word) => {
  const last = lines[lines.length - 1];
  if (last !== undefined && (last + ' ' + word).length <= COLS) lines[lines.length - 1] = last + ' ' + word;
  else lines.push(word);
  return lines;
}, []));
const setRange = (sel, v) => { $(sel).value = v; $(sel).dispatchEvent(new Event('input')); };
const AXIS_KEYS = ['up', 'down', 'left', 'right'];

export function createPanel({ canvas, keys, lathe, level, onAxis = () => {} }) {
  const ctx = canvas.getContext('2d');
  const top = canvas.parentElement; // #panel-top: the LCD shares its row with the wheel and the lever
  let DOT = 0, unlit = null, ratioSeen = 0;
  // a whole number of screen pixels per dot, or the dots come out uneven and soft. The largest that fits the row
  // (and is not above lcd.dotPx), so a narrow phone keeps the LCD crisp rather than scrolling sideways
  function fit() {
    const ratio = window.devicePixelRatio || 1, room = top.clientWidth;
    ratioSeen = ratio;
    if (!room) return; // hidden: the resize observer fits it when it shows
    const others = [...top.children].filter(c => c !== canvas);
    const gap = parseFloat(getComputedStyle(top).columnGap) || 0;
    const left = room - others.reduce((sum, c) => sum + c.offsetWidth, 0) - gap * others.length - 6; // 6: the LCD's border
    const next = Math.max(1, Math.min(Math.floor(SIZE * ratio), Math.floor(left * ratio / W))); // 1: only a 1x screen fits a tiny row
    canvas.style.width = `${W * next / ratio}px`; canvas.style.height = `${H * next / ratio}px`;
    if (next === DOT) return;
    DOT = next; drawn = '';
    canvas.width = W * DOT; canvas.height = H * DOT;
    // the unlit dots never change: draw them once and copy the picture each frame
    unlit = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
    const ux = unlit.getContext('2d');
    ux.fillStyle = BG; ux.fillRect(0, 0, canvas.width, canvas.height);
    ux.fillStyle = OFF;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) ux.fillRect(x * DOT, y * DOT, DOT - 1, DOT - 1);
  }

  let screen = 'menu', cursor = 0, page = 0, scroll = 0, drawn = '';
  let axis = 'menu'; // what the wheel and left/right drive: 'z', 'x' (diameter) or 'menu'
  const jog = (row, by) => {
    if (row === 2) { // STEP row of the jog screen: move along the Cut tab's step row
      const i = [...$('#steps').children].findIndex(b => b.classList.contains('on'));
      choose('#steps', Math.max(0, Math.min($('#steps').children.length - 1, i + by)));
    } else press(`[data-jog="${row === 0 ? `${by},0` : `0,${by}`}"]`); // Z row, or diameter (X) row
  };
  const driveAxis = by => jog(axis === 'z' ? 0 : 1, by); // up and right raise the value
  const stepLabel = () => { const t = $('#steps .on')?.textContent ?? '1'; return t === 'Hold' ? 'HOLD' : `${t} MM`; };
  // mirrors the Cut tab's step row and the switch on this screen (aria-pressed follows the state)
  function syncSwitches() {
    const cur = $('#steps .on')?.dataset.v;
    document.querySelectorAll('[data-step]').forEach(b => setPressed(b, +b.dataset.step === +cur));
    document.querySelectorAll('[data-axis]').forEach(b => setPressed(b, b.dataset.axis === axis));
    $('#wheel').setAttribute('aria-valuetext', axis === 'menu' ? 'menu: turn to scroll' : `${axis === 'z' ? 'Z' : 'diameter'}: turn to change`);
  }

  const tools = Object.keys(LATHE_TOOLS);
  let feed = 1, pitch = 3; // indexes into FEEDS and PITCHES, shown in the settings list
  const MENU = [['HOW TO (GUIDE)', 'guide'], ['JOG THE TOOL', 'jog'], ['SETTINGS', 'set'], ['FEED + THREAD', 'feed'],
    [() => ($('#cut-undo').disabled ? 'UNDO (NONE)' : 'UNDO'), () => press('#cut-undo')], // the Cut tab's button: disabled when nothing to undo
    ['SUBMIT PART', () => press('#submit')], ['RESET STOCK', () => press('#reset')], ['FREE STOCK', () => press('#free-btn')]];
  const cycle = (v, n, by) => (v + by + n) % n;
  let sides = 0; // INDEX presets: 0 = any angle, 6 or 4 flats
  const SETTINGS = [
    ['TOOL', () => LATHE_TOOLS[lathe.toolKey].name, by => choose('#tools', cycle(tools.indexOf(lathe.toolKey), tools.length, by))],
    ['ANGLE', () => `${lathe.angle}°`, by => press(by > 0 ? '#angle-up' : '#angle-down')],
    ['RPM', () => lathe.rpm, by => press(by > 0 ? '#rpm-up' : '#rpm-down')],
    ['COOLANT', () => (lathe.coolant ? 'ON' : 'OFF'), () => press('#coolant-btn')],
    ['OFFSET', () => `${(lathe.offsetCm * 10).toFixed(1)}mm`, by => lathe.setOffset(lathe.offsetCm + by * .05)],
    ['INDEX', () => `${Math.round(lathe.indexRad * 180 / Math.PI)}°`, by => lathe.indexTo(Math.round(lathe.indexRad * 180 / Math.PI) + by)],
    ['SIDES', () => (sides ? `${sides} SIDES` : 'ANY ANGLE'), by => {
      sides = [0, 6, 4][([0, 6, 4].indexOf(sides) + by + 3) % 3];
      if (sides) { const step = 360 / sides, cur = Math.round(lathe.indexRad * 180 / Math.PI); lathe.indexTo(Math.ceil((cur + 1) / step) * step); }
    }],
    ['FEED', () => FEEDS[feed], by => choose('#feeds', feed = cycle(feed, FEEDS.length, by))],
    ['PITCH', () => PITCHES[pitch], by => choose('#pitches', pitch = cycle(pitch, PITCHES.length, by))],
  ];
  const FEEDMENU = [
    ['SET STOP HERE', () => press('#set-stop')],
    [() => (lathe.feed ? 'STOP FEED' : 'START FEED'), () => press('#feed-btn')],
    [() => (lathe.cycle ? 'STOP THREAD' : 'START THREAD'), () => press('#thread-btn')],
  ];
  // the three rows of a list that keep the cursor in view
  const rows = list => {
    const top = Math.max(0, Math.min(cursor - 1, list.length - BODY));
    return list.slice(top, top + BODY).map((text, i) => (i + top === cursor ? '>' : ' ') + text);
  };

  // Z or Ø picked: the screen shows the live readings instead of the menu
  function readout() {
    const z = (lathe.toolZ * 10).toFixed(2), d = (lathe.toolX * 20).toFixed(2);
    return { title: axis === 'z' ? `Z ${z} MM` : `DIA ${d} MM`,
      body: [`Z     ${z} MM`, `Ø     ${d} MM`, `STEP  ${stepLabel()}`, `RPM   ${lathe.rpm}`],
      hint: axis === 'z' ? 'WHEEL MOVES Z' : 'WHEEL MOVES DIA' };
  }

  function lines() {
    let title = 'CONTROL', body = [], hint = 'OK SELECT';
    if (axis !== 'menu') ({ title, body, hint } = readout());
    else {
      if (screen === 'menu') body = rows(MENU.map(([name]) => (typeof name === 'function' ? name() : name)));
      if (screen === 'set') { title = 'SETTINGS'; hint = '<> CHANGE  BACK'; body = rows(SETTINGS.map(([name, value]) => `${name.padEnd(8)}${value()}`)); }
      if (screen === 'feed') { title = `FEED  STOP Z${(lathe.stopZ * 10).toFixed(1)}`; hint = 'OK RUN  BACK'; body = rows(FEEDMENU.map(([name]) => (typeof name === 'function' ? name() : name))); }
      if (screen === 'jog') { title = 'JOG'; hint = 'WHEEL CHANGES  BACK'; body = rows([`Z     ${(lathe.toolZ * 10).toFixed(2)}`, `Ø     ${(lathe.toolX * 20).toFixed(2)}`, `STEP  ${stepLabel()}`]); }
      if (screen === 'guide') {
        const steps = guideSteps(level(), lathe);
        page = Math.min(page, steps.length - 1);
        const s = steps[page], text = wrap(s.text);
        scroll = Math.max(0, Math.min(scroll, text.length - BODY));
        title = `${page + 1}/${steps.length} ${s.title}${s.done?.() ? ' OK!' : ''}`;
        body = text.slice(scroll, scroll + BODY);
        hint = `<>STEP ${scroll + BODY < text.length ? '↓MORE ' : ''}${s.setup ? 'OK SET' : ''}`;
      }
    }
    // a game message (crash, result) takes over the body while it shows
    if ($('#toast').classList.contains('show')) body = wrap($('#toast').textContent).slice(0, BODY);
    while (body.length < BODY) body.push('');
    return [title, ...body, hint].map(line => line.slice(0, COLS));
  }

  function update() {
    if (!DOT || (window.devicePixelRatio || 1) !== ratioSeen) fit();
    if (!DOT) return; // hidden, so no room has been measured yet
    syncSwitches();
    const text = lines(), key = text.join('\n');
    if (key === drawn) return;
    drawn = key;
    ctx.drawImage(unlit, 0, 0);
    ctx.fillStyle = INK;
    ctx.fillRect(0, 10 * DOT, W * DOT, DOT - 1); // rule under the title
    text.forEach((line, row) => [...line].slice(0, COLS).forEach((ch, col) => glyph(ch).forEach((bits, gx) => {
      for (let gy = 0; gy < 7; gy++) if (bits >> gy & 1) ctx.fillRect((col * 6 + 1 + gx) * DOT, (row * 9 + 2 + gy) * DOT, DOT - 1, DOT - 1);
    })));
    canvas.setAttribute('aria-label', text.join(' '));
  }

  function apply({ tool, rpm, pitch: p, coolant }) {
    if (tool) choose('#tools', tools.indexOf(tool));
    if (rpm) setRange('#rpm', rpm);
    if (p) choose('#pitches', pitch = PITCHES.indexOf(p));
    if (coolant && !lathe.coolant) press('#coolant-btn');
  }

  function key(k) {
    if (axis !== 'menu' && AXIS_KEYS.includes(k)) { driveAxis(k === 'up' || k === 'right' ? 1 : -1); return update(); }
    const list = { menu: MENU, set: SETTINGS, feed: FEEDMENU }[screen];
    if (screen === 'jog') {
      if (k === 'up' || k === 'down') cursor = cycle(cursor, 3, k === 'down' ? 1 : -1);
      if (k === 'left' || k === 'right') jog(cursor, k === 'right' ? 1 : -1);
    } else if (screen === 'guide') {
      if (k === 'left' || k === 'right') { page = Math.max(0, page + (k === 'right' ? 1 : -1)); scroll = 0; }
      if (k === 'up' || k === 'down') scroll += k === 'down' ? BODY : -BODY;
      if (k === 'ok') apply(guideSteps(level(), lathe)[page].setup || {});
    } else {
      if (k === 'up' || k === 'down') cursor = cycle(cursor, list.length, k === 'down' ? 1 : -1);
      if (screen === 'set' && (k === 'left' || k === 'right' || k === 'ok')) SETTINGS[cursor][2](k === 'left' ? -1 : 1);
      if (screen === 'feed' && k === 'ok') FEEDMENU[cursor][1]();
      if (screen === 'menu' && k === 'ok') {
        const [, go] = MENU[cursor];
        if (typeof go === 'function') go();
        else { screen = go; cursor = 0; }
      }
    }
    if (k === 'back' && screen !== 'menu') { screen = 'menu'; cursor = 0; }
    update();
  }
  // one click handler for the whole panel: arrows, OK and Back, the axis switch and the step switch
  keys.addEventListener('click', e => {
    const t = e.target.closest('[data-key],[data-axis],[data-step]');
    if (!t) return;
    if (t.dataset.key) key(t.dataset.key);
    else if (t.dataset.axis) { axis = t.dataset.axis; onAxis(); update(); } // a lever held on Z must not become a plunge
    else { const want = +t.dataset.step; [...$('#steps').children].find(b => +b.dataset.v === want)?.click(); update(); }
  });
  // arrows drive the screen while the panel tab is showing (main.js ignores arrows then)
  addEventListener('keydown', e => {
    const k = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key];
    if (!k || keys.hidden || e.target.closest?.('input, select, textarea, dialog') || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    key(k);
  });

  // one notch of the wheel; up raises the value, or moves to the item above. aria-valuenow counts the notches.
  let notches = 0;
  function turn(by) {
    notches += by;
    document.querySelector('#wheel').setAttribute('aria-valuenow', notches);
    if (axis !== 'menu') driveAxis(by);
    else if (screen === 'set') SETTINGS[cursor][2](by);
    else if (screen === 'jog') jog(cursor, by);
    else if (screen === 'guide') scroll -= by;
    else key(by > 0 ? 'up' : 'down');
    update();
  }
  const wheel = keys.querySelector('#wheel'), NOTCH = 16; // finger travel per step, px
  let from = null, travel = 0, turned = 0;
  const roll = dy => {
    wheel.style.setProperty('--turn', `${turned += dy}px`);
    for (travel += dy; Math.abs(travel) >= NOTCH; travel -= Math.sign(travel) * NOTCH) {
      turn(travel < 0 ? 1 : -1);
      vibrate(4);
    }
  };
  wheel.onpointerdown = e => { from = e.clientY; travel = 0; wheel.setPointerCapture(e.pointerId); };
  wheel.onpointermove = e => { if (from !== null) { roll(e.clientY - from); from = e.clientY; } };
  wheel.onpointerup = wheel.onpointercancel = wheel.onlostpointercapture = () => { from = null; };
  wheel.addEventListener('wheel', e => { e.preventDefault(); travel = 0; roll(Math.sign(e.deltaY) * NOTCH); }, { passive: false });
  wheel.onkeydown = e => {
    const dy = { ArrowUp: -NOTCH, ArrowDown: NOTCH }[e.key];
    if (!dy) return;
    e.preventDefault();
    e.stopPropagation(); // or the arrows would also jog the tool
    travel = 0;
    roll(dy);
  };

  fit();
  new ResizeObserver(fit).observe(top); // the row changes width with the phone, or when the Panel tab shows
  return {
    update,
    // switches to Z, Ø or MENU from the keyboard or the test
    setAxis(a) { axis = a; onAxis(); update(); },
    get axis() { return axis; },
    reset() { page = scroll = cursor = 0; screen = 'menu'; drawn = ''; syncSwitches(); },
  };
}
