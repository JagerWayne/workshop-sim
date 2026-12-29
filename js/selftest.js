// Open the page with ?test. Checks every level in data/levels.json.
import { LEN, SLICES, BAR_R, K, CHUCK_OFF_R, DZ } from './config.js';
import { LATHE_TOOLS, machineFor, sizeIds, sizeOf, toolAt } from './config.js';
import { buildLatheTool } from './lathemodels.js';
import { createDeskLathe } from './deskLathe.js';
import * as THREE from 'three';
import { modelStock, triangles, bakePaint, rectStock } from './modelimport.js';
import { millTarget, presetFor } from './levels.js';
import { makeMove } from './paths.js';
import { evaluate } from './scoring.js';
import { axis4, axis3, centredClamp, tightAll, randomRunout, SNAP } from './chucking.js';
import { selfCheck as finishSelf, GRITS } from './finish.js';
import { selfCheck as hollowSelf } from './hollow.js';
import { selfCheck as handSelf, drillTip, skipAir } from './handtools.js';
import { DATA } from './data.js';
import { SPECS, checkFile, checkAll, parseJSON } from './schema.js';
import { leverSpeed } from './lever.js';
import { ENGINE_SAVED, ENGINE_UNSAVED } from './lathe.js';
const STEADY_REACH_ENGINE = DATA.machines.lathe.steady.reach * K; // the steady rest's fingers, engine cm (selftest only)
import { historySelf, sameSnapshot } from './history.js';
import { partSelf } from './partstore.js';
import { holesSelf } from './holes.js';
import { selfCheck as realismSelf, setRealism, materialIds, materialFor, wearOf, sharpen } from './realism.js';
import { selfCheck as wheelsSelf } from './scrollwheels.js';

// Welded triangles: every edge used once each way, no collapsed triangle. This is the topology the exporters weld to.
function watertight(geo) {
  const p = geo.attributes.position.array, ix = geo.index.array, id = new Map(), ids = [], e = new Map();
  for (let v = 0; v < p.length / 3; v++) {
    const k = `${Math.round(p[3 * v] * 1e5)},${Math.round(p[3 * v + 1] * 1e5)},${Math.round(p[3 * v + 2] * 1e5)}`;
    if (!id.has(k)) id.set(k, id.size);
    ids.push(id.get(k));
  }
  for (let t = 0; t < ix.length; t += 3) {
    for (let j = 0; j < 3; j++) {
      const a = ids[ix[t + j]], b = ids[ix[t + (j + 1) % 3]];
      if (a === b) return false;
      e.set(`${a},${b}`, (e.get(`${a},${b}`) ?? 0) + 1);
    }
  }
  for (const [key, n] of e) { const [a, b] = key.split(',').map(Number); if (n !== 1 || e.get(`${b},${a}`) !== 1) return false; }
  return true;
}

export function selfTest({ levels, lathe, mill, sim, load }) {
  const failures = [], report = [];
  const check = (ok, msg) => ok || failures.push(msg);

  // the auto-feed lever's speed curve: a dead zone that stops, full speed at the end, squared, and odd in the pull
  check(leverSpeed(0, 1) === 0 && leverSpeed(.1, 1) === 0 && leverSpeed(-.12, 1) === 0, 'lever moves inside its dead zone');
  check(Math.abs(leverSpeed(1, .5) - .5) < 1e-12 && Math.abs(leverSpeed(-1, .5) + .5) < 1e-12, 'lever full pull is not full speed');
  check(leverSpeed(.5, 1) > leverSpeed(.3, 1) && leverSpeed(.5, 1) < .5 && leverSpeed(-.5, 1) === -leverSpeed(.5, 1), 'lever curve is not squared, signed and rising');

  // the data checker: a good file passes, a bad value is refused and the message names the file and the field
  const dataErr = (name, data) => { try { checkFile(name, data); return ''; } catch (e) { return e.message; } };
  check(dataErr('levels', structuredClone(DATA.levels)) === '', 'checker refuses the shipped levels.json');
  const bad = [
    [d => { d.levels[1].tolerance = -1; }, 'levels[1].tolerance'],
    [d => { d.levels[0].profile[0].r1 = 'x'; }, 'levels[0].profile[0].r1'],
    [d => { d.levels[2].payoutt = 5; }, 'levels[2].payoutt'],
    [d => { d.machines.lathe = 'yes'; }, 'machines.lathe'],
    [d => { delete d.levels[0].name; }, 'levels[0].name'],
    [d => { d.levels[11].bore.r = -1; }, 'levels[11].bore.r'],
  ];
  for (const [edit, field] of bad) {
    const d = structuredClone(DATA.levels);
    edit(d);
    const msg = dataErr('levels', d);
    check(msg.startsWith('data/levels.json: ') && msg.includes(field), `checker message for ${field}: ${msg || 'accepted'}`);
  }
  // every data file, and the rules that span files: one bad value in each is refused with the file and field named
  const allErr = mutate => {
    const all = structuredClone(DATA);
    mutate(all);
    try { for (const name of Object.keys(SPECS)) checkFile(name, all[name]); checkAll(all); return ''; } catch (e) { return e.message; }
  };
  check(allErr(() => {}) === '', 'checker refuses the shipped data');
  const dataBad = [
    [d => { d.game.penalties.crash = 2; }, 'game.json: penalties.crash'],
    [d => { d.game.controls.jogSteps.push('x'); }, 'game.json: controls.jogSteps[6]'],
    [d => { d.game.defaults.feed = .3; }, 'game.json: defaults.feed'],
    [d => { d.game.defaults.jogStep = .5; }, 'game.json: defaults.jogStep'],
    [d => { d.tools.lathe.rough.rpmm = 800; }, 'tools.json: lathe.rough.rpmm'],
    [d => { d.tools.lathe.rough.color = 'orange'; }, 'tools.json: lathe.rough.color'],
    [d => { d.materials.sanding.floor.reverse(); }, 'materials.json: sanding.floor'],
    [d => { d.materials.wood.tone = 'pine'; }, 'materials.json: wood.tone'],
    [d => { d.materials.stock.brass.color = 'gold'; }, 'materials.json: stock.brass.color'],
    [d => { d.materials.stock.brass.vPref = 0; }, 'materials.json: stock.brass.vPref'],
    [d => { d.materials.stock.wood.rpm = 900; }, 'materials.json: stock.wood.rpm'],
    [d => { d.ui.freeMode.materials.push(['nylon', 'Nylon']); }, 'freeMode.materials'],
    [d => { d.stock.default.radius = .1; }, 'stock.json: default.radius'],
    [d => { d.machines.lathe.feeds.list = [.2]; }, 'lathe.feeds.list'],
    [d => { d.machines.chucking.G = 'a'; }, 'machines.json: chucking.G'],
  ];
  for (const [edit, field] of dataBad) {
    const msg = allErr(edit);
    check(msg.startsWith('data/') && msg.includes(field), `checker message for ${field}: ${msg || 'accepted'}`);
  }
  // graphics, scene and ui: a missing effect switch or an out-of-range camera is refused with the field named
  check(allErr(d => { delete d.graphics.presets.high.bloom; }).includes('data/graphics.json: presets.high.bloom'), 'graphics: missing effect switch accepted');
  check(allErr(d => { d.scene.camera.fov = 200; }).includes('scene.json: camera.fov'), 'scene: fov out of range accepted');
  check(allErr(d => { d.ui.theme.acc = 'blue'; }).includes('ui.json: theme.acc'), 'ui: bad colour accepted');
  check(allErr(d => { d.ui.blueprint.step = 1; }).includes('ui.json: blueprint.step'), 'ui: zoom step of 1 accepted');
  let syntax = '';
  try { parseJSON('{"levels": [', 'levels'); } catch (e) { syntax = e.message; }
  check(syntax.startsWith('data/levels.json: not valid JSON'), `checker syntax message: ${syntax}`);

  // G03 is anticlockwise: a quarter turn from (1,0) to (0,1) bulges through +x+y; G02 the other way round.
  const mid = cmd => makeMove({ x: 1, y: 0, z: 1 }, { cmd, x: 0, y: 1, z: 1, r: 1 }).at(.5);
  check(mid('G03').x > .7 && mid('G03').y > .7, 'G03 direction');
  check(mid('G02').x < .3 && mid('G02').y < .3, 'G02 direction');
  check(makeMove({ x: 0, y: 0, z: 1 }, { cmd: 'G02', x: 3, y: 0, z: 1, r: 1 }) === null, 'impossible arc accepted');

  // collisions: a refused move leaves the tool outside the metal
  load(0);
  lathe.toolZ = 7.5; lathe.toolX = 2; lathe.move(0, -.6);
  check(Math.abs(lathe.toolX - 1.4) < 1e-6, 'plunge');
  lathe.reset(); lathe.toolZ = 8.4; lathe.toolX = 1; check(!lathe.move(-1, 0) && lathe.toolZ > 8.3, 'over-deep cut went in');
  lathe.reset(); lathe.toolZ = 1; lathe.toolX = lathe.chuckEnv() + .3; check(lathe.move(-2, 0) && !lathe.move(0, -1) && lathe.toolX > lathe.chuckEnv() - 1e-6, "chuck not solid");
  lathe.reset(); lathe.rpm = 0; lathe.toolZ = 4; check(!lathe.move(0, -1) && lathe.toolX > 1.499 && lathe.crashes === 1, 'stopped spindle cut');
  lathe.rpm = 300; lathe.reset(); lathe.selectTool('knurl'); lathe.toolZ = 4; lathe.move(0, -.53);
  lathe.rpm = 0; lathe.crashed = false; lathe.crashes = 0;
  check(lathe.move(0, .6) && !lathe.crashes, 'pressed knurl wheel cannot be pulled out');
  lathe.rpm = 800; lathe.reset(); lathe.selectTool('rough');
  lathe.toolZ = .5; lathe.toolX = 1.6; lathe.startFeed(.4); for (let n = 0; n < 400 && lathe.feed; n++) lathe.step(.05);
  check(!lathe.crashes, 'default feed stop crashes into the chuck');
  // every tool turned both ways cuts to its outline and never goes below the X reading
  for (const key of ['rough', 'finish', 'groove', 'flat', 'angled', 'round', 'vee']) {
    for (const angle of [-45, 0, 30]) {
      lathe.rpm = 800; lathe.reset(); lathe.toolZ = 5; lathe.selectTool(key); lathe.setAngle(angle);
      lathe.move(0, -.6);
      const low = Math.min(...lathe.radii);
      check(!lathe.crashes && Math.abs(low - 1.4) < .002, `${key} at ${angle}: cut to ${low.toFixed(3)}, crashes ${lathe.crashes}`);
      lathe.move(0, .6);
    }
    lathe.setAngle(0);
  }
  lathe.reset(); lathe.selectTool('rough'); lathe.toolZ = 2; lathe.toolX = 1.7; lathe.setAngle(-45); lathe.move(-3, 0);
  check(lathe.crashes === 1 && lathe.toolZ > .2, 'turned holder passes through the chuck');
  lathe.reset(); lathe.setAngle(0); lathe.selectTool('knurl');
  check(!lathe.setAngle(15) && lathe.angle === 0, 'knurl holder turned');
  // every lathe tool in every size builds a model; the turned tools also cut a shallow pass to their size without a crash
  for (const key of Object.keys(LATHE_TOOLS)) {
    const was = sizeOf('lathe', key); // every size is put back: the order checks below cut with the defaults
    for (const id of sizeIds('lathe', key)) {
      const def = toolAt('lathe', key, id), model = buildLatheTool(key, def);
      check(model.children.length > 0 && def.width > 0 && def.reach > 0 && def.block > 0, `lathe ${key} ${id}: no model or bad size`);
      if (def.kind) continue; // drill and boring cut on the axis, checked by their own tests
      lathe.rpm = 800; lathe.reset(); lathe.selectTool(key);
      const depth = Math.min(.1, def.maxDoc * .9);
      check(lathe.selectSize(key, id), `lathe ${key} ${id}: size refused`);
      lathe.toolZ = 5; lathe.toolX = BAR_R; lathe.move(0, -depth); // from the surface: the park spot is well clear of it
      const low = Math.min(...lathe.radii);
      check(!lathe.crashes && Math.abs(low - (BAR_R - depth)) < .002, `lathe ${key} ${id}: cut to ${low.toFixed(3)}, crashes ${lathe.crashes}`);
      lathe.reset(); lathe.selectTool('rough');
    }
    if (was !== undefined) lathe.selectSize(key, was);
  }
  for (const key of ['rough', 'finish', 'groove', 'flat', 'angled', 'round', 'vee']) {
    for (const angle of [-45, 0, 30]) {
      lathe.rpm = 800; lathe.reset(); lathe.toolZ = 4; lathe.selectTool(key); lathe.setAngle(angle);
      lathe.toolZ = 2; lathe.toolX = 1.6; lathe.startFeed(.4);
      for (let n = 0; n < 2000 && lathe.feed; n++) lathe.step(.05); // the bigger chuck stops the feed further off
      check(!lathe.crashes && !lathe.feed, `${key} at ${angle}: feed stop hits the chuck`);
    }
    lathe.reset(); lathe.setAngle(0);
  }
  // the load lights: a shallow pass stays low, a full-depth pass runs them near the limit
  lathe.rpm = 800; lathe.reset(); lathe.selectTool('rough');
  const peak = x => { lathe.reset(); lathe.strain = 0; lathe.toolZ = 8.6; lathe.toolX = x; lathe.move(-2, 0); return lathe.strain; };
  const light = peak(1.4), heavy = peak(1.06);
  check(light > .1 && light < .4 && heavy > .85 && heavy <= 1.1, `load lights: ${light.toFixed(2)} light, ${heavy.toFixed(2)} heavy`);
  for (const [k, t] of Object.entries(LATHE_TOOLS)) check(t.rpm <= t.maxRpm, `${k}: picks a speed above its own limit`);
  lathe.rpm = 800; lathe.reset(); lathe.selectTool('rough');
  // signed volume is positive only when every face points outwards; an inside-out bar looks see-through
  const geo = lathe.partGeometry(), p = geo.attributes.position, ix = geo.index.array;
  let volume = 0;
  for (let i = 0; i < ix.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => [p.getX(ix[i + k]), p.getY(ix[i + k]), p.getZ(ix[i + k])]);
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  geo.dispose();
  // knurling must reach the exported mesh as grooves in the surface
  lathe.knurl.fill(1, 200, 450);
  const k = lathe.partGeometry(), q = k.attributes.position;
  let low = 9, high = 0;
  for (let i = 0; i < q.count; i++) {
    if (q.getY(i) < 2.1 || q.getY(i) > 4.4) continue;
    const r = Math.hypot(q.getX(i), q.getZ(i));
    low = Math.min(low, r); high = Math.max(high, r);
  }
  check(high - low > .02 && high <= BAR_R + 1e-4, `knurl missing from export: ${low.toFixed(3)} to ${high.toFixed(3)}`);
  k.dispose(); lathe.knurl.fill(0);
  // ---- knurl designs and pitches: knurl designs block ----
  {
    // press a knurl of this look and pitch at toolZ 4; returns the knurled slices
    const knurlWith = (design, pitch) => {
      lathe.reset(); lathe.rpm = 300; lathe.setKnurl(design, pitch); lathe.selectTool('knurl'); lathe.toolZ = 4; lathe.move(0, -.53);
      const idx = [...lathe.knurl.keys()].filter(i => lathe.knurl[i]);
      return { lo: idx[0], hi: idx[idx.length - 1], n: idx.length };
    };
    // the export's radii over the knurled length, as text (equal text = equal surface)
    const surface = ({ lo, hi }) => {
      const g = lathe.partGeometry(), p = g.attributes.position, z0 = lo * DZ, z1 = (hi + 1) * DZ, out = [];
      let low = 9, high = 0;
      for (let i = 0; i < p.count; i++) {
        if (p.getY(i) < z0 || p.getY(i) > z1) continue;
        const r = Math.hypot(p.getX(i), p.getZ(i));
        out.push(r.toFixed(4)); low = Math.min(low, r); high = Math.max(high, r);
      }
      const tris = g.index.count / 3;
      g.dispose();
      return { sig: out.join(','), depth: high - low, tris };
    };
    const looks = DATA.machines.lathe.knurl.designs.map(d => d.id);
    const made = looks.map(d => { const k = knurlWith(d, 2); return k.n ? surface(k) : { sig: '', depth: 0, tris: 0 }; });
    check(made.every(m => m.depth > .02), `a knurl look exports no teeth: ${made.map(m => m.depth.toFixed(3)).join(' ')}`);
    check(new Set(made.map(m => m.sig)).size === looks.length, 'two knurl looks export the same surface');
    const fine = knurlWith('diamond', .8), fineS = surface(fine), coarseS = surface(knurlWith('diamond', 2));
    check(fineS.depth > .02 && fineS.sig !== coarseS.sig && fineS.tris > coarseS.tris, `0.8 mm pitch: depth ${fineS.depth.toFixed(3)}, triangles ${fineS.tris} against ${coarseS.tris}`);
    // a knurl order counts slices, whatever the look: full knurl passes, half a knurl does not
    const k = knurlWith('straight', .8);
    lathe.targetRadii.set(lathe.radii);
    const f = { type: 'knurl', z0: k.lo * DZ + 1e-4, z1: (k.hi + 1) * DZ - 1e-4 };
    check(lathe.has(f), 'a straight 0.8 mm knurl does not score the order');
    lathe.knurl.fill(0, Math.floor((k.lo + k.hi) / 2), k.hi + 1);
    check(!lathe.has(f), 'half a knurl scores the order');
    // the interface: both ids checked, nothing changes on a bad one
    lathe.reset(); lathe.setKnurl('diamond', 2);
    check(!lathe.setKnurl('wavy', 2) && lathe.knurlDesign === 'diamond' && !lathe.setKnurl('diamond', 1) && lathe.knurlPitch === 2, 'unknown knurl look or pitch accepted');
    check(lathe.setKnurl('left', 1.2) && lathe.knurlDesign === 'left' && lathe.knurlPitch === 1.2, 'knurl look not set');
    lathe.setKnurl('diamond', 2); lathe.reset();
  }
  // ---- end of knurl designs block ----
  check(Math.abs(volume / (Math.PI * BAR_R ** 2 * LEN) - 1) < .01, `bar faces inwards, volume ${volume.toFixed(2)}`);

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
      // turn it for real with the groove tool, through move() so that every collision rule applies
      lathe.reset();
      lathe.coolant = true;
      check(lathe.selectTool('groove'), `${level.id}: tool change refused`);
      for (let pass = BAR_R; pass > .25; pass -= .3) {
        target.forEach((_, i) => {
          const z = Math.max(.05, (i + .5) * LEN / SLICES); // the holder cannot go closer to the jaws
          // the tool is wider than a slice, so plunge only as deep as the biggest radius under it allows
          let r = 0;
          const c = Math.floor(z * SLICES / LEN);
          for (let k = Math.max(0, c - 10); k <= Math.min(SLICES - 1, c + 10); k++) r = Math.max(r, target[k]);
          const x = Math.max(r, pass - .3);
          if (x >= pass) return;
          lathe.toolZ = z; lathe.toolX = 2; lathe.heat = 0;
          lathe.move(0, x - 2);
        });
      }
      // add the features the level asks for
      for (const f of level.features ?? []) {
        check(!lathe.has(f), `${level.id}: has ${f.type} before making it`);
        if (f.type === 'knurl') {
          lathe.toolX = 2; lathe.selectTool('knurl'); lathe.rpm = 300;
          const r = target[Math.round((f.z0 + f.z1) / 2 * SLICES / LEN)];
          lathe.toolZ = f.z0 + .4; lathe.move(0, r - 2); lathe.move(f.z1 - f.z0 - .8, 0);
          lathe.move(0, 2 - r);
        } else {
          lathe.toolX = 2; lathe.toolZ = 8.3; lathe.selectTool('thread'); lathe.rpm = 300;
          lathe.stopZ = f.z0 - .05;
          lathe.startThread(f.pitch);
          for (let n = 0; n < 5000 && lathe.cycle; n++) lathe.step(.05);
        }
        check(lathe.has(f), `${level.id}: ${f.type} not made`);
        lathe.rpm = 800;
      }
      // the bushing: drill from the free end with the 12 mm drill, back out, then bore to size; all through move()
      if (level.bore) {
        const z0 = level.bore.z0, half = LATHE_TOOLS.boring.width * K / 2;
        lathe.toolX = 2; lathe.selectTool('drill'); lathe.rpm = 300;
        check(!lathe.center, `${level.id}: the drill did not back the tailstock centre off`);
        for (let k = 0; k < 400 && lathe.toolZ > z0 + 1e-6; k++) lathe.move(-Math.min(.05, lathe.toolZ - z0), 0);
        check(lathe.toolZ <= z0 + 1e-6 && !lathe.crashes, `${level.id}: drill stopped at Z ${lathe.toolZ}, crashes ${lathe.crashes}`);
        check(!evaluate(level, lathe.radii, target, { bore: lathe.bore, targetBore: lathe.targetBore }).pass, `${level.id}: a drilled bore alone passes`);
        lathe.move(LEN + .3 - lathe.toolZ, 0); // out of the hole, past the free end
        lathe.toolX = 2; lathe.selectTool('boring'); lathe.rpm = 400;
        lathe.move(0, .65 - lathe.toolX);      // beyond the free end: nothing to hit yet
        lathe.move(z0 + half + .01 - lathe.toolZ, 0);
        check(!lathe.crashes, `${level.id}: boring crashed ${lathe.crashes}`);
        lathe.move(LEN + half - lathe.toolZ, 0);
      }
      const res = evaluate(level, lathe.radii, target, { crashes: lathe.crashes, bore: lathe.bore, targetBore: lathe.targetBore });
      report.push(`${level.id} err ${res.avgErr.toFixed(4)} crashes ${lathe.crashes}`);
      check(res.pass && !lathe.crashes, `${level.id}: cannot be turned cleanly, error ${res.avgErr}, crashes ${lathe.crashes}`);
      lathe.toolX = 2; lathe.selectTool('rough'); lathe.coolant = false;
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

  // free-mode stock: any length and diameter. Big bars use bigger outlines, a slower spindle cap and a real cut.
  lathe.setStock(100, 12.5);
  check(SLICES === 10000 && lathe.radii.length === 10000 && Math.abs(K - 12.5 / 1.5) < 1e-9, 'setStock sizes');
  check(lathe.rpmCap() >= 100 && lathe.rpmCap() <= 150, `rpm cap ${lathe.rpmCap()}`);
  lathe.selectTool('rough'); lathe.reset(); lathe.rpm = lathe.rpmCap(); lathe.toolZ = 50;
  check(lathe.move(0, -.5 * K) && !lathe.crashes, 'big bar: touching the surface');
  check(lathe.move(0, -.3) && !lathe.crashes && Math.abs(lathe.radii[5000] - 12.2) < .05, `big bar: shallow cut ${lathe.radii[5000]}`);
  // off-centre and indexed stock: the grid keeps the shape; the envelope is measured from the spindle
  lathe.setStock(100, 12.5); lathe.reset(); lathe.rpm = 0;
  lathe.setOffset(100);
  check(Math.abs(lathe.offsetCm) <= Math.max(0, 16.25 - 12.5 - 1.25) + 1e-9, `offset limit ${lathe.offsetCm}`);
  lathe.reset(); lathe.setOffset(1);
  check(Math.abs(lathe.radii[5000] - 13.5) < 1e-3, `offset envelope ${lathe.radii[5000]}`);
  lathe.reset(); lathe.setOffset(1); lathe.selectTool('rough'); lathe.rpm = lathe.rpmCap(); lathe.toolZ = 50; lathe.toolX = BAR_R + .5 * K;
  check(lathe.move(0, -3) && lathe.move(0, -.3) && !lathe.crashes && Math.abs(lathe.radii[5000] - 13.37) < .05, `eccentric turn ${lathe.radii[5000]} crashes ${lathe.crashes}`);
  lathe.setOffset(0);
  check(lathe.off.e === 0 && lathe.shaped, 're-centre keeps the shape');
  lathe.reset(); lathe.rpm = 0;
  check(lathe.indexTo(60) && lathe.indexed, 'index with the spindle stopped');
  lathe.toolZ = 50; lathe.toolX = BAR_R + .5 * K;
  check(lathe.move(0, -(BAR_R + .5 * K - 11.5)) && !lathe.crashes && lathe.bar.minMax(5000)[0] < 11.6, `driven flat ${lathe.bar.minMax(5000)[0]} crashes ${lathe.crashes}`);
  // export: the grid part comes out along Y, full length, like the round bar
  const ex = lathe.partGeometry(); ex.computeBoundingBox();
  check(Math.abs(ex.boundingBox.max.y - ex.boundingBox.min.y - LEN) < .01 && Math.abs(ex.boundingBox.min.y) < .01, `grid export length ${ex.boundingBox.max.y - ex.boundingBox.min.y}`);
  lathe.reset(); lathe.rpm = 800;
  check(!lathe.indexTo(0) && !lathe.indexed, 'index refused while turning');
  // chuck: the gripped end reaches from the jaws to the bar start, and every jaw touches the bar at each size and offset
  for (const [len, r] of [[4, .75], [4, 12.5], [40, 6], [100, .75], [100, 12.5]]) {
    lathe.setStock(len, r);
    const sK = K, lim = Math.max(0, Math.min(CHUCK_OFF_R * K - BAR_R - .15 * K, .6 * BAR_R));
    for (const off of [0, .9 * lim, -.9 * lim]) {
      lathe.reset(); lathe.setOffset(off);
      const stubStart = (lathe.stub.position.x - lathe.stub.geometry.parameters.height / 2) / sK;
      check(Math.abs(stubStart + .8) < 1e-6 && Math.abs(lathe.stub.position.x / sK + .4) < 1e-6, `stub ${len}x${r} off ${off}: starts at ${stubStart}`);
      const c = lathe.barGroup.position, cy = c.y / sK, cz = c.z / sK, rd = r / sK;
      lathe.faces.forEach((f, k) => { // every jaw face touches the bar at its extreme point along the jaw
        const a = 2 * Math.PI * k / lathe.jawN;
        check(Math.abs(f - (cy * Math.cos(a) + cz * Math.sin(a) + rd)) < 1e-9, `jaw ${k} ${len}x${r} off ${off}: face ${f}`);
      });
    }
  }
  // the holder cannot pass into the jaws of a big bar either
  lathe.setStock(100, 12.5); lathe.reset(); lathe.rpm = 800; lathe.toolX = 15; lathe.toolZ = .5 * K;
  check(!lathe.move(-2 * K, 0) && lathe.crashes >= 1, 'big bar: tool went into the jaws');
  // wood stock: the speed is capped at a wood speed, the tool load and heat are far lower, and a free-mode crash does not mention pay
  const stockLoad = wood => {
    lathe.setStock(8, 1.5, { free: true, wood }); lathe.reset(); lathe.rpm = 800; lathe.strain = 0; lathe.heat = 0;
    lathe.toolZ = 5; lathe.toolX = 1.7; lathe.move(0, -.3);
    return [lathe.strain, lathe.heat];
  };
  const steel = stockLoad(false), oak = stockLoad(true);
  check(oak[0] < steel[0] * .5 && oak[1] < steel[1] * .3, `wood load ${oak[0].toFixed(3)} heat ${oak[1].toFixed(3)} vs steel ${steel[0].toFixed(3)} ${steel[1].toFixed(3)}`);
  // hand tools on steel: a hard push feeds slowly instead of catching
  lathe.setStock(8, 1.5, { free: true, wood: false }); lathe.reset(); lathe.rpm = 800;
  for (const key of ['gouge', 'scraper']) {
    let tip = { z: key === 'gouge' ? 3 : 5, r: 1.65 }, caught = false;
    for (let n = 0; n < 40; n++) {
      const to = { z: tip.z, r: 1 }, res = lathe.handStroke({ mode: 'tool', tool: key, from: skipAir({ radii: lathe.radii, bore: lathe.bore, dz: DZ }, key, tip, to), to, seconds: .02 });
      caught ||= res.catch; tip = res.at;
    }
    check(!caught && tip.r < 1.5 && tip.r > 1.4, `${key} on steel: caught ${caught}, at ${tip.r.toFixed(3)}`);
  }
  lathe.setStock(8, 1.5, { free: true, wood: true }); lathe.selectTool('rough');
  check(lathe.rpmCap() === 1000, `wood rpm cap ${lathe.rpmCap()}`);
  let toast = '';
  const hooked = lathe.hooks.toast; lathe.hooks.toast = m => { toast = m; };
  lathe.reset(); lathe.crashed = false; lathe.crash('test');
  lathe.hooks.toast = hooked;
  check(!toast.includes('Pay is reduced'), `free crash says pay: ${toast}`);
  lathe.setStock(8, 1.5);
  lathe.reset(); lathe.crashed = false; toast = '';
  lathe.hooks.toast = m => { toast = m; }; lathe.crash('test'); lathe.hooks.toast = hooked;
  check(toast.includes('Pay is reduced'), `paid crash text: ${toast}`);
  check(LEN === 8 && K === 1 && SLICES === 800, 'stock restored');
  // step sizes: the Cut tab's step row (the panel's switch clicks the same buttons) starts at 1 mm and moves Z and
  // diameter by exactly the chosen size, down to 0.01 mm; a 0.01 mm diameter cut takes metal off the bar
  const stepBtn = v => [...document.querySelectorAll('#steps button')].find(b => +b.dataset.v === v);
  const jogBtn = d => document.querySelector(`[data-jog="${d}"]`);
  check(stepBtn(.1).getAttribute('aria-pressed') === 'true', 'default step is not 1 mm');
  // menu switches: role=switch with aria-checked (never aria-pressed), and the on class follows the state
  const switches = [...document.querySelectorAll('#menu [role=switch]')];
  check(switches.length === 10 && switches.every(b => !b.hasAttribute('aria-pressed') && (b.getAttribute('aria-checked') === 'true') === b.classList.contains('on')), `menu switches: ${switches.length}`);
  check(['0.01', '0.1', '1', '10'].every((t, i) => document.querySelectorAll('[data-step]')[i]?.textContent === t), 'panel step switch labels');
  // the Cut tab opens on the scroll wheels: they show, the arrow pad and step row are hidden, and the toggle offers the arrows
  check(!document.getElementById('sw').hidden && document.getElementById('pad').hidden && document.getElementById('steps').hidden && document.getElementById('hw-toggle').textContent === 'Arrows', 'cut tab does not open on the scroll wheels');
  lathe.rpm = 0; lathe.reset(); lathe.toolZ = 4; lathe.toolX = 2; // outside the bar: nothing to cut
  stepBtn(.001).click();
  let z0 = lathe.toolZ; jogBtn('1,0').click();
  check(Math.abs(lathe.toolZ - z0 - .001) < 1e-9, `0.01 mm Z step moved ${((lathe.toolZ - z0) * 10).toFixed(4)} mm`);
  let x0 = lathe.toolX; jogBtn('0,1').click();
  check(Math.abs(lathe.toolX - x0 - .0005) < 1e-9, `0.01 mm diameter step moved ${((lathe.toolX - x0) * 20).toFixed(4)} mm`);
  lathe.rpm = 800; lathe.reset(); lathe.selectTool('rough'); lathe.toolZ = 4; lathe.toolX = 1.5;
  jogBtn('0,-1').click();
  check(!lathe.crashes && Math.abs(lathe.radii[400] - 1.4995) < 2e-4, `0.01 mm diameter cut left radius ${lathe.radii[400].toFixed(5)}`);
  stepBtn(.1).click(); lathe.reset();
  // desk lathe: free stock up to 100 mm long and across uses it, one step over does not, and orders never do
  const deskLimit = machineFor({ free: {}, len: 10, r: 5 }) === 'desk' && machineFor({ free: {}, len: 10.01, r: 5 }) === 'bench'
    && machineFor({ free: {}, len: 10, r: 5.01 }) === 'bench';
  check(deskLimit, 'desk lathe limits: 100 mm long or across, inclusive');
  check(machineFor({ free: null, len: 8, r: 1.5 }) === 'bench', 'an order went to the desk lathe');
  for (const [len, r] of [[4, 5], [10, 1.5], [10, 5]]) { // both ends of the range, and 100 x 100 at the top
    lathe.setStock(len, r); const desk = createDeskLathe(lathe.group);
    desk.update(lathe.toolZ, lathe.toolX, 0, false); desk.dispose();
  }
  // diameter 0, round bar and grid bar
  for (const len of [8, 100]) {
    lathe.setStock(len, 1.5, { free: true }); lathe.selectTool('groove'); lathe.rpm = lathe.rpmCap(); lathe.coolant = true;
    lathe.toolZ = len / 2; lathe.toolX = 1.6 * K;
    while (lathe.toolX > 0 && lathe.move(0, -.1)) lathe.heat = 0;
    check(lathe.toolX === 0 && lathe.radii[Math.round(len / 2 / .01)] < 2e-4, `${len} cm bar did not cut to diameter 0`);
    check(lathe.rpm === 0, 'spindle still running after cutting to diameter 0');
    const part = lathe.partGeometry(); part.computeBoundingBox();
    check(!lathe.center && part.boundingBox.max.y < len / 2 + .5, `${len} cm bar kept the far piece: ${part.boundingBox.max.y}`);
    lathe.offcut?.computeBoundingBox();
    const cut = lathe.offcut?.boundingBox;
    check(cut && cut.min.y > len / 2 - .5 && Math.abs(cut.max.y - len) < .02 && cut.max.x > 1.4, `${len} cm bar cut-off piece: ${cut && [cut.min.y, cut.max.y, cut.max.x]}`);
  }
  lathe.coolant = false;
  // tailstock centre: over 50 cm on the bench lathe, over 5 cm on the desk lathe, never on orders
  for (const [len, r, free, want] of [[50, 1.5, true, false], [60, 12.5, true, true], [5, 1.5, true, false], [8, 1.5, true, true], [8, 1.5, false, false]]) {
    lathe.setStock(len, r, { free });
    check(lathe.center === want, `centre for ${len} cm, free ${free}`);
  }
  lathe.setStock(100, 1.5, { free: true });
  check(lathe.overlaps(lathe.shape, 100.3, .1) && !lathe.overlaps(lathe.shape, 98, 1.6), 'tool and tailstock centre collision');
  // an imported model becomes the stock: a 20 x 20 x 60 mm box along Z keeps its flats and corners
  const box = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 60));
  const model = modelStock(triangles(box, .1));
  check(Math.abs(model.length - 6) < 1e-6 && Math.abs(model.radius - Math.SQRT2) < 1e-6, `model size ${model.length} x ${model.radius}`);
  lathe.setStock(model.length, model.radius, { free: true, model });
  const [inner, outer] = lathe.bar.minMax(300);
  check(Math.abs(inner - 1) < 1e-3 && Math.abs(outer - Math.SQRT2) < 1e-3, `model section ${inner} to ${outer}`);
  lathe.bar.turn(0, 10, .5); lathe.reset();
  check(Math.abs(lathe.bar.minMax(5)[1] - Math.SQRT2) < 1e-3, 'reset did not restore the model');
  // the model's own colours: a red box stays red on screen and in the exported picture
  const red = modelStock(triangles(new THREE.Mesh(new THREE.BoxGeometry(20, 20, 60), new THREE.MeshBasicMaterial({ color: 0xff0000 })), .1));
  lathe.setStock(red.length, red.radius, { free: true, model: Object.assign(red, { own: true }) });
  const px = () => Array.from(lathe.paint.data.slice((5 * lathe.paint.cols + 300) * 4, (5 * lathe.paint.cols + 300) * 4 + 3));
  check(red.coloured && !model.coloured && px().join() === '255,0,0', `model colour ${lathe.paint && px()}`);
  const baked = bakePaint(lathe.partGeometry(), lathe.paint);
  check(baked.canvas.getContext('2d').getImageData(300, 100, 1, 1).data[0] === 255 && baked.geometry.attributes.uv.count === baked.geometry.attributes.position.count, 'painted export');
  // chucking: the centring maths, Done gating, the 3- and 4-jaw chucks, a chucked offset kept by reset, and parting with an offset
  for (let i = 0; i < 200; i++) {
    const e0 = randomRunout();
    const a = centredClamp(4, e0), ax = axis4(e0, a);
    check(Math.hypot(...ax) < 1e-9 && tightAll(a) && a.every(v => v <= 1), `4-jaw centring off by ${ax}`);
    check(Math.hypot(...axis3(e0, 1)) < SNAP, `3-jaw residual ${axis3(e0, 1)}`);
  }
  check(!tightAll([.4, 1, 1, 1]) && tightAll([.5, .5, .5, .5]), 'Done gating: tight');
  check(Math.abs(axis4([.01, 0], [0, 0, 0, 0])[0] - .01) < 1e-12, 'loose jaws keep the runout');
  lathe.setStock(8, 1.5, { free: true }); lathe.setChuck(4);
  check(lathe.jawN === 4 && lathe.faces.length === 4, 'four jaws');
  lathe.showClamp(.02, -.01, [1, 1, 1, 1]);
  check(Math.abs(lathe.faces[0] - (BAR_R + .02)) < 1e-9 && Math.abs(lathe.faces[2] - (BAR_R - .02)) < 1e-9, `4-jaw faces ${lathe.faces}`);
  lathe.setChuck(3); check(lathe.jawN === 3 && lathe.faces.length === 3, 'three jaws');
  // a chucked offset in any direction: reset keeps it and the panel OFFSET row slides along it
  lathe.setStock(8, 1.5, { free: true }); lathe.chuckAxis = [.03, -.02]; lathe.reset();
  const e2 = Math.hypot(.03, -.02);
  check(Math.abs(lathe.barGroup.position.y - .03) < 1e-12 && Math.abs(lathe.barGroup.position.z + .02) < 1e-12 && lathe.bar, `chucked axis ${lathe.barGroup.position.y},${lathe.barGroup.position.z}`);
  lathe.reset(); check(Math.abs(lathe.off.e - e2) < 1e-12, 'reset dropped the chucked offset');
  lathe.setOffset(.01);
  check(Math.abs(lathe.barGroup.position.y / lathe.barGroup.position.z - .03 / -.02) < 1e-9 && Math.abs(Math.hypot(lathe.barGroup.position.y, lathe.barGroup.position.z) - .01) < 1e-12, 'panel offset left the chucked direction');
  // a centred chucked stock is round again: no grid, no offset
  lathe.setStock(8, 1.5, { free: true }); lathe.chuckAxis = [0, 0]; lathe.reset();
  check(!lathe.bar && lathe.offsetCm === 0, 'centred stock is not a grid');
  lathe.setStock(8, 1.5, { free: true }); lathe.chuckAxis = [.01, 0]; lathe.reset();
  check(lathe.chuckAxis && lathe.bar, 'offset kept');
  lathe.setStock(8, 1.5, { free: true });
  check(lathe.chuckAxis === null && lathe.jawN === 3, 'a new stock is unchucked on the 3-jaw chuck');
  // parting with a residual offset still severs the bar and drops the far piece
  for (const [len, r, e] of [[8, 1.5, .02], [100, 1.5, .02], [8, .75, .4]]) {
    lathe.setStock(len, r, { free: true }); lathe.reset(); lathe.setOffset(e);
    lathe.selectTool('groove'); lathe.rpm = lathe.rpmCap(); lathe.coolant = true;
    lathe.toolZ = len / 2; lathe.toolX = (r + .1) * (K > 1 ? K : 1);
    for (let n = 0; n < 2000 && lathe.toolX > 0 && lathe.move(0, -.1 * K); n++) lathe.heat = 0;
    check(lathe.toolX === 0 && lathe.rpm === 0, `${len} cm offset ${e}: did not part (x ${lathe.toolX})`);
    lathe.offcut?.computeBoundingBox();
    const cut = lathe.offcut?.boundingBox;
    check(cut && cut.min.y > len / 2 - .5 && Math.abs(cut.max.y - len) < .02, `${len} cm offset ${e}: cut-off piece ${cut && [cut.min.y, cut.max.y]}`);
    lathe.coolant = false;
  }
  // rectangular stock of any size: 33.3 x 21 mm, held on its flats by the 4-jaw
  const bar = rectStock(8, 3.33, 2.1);
  lathe.setStock(bar.length, bar.radius, { free: true, model: bar });
  check(lathe.jawN === 4 && Math.abs(lathe.faces[0] - 1.665 / K) < .11 && Math.abs(lathe.faces[1] - 1.05 / K) < .11, `rect jaws ${lathe.faces}`);
  const sec = lathe.bar.minMax(300);
  check(Math.abs(sec[0] - 1.05) < 1e-3 && Math.abs(sec[1] - bar.radius) < .05, `rect section ${sec}`);
  // turned round all along, the rectangular bar is a plain round bar again (knurl, thread, hand tools)
  check(/flats left/.test(lathe.notRound()) && lathe.bar, 'square bar counted as round');
  lathe.bar.turn(0, lathe.radii.length, 1);
  check(lathe.notRound() === null && !lathe.bar && !lathe.shaped && Math.abs(lathe.radii[300] - 1) < 1e-3, `turned bar not round: ${lathe.notRound()}`);
  lathe.reset();
  check(lathe.bar, 'reset did not restore the rectangular bar');
  lathe.setStock(8, 1.5); lathe.reset();
  // hand tools, sandpaper and hollow parts: the module self-checks, then the engine on a bar
  const finFails = finishSelf(), holFails = hollowSelf(), hand = handSelf();
  const holeFails = holesSelf();
  check(holeFails.ok, `holes: ${holeFails.failures.join('; ')}`);
  check(finFails.length === 0, `finish: ${finFails.join('; ')}`);
  check(holFails.length === 0, `hollow: ${holFails.join('; ')}`);
  check(hand.ok, `hand tools: ${hand.failures.join('; ')}`);
  lathe.setStock(8, 1.5, { free: true }); lathe.reset(); lathe.rpm = 800;
  const drillStock = () => ({ radii: lathe.radii, bore: lathe.bore, dz: .01 });
  for (let k = 0; k < 400 && lathe.bore[400] < .4; k++) lathe.handStroke({ mode: 'tool', tool: 'drill', from: { z: drillTip(drillStock()), r: 0 }, to: { z: 3, r: 0 }, seconds: .3 });
  check(lathe.bore[400] >= .4 && lathe.center === false, `drill from the free end: bore ${lathe.bore[400]}`);
  check(lathe.bored() && lathe.shaped, 'bored part is not marked hollow');
  check(watertight(lathe.partGeometry()), 'hollow part is not watertight');
  // sanding: the grits in order take the roughness down; a rough surface does not take a fine grit
  lathe.reset(); lathe.rpm = 800; lathe.finish.toolMarks(0, lathe.radii.length - 1, 1);
  const ruff = () => lathe.finish.average();
  lathe.handStroke({ mode: 'sand', grit: 1200, from: { z: 4, r: 0 }, to: { z: 4.4, r: 0 }, seconds: .5 });
  check(ruff() > .9, 'fine grit cut a rough surface');
  for (const g of GRITS) lathe.handStroke({ mode: 'sand', grit: g, from: { z: 0, r: 0 }, to: { z: 8, r: 0 }, seconds: 30 });
  check(ruff() < .2, `sanding through the grits left roughness ${ruff().toFixed(3)}`);
  // parting a bored bar: the cut-off falls away
  lathe.setStock(8, 1.5, { free: true }); lathe.reset(); lathe.bore.fill(.5);
  lathe.selectTool('groove'); lathe.rpm = lathe.rpmCap(); lathe.toolZ = 4; lathe.toolX = 1.6;
  for (let n = 0; n < 2000 && lathe.toolX > 0 && lathe.move(0, -.1 * K); n++) lathe.heat = 0;
  check(lathe.rpm === 0 && lathe.toolX <= .5 + 1e-6, `bored bar did not part (x ${lathe.toolX})`);
  lathe.offcut?.computeBoundingBox();
  const cutOff = lathe.offcut?.boundingBox;
  check(cutOff && cutOff.min.y > 4 - .5 && Math.abs(cutOff.max.y - 8) < .02, `bored cut-off piece ${cutOff && [cutOff.min.y, cutOff.max.y]}`);
  lathe.reset();
  check(!lathe.bored() && lathe.finish.average() > .85, 'Reset did not clear the bore and finish');
  // blue marker: ink on the bar and no cut. It changes no radius, bore or touched flag; sanding takes the ink off
  // where it removes material; undo (a snapshot) brings the ink back; an old save without ink restores clean; Reset clears it.
  lathe.setStock(8, 1.5, { free: true }); lathe.reset(); lathe.rpm = 800;
  const at = z => ({ z, r: 0 }), ink = (a, b) => { let n = 0; for (let i = Math.round(a / .01); i < Math.round(b / .01); i++) n += lathe.finish.mark[i]; return n; };
  const inkBefore = lathe.snapshot();
  lathe.handStroke({ mode: 'tool', tool: 'marker', from: at(2), to: at(5), seconds: .2 });
  check(ink(2.5, 4.5) === 200 && ink(6, 7) === 0, `marker ink: ${ink(2.5, 4.5)} of 200 slices in the band, ${ink(6, 7)} outside it`);
  check(lathe.radii.every((v, i) => v === inkBefore.radii[i]) && lathe.touched === inkBefore.touched && lathe.heat === inkBefore.heat, 'marking changed the part');
  const inked = lathe.snapshot();
  lathe.handStroke({ mode: 'sand', grit: 80, from: at(3), to: at(3.5), seconds: 5 });
  check(lathe.radii[350] < 1.5 - 1e-6 && ink(3, 3.5) === 0 && ink(2.5, 2.7) === 20, `sanding did not take the ink off where it cut (${ink(3, 3.5)}, ${ink(2.5, 2.7)})`);
  lathe.restore(inked);
  check(ink(2.5, 4.5) === 200 && lathe.radii[350] === 1.5, 'undo of the sanding did not bring the ink back');
  lathe.restore(inkBefore);
  check(ink(0, 8) === 0, 'undo of the marking left ink');
  lathe.restore(inked);
  const oldSave = { ...inked }; delete oldSave.finMark;
  lathe.restore(oldSave);
  check(ink(0, 8) === 0, 'a save without marker ink did not restore clean');
  lathe.restore(inked); lathe.reset();
  check(ink(0, 8) === 0, 'Reset did not clear the marker ink');
  // oil and wax (the hand Finish row): a stroke coats the spinning wood without cutting it, wax replaces oil, Clear takes it off,
  // undo brings it back, and steel refuses it
  lathe.setStock(8, 12, { free: true, material: 'wood', faceplate: true }); lathe.reset(); lathe.rpm = 800;
  const coatAt = (a, b) => { let n = 0; for (let i = Math.round(a / .01); i < Math.round(b / .01); i++) n += lathe.finish.coat[i] ? 1 : 0; return n; };
  const pre = lathe.snapshot();
  lathe.handStroke({ mode: 'coat', coat: 'oil', from: at(2), to: at(3), seconds: .2 });
  check(coatAt(2.1, 2.9) > 0 && coatAt(4, 5) === 0 && lathe.finish.coat[250] === 1, 'oil did not coat the spinning wood');
  check(lathe.radii.every((v, i) => v === pre.radii[i]) && lathe.touched === pre.touched, 'oiling changed the part');
  const oiled = lathe.snapshot();
  lathe.handStroke({ mode: 'coat', coat: 'wax', from: at(2), to: at(3), seconds: .2 });
  check(lathe.finish.coat[250] === 2 && coatAt(2.1, 2.9) > 0, 'wax did not replace the oil');
  lathe.handStroke({ mode: 'coat', coat: 'none', from: at(2), to: at(3), seconds: .2 });
  check(coatAt(0, 8) === 0, 'Clear did not take the oil and wax off');
  lathe.restore(oiled);
  check(lathe.finish.coat[250] === 1, 'undo of the oil did not bring it back');
  lathe.restore(pre);
  check(coatAt(0, 8) === 0, 'undo of the oiling left oil');
  lathe.setStock(8, 1.5, { free: true }); lathe.reset(); lathe.rpm = 800;
  check(lathe.handStroke({ mode: 'coat', coat: 'oil', from: at(2), to: at(3), seconds: .2 }).blocked && coatAt(0, 8) === 0, 'oil was accepted on steel');

  // steady rest (free stock): fitted where the tool is, refused on orders and on a bowl, and the tool cannot pass through its fingers
  lathe.setStock(8, 1.5, { free: true }); lathe.reset(); lathe.rpm = 800;
  lathe.toolZ = 4; lathe.toolX = BAR_R + .5 * K; lathe.crashes = 0;
  lathe.setSteady(true);
  check(lathe.steady === 4 && lathe.blocker(4, BAR_R).why === 'tool hit the steady rest', `steady rest: ${lathe.steady}, blocker ${JSON.stringify(lathe.blocker(4, BAR_R))}`);
  lathe.toolZ = 2; lathe.move(4, 0);
  check(lathe.crashes === 0 && Math.abs(lathe.toolZ - 6) < .05, 'the tool could not travel over the steady rest');
  lathe.toolZ = 4; lathe.move(0, -.8);
  check(lathe.crashes > 0 && lathe.toolX >= BAR_R + STEADY_REACH_ENGINE - .01, `the tool passed through the steady rest (x ${lathe.toolX})`);
  const steadyOn = lathe.snapshot();
  lathe.setSteady(false);
  check(lathe.steady === null && lathe.restore(steadyOn) && lathe.steady === 4, 'undo did not bring the steady rest back');
  lathe.setStock(8, 1.5, { free: false }); lathe.reset();
  lathe.setSteady(true);
  check(lathe.steady === null, 'a steady rest was fitted on an order');
  // a long round bar takes the rest; the rest never stops a drill in the bore; a 16 mm drill on a bowl parks, feeds to the floor and retracts with no crash
  lathe.setStock(30, 1.5, { free: true }); lathe.reset(); lathe.rpm = 800; lathe.setSteady(true);
  check(lathe.steady !== null, 'a 30 cm round bar would not take the steady rest');
  lathe.setSteady(false); lathe.setStock(8, 1.5, { free: true }); lathe.reset(); lathe.rpm = 800;
  lathe.toolZ = 4; lathe.toolX = BAR_R + .5 * K; lathe.setSteady(true); lathe.selectTool('drill'); lathe.toolX = 0; lathe.toolZ = 4;
  check(!/steady/.test(lathe.blocker(4, 0).why ?? ''), 'the steady rest stopped a drill in the bore');
  // with the rest fitted the offset and the index are refused, and sanding across the fingers is refused
  const offBefore = lathe.offsetCm;
  lathe.setOffset(1); check(lathe.steady !== null && lathe.offsetCm === offBefore, 'an offset was accepted with the steady rest fitted');
  check(lathe.handStroke({ mode: 'sand', grit: 120, from: { z: lathe.steady - 2 }, to: { z: lathe.steady + 2 }, seconds: .2 }).blocked === true, 'sanding swept across the steady rest was not refused');
  lathe.setSteady(false);
  lathe.setStock(8, 12, { free: true, material: 'wood', faceplate: true }); lathe.reset(); lathe.rpm = 800;
  lathe.selectTool('drill'); lathe.selectSize('drill', '16'); lathe.park(); const c16 = lathe.crashes;
  const bowlFloor = DATA.stock.bowl.floor;
  lathe.move(-(lathe.toolZ - bowlFloor) * .9, 0); lathe.move(-(lathe.toolZ - bowlFloor) + 1e-4, 0); lathe.move(20, 0);
  check(lathe.crashes === c16 && lathe.toolZ >= bowlFloor - 1e-6, `a 16 mm drill on a bowl crashed (crashes ${lathe.crashes - c16}, z ${lathe.toolZ})`);
  // a bowl blank: no tailstock, the faceplate on the spindle, the floor stops inside tools, no steady rest
  lathe.setStock(8, 12, { free: true, material: 'wood', faceplate: true }); lathe.reset();
  check(lathe.faceplate && !lathe.center && lathe.plateMesh.visible && !lathe.chuck.group.visible, 'a bowl blank is not on its faceplate with no tailstock');
  lathe.toolKey = 'drill';
  check(/bowl floor/.test(lathe.blocker(1, 0).why ?? ''), 'a drill could go into the bowl floor');
  lathe.toolKey = 'rough'; lathe.setSteady(true);
  check(lathe.steady === null, 'a steady rest was fitted on a bowl blank');
  lathe.setStock(8, 1.5, { free: true }); lathe.reset();
  check(!lathe.faceplate && lathe.plateMesh.visible === false && lathe.chuck.group.visible, 'the faceplate stayed on after a plain bar');

  // realism and the stock materials. Off: steel and wood keep today's cut (no wear, no chatter), and each material's load
  // shows in the strain. On: the edge wears with the cut, Sharpen clears it, and the worn edge comes back with Undo.
  const rs = realismSelf(DATA.materials.stock, DATA.materials.wood);
  check(rs.ok, `realism maths: ${rs.failures.join('; ')}`);
  const hw = wheelsSelf();
  check(hw.length === 0, `scroll wheel maths: ${hw.join('; ')}`);
  const cutOnce = (material, on) => {
    setRealism(on);
    lathe.setStock(8, 1.5, { free: true, material }); lathe.reset(); lathe.rpm = 800; lathe.strain = 0; lathe.heat = 0;
    lathe.toolZ = 5; lathe.toolX = 1.7; lathe.move(0, -.3);
    return lathe;
  };
  // cutOnce returns the one engine, so each result is copied before the next cut
  const pick = e => ({ material: e.material, wood: e.wood, sparks: e.sparks, wear: { ...e.wear }, ring: e.ring });
  const offSteel = pick(cutOnce('steel', false)), offWood = pick(cutOnce('wood', false));
  check(Object.keys(offSteel.wear).length === 0 && offSteel.ring === 0 && Object.keys(offWood.wear).length === 0, 'realism off: wear or chatter was recorded');
  check(offSteel.material === 'steel' && offSteel.wood === false && offSteel.sparks, 'steel stock flags changed');
  check(offWood.material === 'wood' && offWood.wood === true && !offWood.sparks, 'wood stock flags changed');
  for (const m of materialIds()) {
    const e = cutOnce(m, false);
    check(e.material === m && e.mat.label === materialFor(m).label && e.mat.color, `stock ${m} did not take its row`);
  }
  const softer = cutOnce('brass', false).strain, steelStrain = cutOnce('steel', false).strain;
  check(softer < steelStrain, `brass should load the tool less than steel: ${softer} vs ${steelStrain}`);
  const on = cutOnce('brass', true);
  const worn = wearOf(on.wear, on.toolKey);
  check(worn > 0 && worn < 1, `realism on: brass cut wore the edge ${worn}`);
  const withEdge = on.snapshot();
  check(withEdge.material === 'brass' && withEdge.wear[on.toolKey] > 0, 'snapshot lacks the material or the wear');
  sharpen(on.wear, on.toolKey);
  check(wearOf(on.wear, on.toolKey) === 0, 'Sharpen did not clear the edge');
  check(on.restore(withEdge) && wearOf(on.wear, on.toolKey) === worn, 'Undo did not bring back the worn edge');
  setRealism(false);
  lathe.reset();

  // undo and save: every engine field is saved by snapshot() or listed in ENGINE_UNSAVED with its reason (a new field
  // that is in neither fails here), and a snapshot brings a cut bar back exactly, grid included
  const engineFields = Object.keys(lathe);
  const unlisted = engineFields.filter(k => !ENGINE_SAVED.includes(k) && !Object.hasOwn(ENGINE_UNSAVED, k));
  check(unlisted.length === 0, `engine fields neither saved by snapshot() nor listed in ENGINE_UNSAVED: ${unlisted.join(', ')}`);
  const missing = ENGINE_SAVED.filter(k => !engineFields.includes(k));
  check(missing.length === 0, `ENGINE_SAVED names fields the engine lacks: ${missing.join(', ')}`);
  check(!ENGINE_SAVED.some(k => Object.hasOwn(ENGINE_UNSAVED, k)), 'a field is listed both as saved and as not saved');
  const histFails = historySelf();
  check(histFails.length === 0, `undo history: ${histFails.join('; ')}`);
  const partFails = partSelf({ dz: DZ, orderIds: levels.map(l => l.id), materials: materialIds() });
  check(partFails.length === 0, `saved part checks: ${partFails.join('; ')}`);
  lathe.setStock(8, 1.5, { free: true }); lathe.reset(); lathe.setAxis(.2, 0); // off-centre: a grid bar
  const saved = lathe.snapshot();
  lathe.bar.turn(100, 300, 1.2); lathe.radii[50] = .3; lathe.toolX = 1.1; lathe.toolZ = 2; lathe.touched = true; lathe.finish.outer[3] = .5;
  check(!sameSnapshot(saved, lathe.snapshot()), 'the test cut did not change the engine');
  check(lathe.restore(saved) && sameSnapshot(saved, lathe.snapshot()), 'restore did not bring back the cut grid part');
  check(!lathe.restore({ ...saved, free: false }), 'restore accepted a snapshot of another stock');
  lathe.reset();
  load(0);
  console.log(report.join('\n'));
  if (failures.length) console.error('SELF-TEST FAIL\n' + failures.join('\n'));
  else console.log('SELF-TEST PASS');
  document.title = failures.length ? 'SELF-TEST FAIL' : 'SELF-TEST PASS';
}
