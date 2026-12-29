// Turns an order into steps the player can follow. `done` reads the live part, `setup` presets the controls.
import { LEN, SLICES, BAR_R, K, LATHE_TOOLS, toolAt, sizeIds } from './config.js';
import { latheTarget } from './levels.js';

const d = r => +(r * 20).toFixed(1); // radius in cm -> diameter in mm
const z = v => +(v * 10).toFixed(1);

export function guideSteps(level, lathe) {
  const target = latheTarget(level), tol = level.tolerance;
  const cutTo = (z0, z1) => () => {
    for (let i = Math.ceil(Math.max(z0, .2) / LEN * SLICES) + 3; i < Math.floor(z1 / LEN * SLICES) - 3; i++) {
      if (Math.abs(lathe.radii[i] - target[i]) > tol) return false;
    }
    return true;
  };
  const steps = [{ title: 'SPINDLE', text: 'OK TURNS COOLANT ON\nEACH TOOL SETS\nITS OWN RPM', setup: { coolant: true } }];

  // biggest diameters first, so every later cut starts from a smaller bar
  const cuts = level.profile.filter(s => Math.min(s.r0, s.r1) < BAR_R - .001)
    .sort((a, b) => Math.max(b.r0, b.r1) - Math.max(a.r0, a.r1) || b.z0 - a.z0);
  for (const s of cuts) {
    const flat = s.r0 === s.r1, narrow = flat && s.z1 - s.z0 < 1;
    const key = s.curve === 'round' ? 'round' : !flat ? 'finish' : narrow ? 'groove' : 'rough';
    // Z reads the middle of the cutting edge, so stop half a tool width short of each shoulder
    const half = LATHE_TOOLS[key].width * K / 2;
    const tool = LATHE_TOOLS[key].name, end = z(s.z0 + half), max = Math.floor(LATHE_TOOLS[key].maxDoc * 20);
    const text = !flat
      ? `${s.curve === 'round' ? 'CURVE' : 'TAPER'} Ø${d(s.r0)} TO Ø${d(s.r1)}\nFROM Z${z(s.z0)} TO Z${z(s.z1)}\nCUT SMALL STEPS\nTHEN ONE SLOW PASS\nSEE THE BLUEPRINT`
      : narrow
        ? `GROOVE TO Ø${d(s.r0)}\n1 Z TO ${z(s.z1 - half)}\n2 X- TO Ø${d(s.r0)}\n3 X+ OUT\n4 Z 1.5 TO CHUCK\n5 REPEAT 2-4\nLAST CUT AT Z${end}`
        : `1 Z+ TO ${z(LEN + .5 * K)}\n2 X- TO Ø${d(s.r0)}\n3 Z- TO ${end}\n4 X+ OUT TO Ø${Math.max(34, Math.ceil(d(BAR_R) + 10))}\n5 Z+ BACK\nMAX ${max}MM Ø A PASS`;
    steps.push({ title: `${tool} Ø${d(Math.min(s.r0, s.r1))}`, text, done: cutTo(s.z0, s.z1), setup: { tool: key } });
  }
  for (const f of level.features ?? []) {
    const dia = d(target[Math.floor((f.z0 + f.z1) / 2 / LEN * SLICES)]), edge = LATHE_TOOLS.knurl.width * K / 2;
    steps.push(f.type === 'knurl'
      ? { title: 'KNURL', setup: { tool: 'knurl' }, done: () => lathe.has(f),
          text: `1 Z TO ${z(f.z1 - edge)}\n2 X- IN 0.1 STEPS\n  UNTIL Ø${+(dia - .4).toFixed(1)}\n3 Z- TO ${z(f.z0 + edge)}\n4 X+ OUT` }
      : { title: `M${dia}X${f.pitch}`, setup: { tool: 'thread', pitch: f.pitch }, done: () => lathe.has(f),
          text: `1 X TO Ø${dia + 2}\n2 Z TO ${z(f.z0)}\n3 FEED MENU:\n  SET STOP HERE\n4 Z+ TO ${z(Math.min(f.z1 + .2, LEN + .2))}\n5 START THREAD\nWAIT FOR 5 PASSES` });
  }
  if (level.bore) { // the hole: drill it from the free end with the largest drill that fits inside the finished bore, then bore it
    const { z0, r } = level.bore, drill = Math.max(...sizeIds('lathe', 'drill').map(id => toolAt('lathe', 'drill', id).width).filter(w => w < 2 * r - 1e-9)) / 2;
    const inside = i => i >= Math.floor(z0 / LEN * SLICES);
    const every = ok => () => { for (let i = 0; i < SLICES; i++) if (inside(i) && !ok(lathe.bore[i])) return false; return true; };
    const half = LATHE_TOOLS.boring.width * K / 2; // the insert's centre stops half an insert past the bore's start
    steps.push({ title: `DRILL Ø${d(drill)}`, setup: { tool: 'drill' }, done: every(b => b >= drill - tol),
      text: `1 SPINDLE ON\n2 Z TO THE FREE END\n3 FEED MENU:\n  SET STOP AT Z${z(z0)}\n4 FEED ON, WAIT AT THE STOP\n5 Z+ BACK OUT` });
    steps.push({ title: `BORE Ø${d(r)}`, setup: { tool: 'boring' }, done: every(b => Math.abs(b - r) <= tol),
      text: `1 SPINDLE ON\n2 Z TO THE FREE END\n3 X+ 0.5 MM A PASS\n4 Z- TO Z${z(z0 + half)}\n5 Z+ TO THE FREE END\nREPEAT 3-5 TO Ø${d(r)} EXACT` });
  }
  steps.push({ title: 'SUBMIT', text: `CHECK Ø IN MEASURE\nWITHIN ${+(tol * 10).toFixed(2)} MM\nTHEN SUBMIT PART` });
  return steps;
}
