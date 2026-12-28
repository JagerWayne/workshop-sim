// Free mode dialog: pick a stock length and diameter, or import an SVG drawing of a part and check its size and axis
// before it is cut. Only builds choices and previews; main.js owns the state and the engine.
import { parseSVGProfile } from './svgprofile.js';

const $ = s => document.querySelector(s);
const LENGTHS = [[40, '40 mm'], [80, '80 mm'], [100, '100 mm'], [200, '200 mm'], [500, '500 mm'], [1000, '1000 mm']]; // mm; 100 mm runs on the desk lathe
const DIAMETERS = [[15, 'Ø15'], [30, 'Ø30'], [60, 'Ø60'], [100, 'Ø100'], [120, 'Ø120'], [250, 'Ø250']];           // mm, 25 cm at most
const AXES = [['auto', 'Auto'], ['centre', 'Centre'], ['bottom', 'Bottom']];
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
  const st = { len: 80, dia: 30, axis: 'auto', flip: false, text: null, part: null, mat: 'steel' };
  const dlg = $('#free');

  const refresh = () => {
    chipRow('#free-len', LENGTHS, st.len, v => { st.len = v; refresh(); });
    chipRow('#free-dia', DIAMETERS, st.dia, v => { st.dia = v; refresh(); });
    chipRow('#free-axis', AXES, st.axis, v => { st.axis = v; parse(); });
    chipRow('#free-mat', MATERIALS, st.mat, v => { st.mat = v; refresh(); });
    $('#free-flip').setAttribute('aria-pressed', st.flip);
    $('#free-flip').classList.toggle('on', st.flip);
    checkFit();
  };

  // the part must fit the stock: longer or fatter parts are refused before any cut
  function checkFit() {
    const part = st.part, start = $('#free-start');
    let why = '';
    if (st.text != null && !part) why = 'This SVG could not be read. Import another file.'; // never start plain stock by mistake
    else if (part) {
      if (part.length * 10 > st.len + 1e-6) why = `The part is ${Math.round(part.length * 100) / 10} mm long. Choose a longer stock.`;
      else if (part.maxRadius * 20 > st.dia + 1e-6) why = `The part is Ø${Math.round(part.maxRadius * 200) / 10} mm. Choose a thicker stock.`;
      else if (part.maxRadius * 20 > 250 + 1e-6) why = 'The part is wider than the 25 cm limit.';
    }
    start.disabled = !!why;
    $('#free-fit').textContent = why || (part ? `Fits: ${Math.round(part.length * 100) / 10} mm long, Ø${Math.round(part.maxRadius * 200) / 10} mm max. Unused stock is turned at the chuck end.` : '');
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

  $('#free-svg-btn').onclick = () => $('#free-file').click(); // from a click, so the browser allows the file dialog
  $('#free-file').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    st.name = file.name;
    st.text = await file.text();
    st.axis = 'auto'; st.flip = false;
    parse();
    e.target.value = ''; // picking the same file again must fire again
  };
  $('#free-flip').onclick = () => { st.flip = !st.flip; parse(); };
  $('#free-start').onclick = () => {
    checkFit();
    if ($('#free-start').disabled) return;
    dlg.close();
    onStart({ len: st.len / 10, r: st.dia / 20, part: st.part, name: st.part ? st.name : 'Free stock', wood: st.mat === 'wood' });
  };
  $('#free-cancel').onclick = () => dlg.close();

  return {
    open() {
      st.text = null; st.part = null; st.axis = 'auto'; st.flip = false; st.mat = 'steel';
      $('#free-warn').textContent = '';
      $('#free-name').textContent = '';
      refresh();
      dlg.showModal();
    },
  };
}
