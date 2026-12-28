// Phone UI glue: setting sheets opened from the chips, the menu, the confirm dialog and blueprint zoom.
// Machine logic stays in main.js; this file only shows and hides things.

const $ = s => document.querySelector(s);
const SHEET_TITLES = { tool: 'Tool', angle: 'Holder angle', rpm: 'Spindle speed', feed: 'Feed and threading' };
let openKey = null;
let bpScale = 1;
const bpLimits = [1, 4];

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

// Resolves true for the confirm button, false for the other button, null when dismissed with Escape.
export function ask(message, okLabel, noLabel = 'Cancel') {
  const dlg = $('#confirm');
  $('#confirm-msg').textContent = message;
  $('#confirm-yes').textContent = okLabel;
  $('#confirm [value=no]').textContent = noLabel;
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

export function initUI() {
  for (const chip of document.querySelectorAll('.chip')) {
    chip.onclick = () => (openKey === chip.dataset.sheet ? closeSheet() : openSheet(chip.dataset.sheet));
  }
  $('#sheet-close').onclick = closeSheet;

  const menu = $('#menu');
  $('#menu-btn').onclick = () => { $('#menu-btn').setAttribute('aria-expanded', 'true'); menu.showModal(); };
  menu.addEventListener('close', () => $('#menu-btn').setAttribute('aria-expanded', 'false'));
  $('#menu-close').onclick = () => menu.close();
  for (const b of menu.querySelectorAll('[data-close]')) b.addEventListener('click', () => menu.close());

  // narrow screens start the blueprint larger, since the drawing text is tiny at fit size
  setBlueprintScale(matchMedia('(max-width: 768px)').matches ? 1.8 : 1);
  $('#bp-in').onclick = () => setBlueprintScale(bpScale * 1.5);
  $('#bp-out').onclick = () => setBlueprintScale(bpScale / 1.5);
  $('#bp-fit').onclick = () => setBlueprintScale(1);
}
