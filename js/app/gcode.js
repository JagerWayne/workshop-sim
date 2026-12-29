// The mill's G-code: the builder (chips and steppers, no typing), the program list, and the run controls.
import { SAFE } from '../config.js';
import { presetFor } from '../levels.js';
import { $, button, chips } from './dom.js';

export function installGcode(app) {
  const { sim, s } = app;

  // G-code builder: no typing, only chips and steppers
  const draft = { cmd: 'G00', x: 0, y: 0, z: SAFE, r: 1 };
  chips($('#cmds'), ['G00', 'G01', 'G02', 'G03', 'M03', 'M05', 'T1', 'T2', 'T3'].map(c => [c, c]), c => { draft.cmd = c; });
  for (const [axis, lo, hi, inc] of [['x', -3, 3, .25], ['y', -3, 3, .25], ['z', .2, SAFE, .1], ['r', .25, 4, .25]]) {
    const row = document.createElement('div');
    row.className = 'row step';
    $('#steppers').append(row);
    let out;
    const bump = d => { draft[axis] = +Math.max(lo, Math.min(hi, draft[axis] + d)).toFixed(2); out.textContent = `${axis.toUpperCase()} ${draft[axis]}`; };
    button(row, '−', () => bump(-inc), `decrease ${axis}`);
    out = row.appendChild(document.createElement('output'));
    button(row, '+', () => bump(inc), `increase ${axis}`);
    bump(0);
  }

  /* ---------- program list ---------- */
  const blockText = b => b.x === undefined ? b.cmd : `${b.cmd} X${b.x} Y${b.y} Z${b.z}${b.r ? ' R' + b.r : ''}`;
  const markDone = () => {
    [...$('#program').children].forEach((li, i) => li.classList.toggle('done', i < sim.pc));
    s.drawnPc = sim.pc;
  };
  function renderProgram() {
    const at = [...$('#program').children].indexOf(document.activeElement.parentElement);
    $('#program').replaceChildren(...sim.program.map((b, i) => {
      const li = document.createElement('li');
      button(li, blockText(b), () => { sim.program.splice(i, 1); app.restart(); }, `delete block ${blockText(b)}`);
      return li;
    }));
    if (at >= 0) ($('#program').children[Math.min(at, sim.program.length - 1)]?.firstChild ?? $('#add')).focus();
    markDone();
  }
  // Editing the program restarts it from fresh stock.
  function restart() {
    sim.rewind();
    app.mill.reset();
    sim.drawPath();
    renderProgram();
  }
  Object.assign(app, { restart, renderProgram, markDone });

  $('#add').onclick = () => {
    const { cmd, x, y, z, r } = draft;
    sim.program.push(!cmd.startsWith('G') ? { cmd } : cmd > 'G01' ? { cmd, x, y, z, r } : { cmd, x, y, z });
    sim.drawPath();
    renderProgram();
  };
  $('#preset').onclick = () => {
    sim.program = presetFor(app.level());
    s.assisted = true;
    restart();
    app.toast('Preset loaded for practice: this order pays nothing until you Clear and write your own.');
  };
  $('#clear').onclick = () => { sim.program = []; s.assisted = false; restart(); };
  $('#step').onclick = () => sim.pc < sim.program.length ? sim.stepOnce() : app.toast('End of program');
  $('#run').onclick = () => {
    if (!sim.program.length) return app.toast('Program is empty');
    if (!sim.running && sim.pc >= sim.program.length) restart();
    sim.running = !sim.running;
  };
}
