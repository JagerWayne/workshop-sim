// "Export part" dialog: 3MF, OBJ, GLB or STL, one line each. Busy while the part is built; cancel drops the result.
import { exportPart } from './exporters.js';

// a link click saves the blob; the object URL is released after the browser has started the download
function download(blob, name) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

const LABELS = { '3mf': '3MF', obj: 'OBJ', glb: 'GLB', stl: 'STL' };

// makePart(format) -> { geometry, textureCanvas?, name }: the machined part in cm, built only when asked for
export function createExportDialog({ toast, makePart }) {
  const dlg = document.querySelector('#export');
  const go = document.querySelector('#export-go');
  const status = document.querySelector('#export-busy');
  let job = 0, busy = false;
  const setBusy = on => {
    busy = on;
    dlg.setAttribute('aria-busy', on);
    go.disabled = on;
    for (const r of dlg.querySelectorAll('input[name=fmt]')) r.disabled = on;
    go.textContent = on ? 'Exporting…' : 'Export';
  };
  const tick = () => new Promise(r => setTimeout(r, 50)); // lets the busy state paint before the heavy work

  dlg.addEventListener('close', () => { job++; setBusy(false); status.textContent = ''; }); // closing cancels
  document.querySelector('#export-cancel').onclick = () => dlg.close();
  go.onclick = async () => {
    const format = dlg.querySelector('input[name=fmt]:checked').value;
    const id = ++job;
    let part = null;
    setBusy(true);
    status.textContent = `Building the ${LABELS[format]} file…`;
    try {
      await tick();
      part = makePart(format);
      const { blob, filename } = await exportPart(part.geometry, format, { name: part.name, textureCanvas: part.textureCanvas });
      if (id !== job) return; // cancelled while building: nothing is downloaded
      download(blob, filename);
      dlg.close();
      toast(`Saved ${filename}`);
    } catch (e) {
      if (id === job) { status.textContent = ''; toast(`Export failed: ${e.message}. Try again or pick another format.`); }
    } finally {
      part?.geometry.dispose();
      if (id === job && busy) { setBusy(false); status.textContent = ''; }
    }
  };
  return { open() { status.textContent = ''; setBusy(false); dlg.showModal(); } };
}
