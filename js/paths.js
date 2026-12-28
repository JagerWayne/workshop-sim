// Pure toolpath and heightmap maths shared by the mill engine and the level targets.
import { RES, SIZE, CELL, FLOOR } from './config.js';

// Returns { len, at(t) } for a move in G-code coordinates, or null for an impossible arc.
// G02 is clockwise seen from +Z, G03 anticlockwise; positive R picks the short arc.
export function makeMove(from, b) {
  const to = { x: b.x, y: b.y, z: b.z };
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  if (b.cmd !== 'G02' && b.cmd !== 'G03') {
    return { len: Math.hypot(dx, dy, dz), at: t => ({ x: from.x + dx * t, y: from.y + dy * t, z: from.z + dz * t }) };
  }
  const chord = Math.hypot(dx, dy), r = b.r;
  if (!(r > 0) || chord < 1e-9 || chord > 2 * r + 1e-9) return null;
  const turn = b.cmd === 'G03' ? 1 : -1;
  const h = Math.sqrt(Math.max(0, r * r - chord * chord / 4)) * turn;
  const cx = (from.x + to.x) / 2 - dy / chord * h, cy = (from.y + to.y) / 2 + dx / chord * h;
  const a0 = Math.atan2(from.y - cy, from.x - cx);
  let sweep = (Math.atan2(to.y - cy, to.x - cx) - a0) * turn;
  sweep = ((sweep % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return {
    len: Math.hypot(r * sweep, dz),
    at: t => ({ x: cx + r * Math.cos(a0 + sweep * turn * t), y: cy + r * Math.sin(a0 + sweep * turn * t), z: from.z + dz * t }),
  };
}

export const cellPos = i => -SIZE / 2 + i * CELL;

// Lowers every cell under the cutter. Returns how deep the deepest cell was cut (0 = nothing removed).
export function cutHeights(heights, x, y, z, radius) {
  const floor = Math.max(FLOOR, z);
  const lo = v => Math.max(0, Math.ceil((v - radius + SIZE / 2) / CELL));
  const hi = v => Math.min(RES - 1, Math.floor((v + radius + SIZE / 2) / CELL));
  let depth = 0;
  for (let j = lo(y); j <= hi(y); j++) for (let i = lo(x); i <= hi(x); i++) {
    const k = j * RES + i;
    if (heights[k] <= floor + 1e-6 || Math.hypot(cellPos(i) - x, cellPos(j) - y) > radius + 1e-6) continue;
    depth = Math.max(depth, heights[k] - floor);
    heights[k] = floor;
  }
  return depth;
}
