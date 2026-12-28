// Builds the SVG drawing for a level. Numbers only come from validated level data.
import { LEN, SLICES, SIZE, TOP, MILL_TOOLS } from './config.js';
import { radiusAt, presetFor } from './levels.js';
import { makeMove } from './paths.js';

const S = 60;

function lathe(level) {
  const pts = [];
  for (const seg of level.profile) {
    const n = seg.curve ? 16 : 1;
    for (let i = 0; i <= n; i++) {
      const z = seg.z0 + (seg.z1 - seg.z0) * i / n;
      // radiusAt picks the earlier segment at a boundary, so ends use the segment's own radius
      pts.push([z, i === 0 ? seg.r0 : i === n ? seg.r1 : radiusAt(level, z)]);
    }
  }
  const side = sign => pts.map(([z, r]) => `${(z * S).toFixed(1)},${(-sign * r * S).toFixed(1)}`);
  const labels = level.profile.map(s => {
    const mid = (s.z0 + s.z1) / 2 * S, dia = s.r0 === s.r1 ? `Ø${(s.r0 * 2).toFixed(2)}` : `Ø${(s.r0 * 2).toFixed(2)}→${(s.r1 * 2).toFixed(2)}${s.curve ? ' R' : ''}`;
    return `<text x="${mid}" y="${-Math.max(s.r0, s.r1) * S - 8}">${dia}</text><text x="${mid}" y="115">${+(s.z1 - s.z0).toFixed(2)}</text>`;
  }).join('');
  return `<svg viewBox="-20 -120 520 250" fill="#e2e8f0" font-size="11" text-anchor="middle">
    <polygon points="${[...side(1), ...side(-1).reverse()].join(' ')}" fill="#38bdf822" stroke="#7dd3fc" stroke-width="2"/>
    <line x1="-15" x2="${LEN * S + 15}" stroke="#fbbf24" stroke-dasharray="10 4"/>${labels}</svg>`;
}

function mill(level) {
  // +Y is up on the drawing, matching the 3D view. Deeper floors are drawn darker and later.
  const cuts = [...level.ops].sort((a, b) => b.z - a.z).map(op => {
    let pos = null;
    const pts = [];
    for (const b of presetFor(level, [op])) {
      if (b.x === undefined) continue;
      if (b.cmd === 'G00') { pos ??= b; continue; }
      const move = makeMove(pos, b);
      for (let i = 0; i <= 24; i++) { const p = move.at(i / 24); pts.push(`${(p.x * S).toFixed(1)},${(-p.y * S).toFixed(1)}`); }
      pos = move.at(1);
    }
    const shade = Math.round(65 - (TOP - op.z) * 40);
    return `<polyline points="${pts.join(' ')}" fill="none" stroke="hsl(204 70% ${shade}%)" stroke-width="${2 * MILL_TOOLS[op.tool].r * S}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }).join('');
  const notes = [...new Set(level.ops.map(o => `${o.tool}: floor Z${o.z} (depth ${(TOP - o.z).toFixed(2)})`))];
  const half = SIZE / 2 * S;
  const points = level.ops.flatMap(o => o.path).map(p => `(${p.x}, ${p.y}${p.r ? `, R${p.r} ${p.cw ? 'CW' : 'CCW'}` : ''})`);
  return `<svg viewBox="-200 -200 400 ${420 + notes.length * 18}" fill="#e2e8f0" font-size="12" text-anchor="middle">
    <rect x="${-half}" y="${-half}" width="${2 * half}" height="${2 * half}" fill="#38bdf822" stroke="#7dd3fc"/>${cuts}
    <text y="-186">${SIZE} × ${SIZE}, top Z${TOP}, X right, Y up</text>
    ${notes.map((n, i) => `<text y="${200 + i * 18}">${n}</text>`).join('')}</svg>
    <details><summary>Path points (X, Y)</summary><p>${[...new Set(points)].join(' ')}</p></details>`;
}

export const blueprintSVG = level => level.machine === 'lathe' ? lathe(level) : mill(level);
