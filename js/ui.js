// Phone UI glue: setting sheets opened from the chips, the menu, the confirm dialog and blueprint zoom.
// Machine logic stays in main.js; this file only shows and hides things.
import { DATA, plain } from './data.js';

const $ = s => document.querySelector(s);
const SHEET_TITLES = plain(DATA.ui.sheetTitles);
const BP = DATA.ui.blueprint; // zoom limits and steps: data/ui.json
let openKey = null;
let bpScale = 1;
const bpLimits = [BP.min, BP.max];

export function openSheet(key) {
  openKey = key;
  for (const part of $('#sheet').querySelectorAll('[data-part]')) part.hidden = part.dataset.part !== key;
  $('#sheet-title').textContent = SHEET_TITLES[key];
  $('#sheet').hidden = false;
  $('#jog').hidden = true; // the sheet takes the place of the steps and jog pad
  for (const chip of document.querySelectorAll('.chip')) chip.setAttribute('aria-expanded', chip.dataset.sheet === key);
  $('#sheet-title').focus({ preventScroll: true });
}

export function closeSheet() {
  openKey = null;
  $('#sheet').hidden = true;
  $('#jog').hidden = false;
  for (const chip of document.querySelectorAll('.chip')) chip.setAttribute('aria-expanded', 'false');
}

// Chip values are only written when they change, so the frame loop stays cheap.
const shown = {};
export function setChipValues(values) {
  for (const [key, text] of Object.entries(values)) {
    if (shown[key] === text) continue;
    shown[key] = text;
    $(`#v-${key}`).textContent = text;
  }
}

// Resolves true for the confirm button, false for the other button, null when dismissed (Escape or a tap outside).
// destructive: true marks the confirm button as the one that throws work away; 'no' marks the other button.
export function ask(message, okLabel, noLabel = 'Cancel', { destructive = false } = {}) {
  const dlg = $('#confirm');
  $('#confirm-msg').textContent = message;
  $('#confirm-yes').textContent = okLabel;
  $('#confirm-yes').className = destructive === true ? 'danger' : 'primary';
  $('#confirm [value=no]').textContent = noLabel;
  $('#confirm [value=no]').className = destructive === 'no' ? 'danger' : '';
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise(resolve => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue ? dlg.returnValue === 'yes' : null), { once: true });
  });
}

function setBlueprintScale(s) {
  bpScale = Math.min(bpLimits[1], Math.max(bpLimits[0], s));
  $('#bp').style.setProperty('--s', bpScale);
}

// the page's colours: data/ui.json theme, written to the CSS variables (style.css :root keeps the same values as a fallback)
function applyTheme() {
  for (const [k, v] of Object.entries(plain(DATA.ui.theme))) {
    document.documentElement.style.setProperty(`--${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}`, v);
  }
}

export function initUI() {
  applyTheme();
  for (const chip of document.querySelectorAll('.chip')) {
    chip.onclick = () => (openKey === chip.dataset.sheet ? closeSheet() : openSheet(chip.dataset.sheet));
  }
  $('#sheet-close').onclick = closeSheet;

  // a tap on the backdrop (outside the box) cancels a confirm, as Escape does
  const confirm = $('#confirm');
  confirm.addEventListener('click', e => {
    const r = confirm.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) confirm.close();
  });

  const menu = $('#menu');
  $('#menu-btn').onclick = () => { $('#menu-btn').setAttribute('aria-expanded', 'true'); menu.showModal(); };
  menu.addEventListener('close', () => $('#menu-btn').setAttribute('aria-expanded', 'false'));
  $('#menu-close').onclick = () => menu.close();
  for (const b of menu.querySelectorAll('[data-close]')) b.addEventListener('click', () => menu.close());

  // narrow screens start the blueprint larger, since the drawing text is tiny at fit size
  setBlueprintScale(matchMedia(`(max-width: ${BP.phoneMaxWidth}px)`).matches ? BP.phoneStart : BP.start);
  $('#bp-in').onclick = () => setBlueprintScale(bpScale * BP.step);
  $('#bp-out').onclick = () => setBlueprintScale(bpScale / BP.step);
  $('#bp-fit').onclick = () => setBlueprintScale(BP.fit);
}
