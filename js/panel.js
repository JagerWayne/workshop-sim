// Machine-style control screen: a five-line dot-matrix LCD driven by arrows, OK and Back.
// It works the ordinary controls (by clicking them), so rules and state stay in one place.
import { glyph } from './font5x7.js';
import { guideSteps } from './guide.js';
import { LATHE_TOOLS, PITCHES, FEEDS } from './config.js';

const COLS = 25, BODY = 3, DOT = 3, W = COLS * 12 + 2, H = 96; // 5 rows (title, 3 of body, hint); canvas pixels per dot
// Scale2x: doubles a glyph's resolution and rounds its diagonals
const fine = new Map();
function smooth(ch) {
  if (fine.has(ch)) return fine.get(ch);
  const g = glyph(ch), on = (x, y) => x >= 0 && x < 5 && y >= 0 && y < 7 && (g[x] >> y & 1) === 1;
  const dots = [];
  for (let x = 0; x < 5; x++) for (let y = 0; y < 7; y++) {
    const p = on(x, y), a = on(x, y - 1), b = on(x + 1, y), c = on(x - 1, y), d = on(x, y + 1);
    [[0, 0, c === a && c !== d && a !== b, a], [1, 0, a === b && a !== c && b !== d, b], [0, 1, d === c && d !== b && c !== a, c], [1, 1, b === d && b !== a && d !== c, d]]
      .forEach(([dx, dy, use, v]) => { if (use ? v : p) dots.push([x * 2 + dx, y * 2 + dy]); });
  }
  fine.set(ch, dots);
  return dots;
}
const INK = '#7dfc9a', OFF = '#0f2a1a', BG = '#061309';
const $ = s => document.querySelector(s);
const press = sel => $(sel).click();
const choose = (list, i) => $(list).children[i].click();
// each line of the input starts its own screen line
const wrap = text => text.split('\n').flatMap(part => part.split(' ').reduce((lines, word) => {
  const last = lines[lines.length - 1];
  if (last !== undefined && (last + ' ' + word).length <= COLS) lines[lines.length - 1] = last + ' ' + word;
  else lines.push(word);
  return lines;
}, []));
const setRange = (sel, v) => { $(sel).value = v; $(sel).dispatchEvent(new Event('input')); };

export function createPanel({ canvas, keys, lathe, level }) {
  const ctx = canvas.getContext('2d');
  canvas.width = W * DOT; canvas.height = H * DOT;
  let screen = 'menu', cursor = 0, page = 0, scroll = 0, step = 2, feed = 1, pitch = 3, drawn = '';
  const STEPS = [0, .1, 1, 10];
  const jog = (row, by) => {
    if (row === 2) choose('#steps', step = Math.max(1, Math.min(3, step + by)));
    else press(`[data-jog="${row === 0 ? `${by},0` : `0,${by}`}"]`);
  };

  const tools = Object.keys(LATHE_TOOLS);
  const MENU = [['HOW TO (GUIDE)', 'guide'], ['JOG THE TOOL', 'jog'], ['SETTINGS', 'set'], ['FEED + THREAD', 'feed'],
    ['SUBMIT PART', () => press('#submit')], ['RESET STOCK', () => press('#reset')]];
  const cycle = (v, n, by) => (v + by + n) % n;
  const SETTINGS = [
    ['TOOL', () => LATHE_TOOLS[lathe.toolKey].name, by => choose('#tools', cycle(tools.indexOf(lathe.toolKey), tools.length, by))],
    ['ANGLE', () => `${lathe.angle}°`, by => press(by > 0 ? '#angle-up' : '#angle-down')],
    ['RPM', () => lathe.rpm, by => press(by > 0 ? '#rpm-up' : '#rpm-down')],
    ['COOLANT', () => (lathe.coolant ? 'ON' : 'OFF'), () => press('#coolant-btn')],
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

  function lines() {
    let title = 'CONTROL', body = [], hint = 'OK SELECT';
    if (screen === 'menu') body = rows(MENU.map(([name]) => name));
    if (screen === 'set') { title = 'SETTINGS'; hint = '<> CHANGE  BACK'; body = rows(SETTINGS.map(([name, value]) => `${name.padEnd(8)}${value()}`)); }
    if (screen === 'feed') { title = `FEED  STOP Z${(lathe.stopZ * 10).toFixed(1)}`; hint = 'OK RUN  BACK'; body = rows(FEEDMENU.map(([name]) => (typeof name === 'function' ? name() : name))); }
    if (screen === 'jog') { title = 'JOG'; hint = 'WHEEL CHANGES  BACK'; body = rows([`Z     ${(lathe.toolZ * 10).toFixed(2)}`, `Ø     ${(lathe.toolX * 20).toFixed(2)}`, `STEP  ${STEPS[step]} MM`]); }
    if (screen === 'guide') {
      const steps = guideSteps(level(), lathe);
      page = Math.min(page, steps.length - 1);
      const s = steps[page], text = wrap(s.text);
      scroll = Math.max(0, Math.min(scroll, text.length - BODY));
      title = `${page + 1}/${steps.length} ${s.title}${s.done?.() ? ' OK!' : ''}`;
      body = text.slice(scroll, scroll + BODY);
      hint = `<>STEP ${scroll + BODY < text.length ? '↓MORE ' : ''}${s.setup ? 'OK SET' : ''}`;
    }
    // a game message (crash, result) takes over the body while it shows
    if ($('#toast').classList.contains('show')) body = wrap($('#toast').textContent).slice(0, BODY);
    while (body.length < BODY) body.push('');
    return [title, ...body, hint].map(line => line.slice(0, COLS));
  }

  function update() {
    const text = lines(), key = text.join('\n');
    if (key === drawn) return;
    drawn = key;
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = OFF;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) ctx.fillRect(x * DOT, y * DOT, DOT - 1, DOT - 1);
    ctx.fillStyle = INK;
    ctx.fillRect(0, 20 * DOT, W * DOT, DOT); // rule under the title
    text.forEach((line, row) => [...line].slice(0, COLS).forEach((ch, col) => {
      for (const [gx, gy] of smooth(ch)) ctx.fillRect((col * 12 + 2 + gx) * DOT, (row * 18 + 4 + gy) * DOT, DOT - .5, DOT - .5);
    }));
    canvas.setAttribute('aria-label', text.join(' '));
  }

  function apply({ tool, rpm, pitch: p, coolant }) {
    if (tool) choose('#tools', tools.indexOf(tool));
    if (rpm) setRange('#rpm', rpm);
    if (p) choose('#pitches', pitch = PITCHES.indexOf(p));
    if (coolant && !lathe.coolant) press('#coolant-btn');
  }

  function key(k) {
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
        else { screen = go; cursor = 0; if (go === 'jog') choose('#steps', step); }
      }
    }
    if (k === 'back' && screen !== 'menu') { screen = 'menu'; cursor = 0; }
    update();
  }
  keys.addEventListener('click', e => { const k = e.target.closest('[data-key]')?.dataset.key; if (k) key(k); });

  // one notch of the wheel; up raises the value, or moves to the item above
  function turn(by) {
    if (screen === 'set') SETTINGS[cursor][2](by);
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
      navigator.vibrate?.(4);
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

  return { update, reset() { page = scroll = cursor = 0; screen = 'menu'; drawn = ''; } };
}
