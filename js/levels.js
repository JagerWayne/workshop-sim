// Loads data/levels.json, validates it, and builds targets and presets from the data.
import { LEN, SLICES, BAR_R, MIN_R, SIZE, RES, TOP, SAFE, FLOOR, MILL_TOOLS, PITCHES } from './config.js';
import { WALL_MIN } from './handtools.js';
import { makeMove, cutHeights } from './paths.js';
import { DATA } from './data.js';

export async function loadLevels() {
  const { levels, machines = {} } = structuredClone(DATA.levels); // checked by data.js; copied because enabled is written below
  if (!levels?.length) throw new Error('levels.json: no levels');
  levels.forEach(validate);
  levels.forEach(l => { l.enabled = machines[l.machine] !== false; });
  return levels;
}

function validate(l) {
  const need = (ok, msg) => { if (!ok) throw new Error(`levels.json ${l.id}: ${msg}`); };
  need(l.id && l.name && l.tolerance > 0 && l.payout > 0, 'needs id, name, tolerance, payout');
  if (l.machine === 'lathe') {
    let z = 0;
    for (const s of l.profile) {
      need(Math.abs(s.z0 - z) < 1e-9 && s.z1 > s.z0, `profile gap or overlap at z=${z}`);
      need([s.r0, s.r1].every(r => r >= MIN_R && r <= BAR_R), 'radius out of range');
      z = s.z1;
    }
    need(Math.abs(z - LEN) < 1e-9, `profile must end at z=${LEN}`);
    for (const f of l.features ?? []) need(f.z0 >= 0 && f.z1 > f.z0 && f.z1 <= LEN && (f.type === 'knurl' || f.type === 'thread' && PITCHES.includes(f.pitch)), 'bad feature');
    if (l.bore) {
      need(l.bore.z0 >= 0 && l.bore.z0 < LEN && l.bore.r > 0, 'bore needs z0 from 0 to the bar length, and r above 0');
      const wall = Math.min(...l.profile.filter(s => s.z1 > l.bore.z0).flatMap(s => [s.r0, s.r1]));
      need(l.bore.r + WALL_MIN <= wall + 1e-9, `bore radius ${l.bore.r} leaves a wall thinner than ${WALL_MIN}`);
    }
    return;
  }
  need(l.machine === 'mill' && l.ops?.length, 'needs machine "lathe" or "mill" with ops');
  const half = SIZE / 2;
  for (const op of l.ops) {
    const tool = MILL_TOOLS[op.tool];
    need(tool && op.z >= FLOOR && op.z < TOP && op.path?.length > 1, 'bad op');
    need(TOP - op.z <= tool.maxDoc + 1e-9, `${op.tool} cannot cut ${(TOP - op.z).toFixed(2)} deep`);
    need(op.path.every(p => Math.abs(p.x) <= half && Math.abs(p.y) <= half), 'point outside the stock');
  }
  need(presetFor(l).every((b, i, all) => !b.r || makeMove(all[i - 1], b)), 'impossible arc');
}

// One G-code program per mill level: the single source for the target, the preset and the blueprint.
export function presetFor(level, ops = level.ops) {
  const out = [];
  for (const { tool, z, path } of ops) {
    const [start, ...rest] = path, end = path.at(-1);
    out.push({ cmd: tool }, { cmd: 'M03' }, { cmd: 'G00', x: start.x, y: start.y, z: SAFE }, { cmd: 'G01', x: start.x, y: start.y, z });
    for (const p of rest) out.push(p.r ? { cmd: p.cw ? 'G02' : 'G03', x: p.x, y: p.y, z, r: p.r } : { cmd: 'G01', x: p.x, y: p.y, z });
    out.push({ cmd: 'G00', x: end.x, y: end.y, z: SAFE });
  }
  out.push({ cmd: 'M05' });
  return out;
}

export function millTarget(level, ops = level.ops) {
  const heights = new Float32Array(RES * RES).fill(TOP);
  let pos = { x: 0, y: 0, z: SAFE }, radius = 0;
  for (const b of presetFor(level, ops)) {
    if (b.cmd[0] === 'T') radius = MILL_TOOLS[b.cmd].r;
    if (b.x === undefined) continue;
    const move = makeMove(pos, b), n = Math.max(1, Math.ceil(move.len / .02));
    for (let s = 1; s <= n; s++) {
      const p = move.at(s / n);
      if (p.z < TOP) cutHeights(heights, p.x, p.y, p.z, radius);
    }
    pos = move.at(1);
  }
  return heights;
}

export function radiusAt(level, z) {
  const s = level.profile.find(seg => z <= seg.z1) ?? level.profile.at(-1);
  let t = (z - s.z0) / (s.z1 - s.z0);
  // "round" = quarter-circle shoulder bulging outward; otherwise a straight line (step or taper)
  if (s.curve === 'round') t = s.r1 < s.r0 ? 1 - Math.sqrt(1 - t * t) : Math.sqrt(1 - (1 - t) ** 2);
  return s.r0 + (s.r1 - s.r0) * t;
}
export const latheTarget = level => Float32Array.from({ length: SLICES }, (_, i) => radiusAt(level, (i + .5) * LEN / SLICES));
// the inside radius wanted per slice (cm): the bore runs from bore.z0 to the free end; 0 where there is no hole
export const latheBoreTarget = level => Float32Array.from({ length: SLICES }, (_, i) => (level.bore && (i + .5) * LEN / SLICES >= level.bore.z0 ? level.bore.r : 0));
