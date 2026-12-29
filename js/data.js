// Loads and checks every data/*.json file before the game starts. The top-level await below holds every module that
// imports DATA (directly or through config.js) until the data is good, so no module reads an empty DATA. On a bad file the message goes on screen
// (#fatal) and the page title becomes SELF-TEST FAIL, the same as the other start-up failures.
import { SPECS, checkFile, checkAll, parseJSON, DataError } from './schema.js';

export const DATA = {};
// drops the "$" comment keys of one data object, so the code gets only the values
export const plain = o => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('$')));

export async function loadData() {
  try {
    const files = await Promise.all(Object.keys(SPECS).map(async name => {
      const res = await fetch(new URL(`../data/${name}.json`, import.meta.url));
      if (!res.ok) throw new DataError(`data/${name}.json: could not be read (HTTP ${res.status})`);
      return [name, checkFile(name, parseJSON(await res.text(), name))];
    }));
    Object.assign(DATA, Object.fromEntries(files));
    checkAll(DATA); // rules that span files, e.g. a default feed must be one of the lathe feeds
    return DATA;
  } catch (e) {
    showFatal(e.message);
    throw e;
  }
}

await loadData();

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
