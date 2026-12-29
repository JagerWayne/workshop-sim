// Loads and checks every data/*.json file before the game starts. config.js awaits loadData() at its top level,
// so nothing that imports config.js runs until the data is good. On a bad file the message goes on screen
// (#fatal) and the page title becomes SELF-TEST FAIL, the same as the other start-up failures.
import { SPECS, checkFile, parseJSON, DataError } from './schema.js';

export const DATA = {};

export async function loadData() {
  try {
    const files = await Promise.all(Object.keys(SPECS).map(async name => {
      const res = await fetch(new URL(`../data/${name}.json`, import.meta.url));
      if (!res.ok) throw new DataError(`data/${name}.json: could not be read (HTTP ${res.status})`);
      return [name, checkFile(name, parseJSON(await res.text(), name))];
    }));
    Object.assign(DATA, Object.fromEntries(files));
    return DATA;
  } catch (e) {
    showFatal(e.message);
    throw e;
  }
}

function showFatal(message) {
  const box = document.querySelector('#fatal');
  document.querySelector('#loading')?.setAttribute('hidden', '');
  if (box) {
    box.textContent = `Could not load the game data. ${message}`;
    box.hidden = false;
  }
  document.title = 'SELF-TEST FAIL';
  navigator.vibrate?.([80, 40, 80]);
}
