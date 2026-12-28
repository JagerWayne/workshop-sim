// Free mode dialog: type the stock's shape and size in mm, or import an SVG drawing of a part and check its size and axis
// before it is cut. Only builds choices and previews; main.js owns the state and the engine.
import { parseSVGProfile } from './svgprofile.js';
import { readModel, modelStock, rectStock } from './modelimport.js';

const $ = s => document.querySelector(s);
const SHAPES = [['round', 'Round'], ['square', 'Square'], ['rect', 'Rectangle']];
const AXES = [['auto', 'Auto'], ['centre', 'Centre'], ['bottom', 'Bottom']];
const MODEL_AXES = [['auto', 'Auto'], ['x', 'X'], ['y', 'Y'], ['z', 'Z']];
const MATERIALS = [['steel', 'Steel'], ['wood', 'Wood']];

// one row of chips; onPick gets the value, and the row marks the chosen one
function chipRow(sel, entries, current, onPick) {
  const row = $(sel);
  row.replaceChildren();
  for (const [value, text] of entries) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.setAttribute('aria-pressed', value === current);
    b.classList.toggle('on', value === current);
    b.onclick = () => { onPick(value); chipRow(sel, entries, value, onPick); };
    row.append(b);
  }
}

export function createFreeDialog({ onStart, toast }) {
  const st = { shape: 'round', len: 80, dia: 30, h: 30, axis: 'auto', flip: false, text: null, part: null, tri: null, model: null, mat: 'steel' };
  const dlg = $('#free');

  const refresh = () => {
    chipRow('#free-shape', SHAPES, st.shape, v => { st.shape = v; refresh(); });
    $('#free-dia-label').textContent = { round: 'Diameter mm', square: 'Side mm', rect: 'Width mm' }[st.shape];
    $('#free-h-field').hidden = st.shape !== 'rect';
    chipRow('#free-axis', st.tri ? MODEL_AXES : AXES, st.axis, v => { st.axis = v; st.tri ? shape() : parse(); });
    $('#free-size').hidden = !!st.tri; // a model brings its own size
    $('#free-shape').hidden = !!st.tri || st.text != null; // drawings are turned from round bar
    chipRow('#free-mat', st.model?.coloured ? [['own', 'Model colours'], ...MATERIALS] : MATERIALS, st.mat, v => { st.mat = v; refresh(); });
    $('#free-flip').setAttribute('aria-pressed', st.flip);
    $('#free-flip').classList.toggle('on', st.flip);
    checkFit();
  };

  // the part must fit the stock: longer or fatter parts are refused before any cut
  // why the typed size cannot be stock, or ''
  function sizeProblem() {
    if (!(st.len >= 10 && st.len <= 1000)) return 'Length must be 10 to 1000 mm.';
    const sides = st.shape === 'round' || st.text != null ? [st.dia] : [st.dia, st.shape === 'square' ? st.dia : st.h];
    if (!sides.every(v => v >= 5 && v <= 250)) return 'Each size across must be 5 to 250 mm.';
    if (sides.length === 2 && Math.hypot(...sides) > 250) return 'Corner to corner must be 250 mm or less.';
    return '';
  }
  function checkFit() {
    const part = st.part, start = $('#free-start');
    let why = st.tri ? '' : sizeProblem();
    if (why) {} else if (st.text != null && !part) why = 'This SVG could not be read. Import another file.'; // never start plain stock by mistake
    else if (part) {
      if (part.length * 10 > st.len + 1e-6) why = `The part is ${Math.round(part.length * 100) / 10} mm long. Choose a longer stock.`;
      else if (part.maxRadius * 20 > st.dia + 1e-6) why = `The part is Ø${Math.round(part.maxRadius * 200) / 10} mm. Choose a thicker stock.`;
      else if (part.maxRadius * 20 > 250 + 1e-6) why = 'The part is wider than the 25 cm limit.';
    }
    if (st.tri) why = st.model ? '' : 'This model cannot be used. Try another axis or file.';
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
    try { st.tri = await readModel(files); } catch (err) { st.mat = 'steel'; refresh(); $('#free-warn').textContent = err.message || 'This file could not be read.'; return; }
    shape();
  };

  $('#free-svg-btn').onclick = () => $('#free-file').click(); // from a click, so the browser allows the file dialog
  $('#free-file').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    st.name = file.name;
    st.tri = null; st.model = null; if (st.mat === 'own') st.mat = 'steel';
    st.text = await file.text();
    st.axis = 'auto'; st.flip = false;
    parse();
    e.target.value = ''; // picking the same file again must fire again
  };
  $('#free-flip').onclick = () => { st.flip = !st.flip; st.tri ? shape() : parse(); };
  $('#free-start').onclick = () => {
    checkFit();
    if ($('#free-start').disabled) return;
    dlg.close();
    let m = st.model;
    if (m) m.own = st.mat === 'own';
    else if (!st.part && st.shape !== 'round') m = rectStock(Math.round(st.len * 10) / 100, st.dia / 10, (st.shape === 'square' ? st.dia : st.h) / 10);
    onStart({ len: m ? m.length : Math.round(st.len * 10) / 100, r: m ? m.radius : st.dia / 20, part: st.part, model: m, name: st.part || st.model ? st.name : 'Free stock', wood: st.mat === 'wood' });
  };
  $('#free-cancel').onclick = () => dlg.close();

  return {
    open() {
      st.text = null; st.part = null; st.tri = null; st.model = null; st.axis = 'auto'; st.flip = false; st.mat = 'steel';
      $('#free-warn').textContent = '';
      $('#free-name').textContent = '';
      refresh();
      dlg.showModal();
    },
  };
}
