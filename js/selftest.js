// Open the page with ?test. Checks every level in data/levels.json.
import { LEN, SLICES, BAR_R, LATHE_TOOLS } from './config.js';
import { millTarget, presetFor } from './levels.js';
import { makeMove } from './paths.js';
import { evaluate } from './scoring.js';

export function selfTest({ levels, lathe, mill, sim, load }) {
  const failures = [], report = [];
  const check = (ok, msg) => ok || failures.push(msg);

  // G03 is anticlockwise: a quarter turn from (1,0) to (0,1) bulges through +x+y; G02 the other way round.
  const mid = cmd => makeMove({ x: 1, y: 0, z: 1 }, { cmd, x: 0, y: 1, z: 1, r: 1 }).at(.5);
  check(mid('G03').x > .7 && mid('G03').y > .7, 'G03 direction');
  check(mid('G02').x < .3 && mid('G02').y < .3, 'G02 direction');
  check(makeMove({ x: 0, y: 0, z: 1 }, { cmd: 'G02', x: 3, y: 0, z: 1, r: 1 }) === null, 'impossible arc accepted');

  levels.forEach((level, index) => {
    load(index);
    const fail = (actual, target, what) => check(!evaluate(level, actual, target).pass, `${level.id}: passes with ${what}`);
    if (level.machine === 'lathe') {
      const target = lathe.targetRadii;
      fail(lathe.radii, target, 'untouched stock');
      check(target.every(r => r >= .25 && r <= BAR_R), `${level.id}: target unreachable`);
      for (const [z0, z1] of level.mustFail ?? []) {
        fail(target.map((r, i) => { const z = (i + .5) * LEN / SLICES; return z > z0 && z < z1 ? BAR_R : r; }), target, `${z0}-${z1} uncut`);
      }
      // turn it for real with the groove tool, in passes no deeper than allowed
      lathe.selectTool('groove');
      for (let pass = BAR_R; pass > .25; pass -= .3) {
        target.forEach((_, i) => {
          lathe.toolZ = (i + .5) * LEN / SLICES;
          // the tool is wider than a slice, so plunge only as deep as the biggest radius under it allows
          let r = 0;
          target.forEach((t, k) => { if (Math.abs((k - i) * LEN / SLICES) <= LATHE_TOOLS.groove.width / 2 + 1e-9) r = Math.max(r, t); });
          lathe.toolX = 2; lathe.cut();
          lathe.toolX = Math.max(r, pass - .3); lathe.cut();
        });
      }
      const res = evaluate(level, lathe.radii, target, { crashes: lathe.crashes });
      report.push(`${level.id} err ${res.avgErr.toFixed(4)} crashes ${lathe.crashes}`);
      check(res.pass, `${level.id}: cannot be turned to pass, error ${res.avgErr}`);
      lathe.selectTool('rough');
      return;
    }
    const target = mill.targetHeights;
    fail(mill.heights, target, 'untouched stock');
    level.ops.forEach((op, n) => {
      if (level.ops.length > 1) fail(millTarget(level, level.ops.filter(o => o !== op)), target, `operation ${n + 1} missing`);
    });
    fail(millTarget(level, level.ops.map(o => ({ ...o, z: o.z + .1 }))), target, 'every floor 0.1 shallow');
    for (const mode of ['step', 'run']) {
      mill.reset(); sim.rewind();
      sim.program = presetFor(level);
      sim.running = mode === 'run';
      for (let n = 0; n < 20000 && sim.pc < sim.program.length; n++) mode === 'run' ? sim.tick(.05) : sim.stepOnce();
      const res = evaluate(level, mill.heights, target, { crashes: mill.crashes });
      report.push(`${level.id} ${mode} err ${res.avgErr.toFixed(4)} crashes ${mill.crashes}`);
      check(res.pass && !mill.crashes, `${level.id} ${mode}: preset fails or crashes, error ${res.avgErr}, crashes ${mill.crashes}`);
      check(evaluate(level, mill.heights, target, { assisted: true }).payout === 0, `${level.id}: preset pays`);
    }
    sim.program = [];
  });

  load(0);
  console.log(report.join('\n'));
  if (failures.length) console.error('SELF-TEST FAIL\n' + failures.join('\n'));
  else console.log('SELF-TEST PASS');
  document.title = failures.length ? 'SELF-TEST FAIL' : 'SELF-TEST PASS';
}
