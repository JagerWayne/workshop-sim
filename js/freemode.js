// Free mode dialog: type the stock's shape and size in mm, or import an SVG drawing of a part and check its size and axis
// before it is cut. Only builds choices and previews; main.js owns the state and the engine.
import { parseSVGProfile } from './svgprofile.js';
import { readModel, modelStock, rectStock } from './modelimport.js';
import { DATA } from './data.js';

const $ = s => document.querySelector(s);
// the choices and their labels are data/ui.json freeMode
const SHAPES = DATA.ui.freeMode.shapes, AXES = DATA.ui.freeMode.axes, MODEL_AXES = DATA.ui.freeMode.modelAxes, MATERIALS = DATA.ui.freeMode.materials;

// one row of chips; onPick gets the value, and the row marks the chosen one. The buttons are built once for a given set
// of choices and only their state changes after that, so a click keeps focus on the chip that was clicked.
function chipRow(sel, entries, current, onPick) {
  const row = $(sel), key = entries.map(([v]) => v).join('|');
  if (row.dataset.key !== key) {
    row.replaceChildren();
    row.dataset.key = key;
    for (const [value, text] of entries) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.dataset.v = value;
      row.append(b);
    }
  }
  for (const b of row.children) {
    b.onclick = () => onPick(b.dataset.v);
    const on = b.dataset.v === String(current);
    b.setAttribute('aria-pressed', on);
    b.classList.toggle('on', on);
  }
}

export function createFreeDialog({ onStart, toast }) {
  const st = { shape: 'round', len: 80, dia: 30, h: 30, axis: 'auto', flip: false, text: null, part: null, tri: null, model: null, mat: 'steel', busy: false, reads: 0 };
  const dlg = $('#free');
  // a read that is still going is dropped when the dialog is opened, a file is removed, or another read starts
  const stopReading = () => { st.reads++; st.busy = false; };

  const setSizeBoxes = () => { $('#free-len').valueAsNumber = st.len; $('#free-dia').valueAsNumber = st.dia; $('#free-h').valueAsNumber = st.h; };
  const refresh = () => {
    // a bowl blank starts from its preset (stock.json bowl): wood, its length and diameter
    chipRow('#free-shape', SHAPES, st.shape, v => { st.shape = v; if (v === 'bowl') { Object.assign(st, { len: DATA.stock.bowl.len * 10, dia: DATA.stock.bowl.radius * 20, mat: 'wood' }); setSizeBoxes(); } refresh(); });
    $('#free-dia-label').textContent = { round: 'Diameter mm', square: 'Side mm', rect: 'Width mm', bowl: 'Diameter mm' }[st.shape];
    $('#free-h-field').hidden = st.shape !== 'rect';
    chipRow('#free-axis', st.tri ? MODEL_AXES : AXES, st.axis, v => { st.axis = v; st.tri ? shape() : parse(); });
    $('#free-size').hidden = !!st.tri; // a model brings its own size
    $('#free-shape').hidden = !!st.tri || st.text != null; // drawings are turned from round bar
    const hasPart = !!st.tri || st.text != null; // a plain bar has no axis or flip
    $('#free-axis').hidden = !hasPart;
    $('#free-flip').parentElement.hidden = !hasPart;
    $('#free-remove').hidden = !hasPart;
    chipRow('#free-mat', st.model?.coloured ? [['own', 'Model colours'], ...MATERIALS] : MATERIALS, st.mat, v => { st.mat = v; refresh(); });
    for (const b of $('#free-mat').children) { const m = DATA.materials.stock[b.dataset.v]; if (m) b.style.borderLeft = `6px solid ${m.color}`; } // each material's colour
    $('#free-flip').setAttribute('aria-pressed', st.flip);
    $('#free-flip').classList.toggle('on', st.flip);
    checkFit();
  };

  // the part must fit the stock: longer or fatter parts are refused before any cut
  // why the typed size cannot be stock, or ''
  function sizeProblem() {
    if (st.shape === 'bowl' && st.mat !== 'wood') return 'A bowl blank is wood: choose Wood.';
    if (st.shape === 'bowl' && st.len > DATA.stock.bowl.maxLen * 10 + 1e-9) return `A bowl blank is at most ${DATA.stock.bowl.maxLen * 10} mm long.`;
    if (!(st.len >= 10 && st.len <= 1000)) return 'Length must be 10 to 1000 mm.';
    const sides = st.shape === 'round' || st.text != null ? [st.dia] : [st.dia, st.shape === 'square' ? st.dia : st.h];
    if (!sides.every(v => v >= 5 && v <= 250)) return 'Each size across must be 5 to 250 mm.';
    if (sides.length === 2 && Math.hypot(...sides) > 250) return 'Corner to corner must be 250 mm or less.';
    return '';
  }
  function checkFit() {
    const part = st.part, start = $('#free-start');
    let why = st.tri ? '' : sizeProblem();
    for (const id of ['#free-len', '#free-dia', '#free-h']) $(id).setAttribute('aria-invalid', String(!st.tri && !!sizeProblem()));
    if (st.busy) why = 'Reading the model…'; // Start stays off until the file has been read
    else if (why) {} else if (st.text != null && !part) why = 'This SVG could not be read. Import another file.'; // never start plain stock by mistake
    else if (part) {
      if (part.length * 10 > st.len + 1e-6) why = `The part is ${Math.round(part.length * 100) / 10} mm long. Choose a longer stock.`;
      else if (part.maxRadius * 20 > st.dia + 1e-6) why = `The part is Ø${Math.round(part.maxRadius * 200) / 10} mm. Choose a thicker stock.`;
      else if (part.maxRadius * 20 > 250 + 1e-6) why = 'The part is wider than the 25 cm limit.';
    }
    if (st.tri && !st.busy) why = st.model ? '' : 'This model cannot be used. Try another axis or file.';
    start.disabled = !!why;
    const m = st.model;
    $('#free-fit').textContent = why || (m ? `Model stock: ${Math.round(m.length * 100) / 10} mm long, Ø${Math.round(m.radius * 200) / 10} mm.${m.scale < 1 ? ` Shrunk to ${Math.round(m.scale * 100)}% to fit the lathe.` : ''} Hollows and undercuts are filled in.${m.coloured ? '' : ' The file has no colours: choose a material.'}`
      : part ? `Fits: ${Math.round(part.length * 100) / 10} mm long, Ø${Math.round(part.maxRadius * 200) / 10} mm max. Unused stock is turned at the chuck end.` : '');
  }

  // the SVG is parsed on import and again whenever the axis or flip changes
  function parse() {
    st.part = null;
    if (st.text == null) return refresh();
    try {
      st.part = parseSVGProfile(st.text, { axis: st.axis, flip: st.flip });
      $('#free-name').textContent = st.name;
      $('#free-warn').textContent = st.part.warnings?.join(' ') ?? '';
    } catch (e) {
      st.part = null;
      $('#free-warn').textContent = e.message;
    }
    refresh();
  }

  function shape() {
    st.model = null;
    $('#free-warn').textContent = '';
    try { st.model = modelStock(st.tri, { axis: st.axis, flip: st.flip }); } catch (e) { $('#free-warn').textContent = e.message; }
    if (!st.model?.coloured && st.mat === 'own') st.mat = 'steel';
    refresh();
  }

  for (const [id, key] of [['#free-len', 'len'], ['#free-dia', 'dia'], ['#free-h', 'h']]) $(id).oninput = e => { st[key] = e.target.valueAsNumber; checkFit(); };

  $('#free-model-btn').onclick = () => $('#free-model').click();
  $('#free-model').onchange = async e => {
    const files = [...e.target.files];
    if (!files.length) return;
    e.target.value = '';
    const name = (files.find(f => /\.(stl|obj|glb|3mf)$/i.test(f.name)) ?? files[0]).name;
    Object.assign(st, { text: null, part: null, tri: null, model: null, axis: 'auto', flip: false, mat: 'own', name });
    $('#free-name').textContent = name;
    $('#free-warn').textContent = 'Reading the model…';
    const read = ++st.reads;
    st.busy = true; refresh();
    let tri = null, err = null;
    try { tri = await readModel(files); } catch (e) { err = e; }
    if (read !== st.reads) return; // cancelled, removed or replaced while reading
    st.busy = false;
    if (err) { st.mat = 'steel'; st.name = ''; refresh(); $('#free-name').textContent = ''; $('#free-warn').textContent = err.message || 'This file could not be read.'; return; }
    st.tri = tri;
    shape();
  };

  $('#free-svg-btn').onclick = () => $('#free-file').click(); // from a click, so the browser allows the file dialog
  $('#free-file').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    st.name = file.name;
    st.tri = null; st.model = null; if (st.mat === 'own') st.mat = 'steel';
    const read = ++st.reads;
    st.busy = true; refresh();
    const text = await file.text();
    if (read !== st.reads) return;
    st.busy = false;
    st.text = text;
    st.axis = 'auto'; st.flip = false;
    parse();
    e.target.value = ''; // picking the same file again must fire again
  };
  $('#free-flip').onclick = () => { st.flip = !st.flip; st.tri ? shape() : parse(); };
  $('#free-start').onclick = () => {
    checkFit();
    if ($('#free-start').disabled) return;
    let m = st.model;
    if (m) m.own = st.mat === 'own';
    else if (!st.part && st.shape !== 'round' && st.shape !== 'bowl') m = rectStock(Math.round(st.len * 10) / 100, st.dia / 10, (st.shape === 'square' ? st.dia : st.h) / 10);
    const plain = !m && !st.part; // only a typed bowl takes the faceplate
    // the start is built first and the dialog closes only once it has been accepted, so a refused start keeps the choices
    try { onStart({ len: m ? m.length : Math.round(st.len * 10) / 100, r: m ? m.radius : st.dia / 20, part: st.part, model: m, name: st.part || st.model ? st.name : st.shape === 'bowl' && plain ? 'Bowl blank' : 'Free stock', material: st.mat === 'own' ? 'steel' : st.mat, faceplate: plain && st.shape === 'bowl' }); }
    catch (e) { toast(e.message); return; }
    dlg.close();
  };
  $('#free-cancel').onclick = () => dlg.close();
  // Remove: drops the imported file; the focus moves to the import buttons, since Remove hides itself
  $('#free-remove').onclick = () => {
    stopReading();
    Object.assign(st, { text: null, part: null, tri: null, model: null, axis: 'auto', flip: false, name: '' });
    if (st.mat === 'own') st.mat = 'steel';
    $('#free-name').textContent = '';
    $('#free-warn').textContent = '';
    refresh();
    $('#free-svg-btn').focus();
  };

  return {
    open() {
      stopReading();
      st.text = null; st.part = null; st.tri = null; st.model = null; st.axis = 'auto'; st.flip = false; st.mat = 'steel';
      Object.assign(st, { shape: 'round', len: 80, dia: 30, h: 30 }); setSizeBoxes(); // a bowl preset does not carry over
      $('#free-warn').textContent = '';
      $('#free-name').textContent = '';
      refresh();
      dlg.showModal();
    },
  };
}
