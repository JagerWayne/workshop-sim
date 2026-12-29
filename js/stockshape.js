// Bar stock as a polar grid of radii about the bar's own axis, one row per slice. Pure: no scene access.
//
// createStock({ length, slices, radius, angles = 120 }) -> stock
//   length, radius: caller's units (the game uses cm). Slice i spans [i, i+1) * length / slices along the bar.
//   angles: polar samples per slice; a multiple of 24 so 15-degree flats and 30-degree corners land exactly on samples.
//   Angles are radians, measured in the section from +Y toward +Z. Geometry axis is +X, starting at 0 (the chuck end).
//
// spindle = { e, dir }: the spindle axis sits at distance e from the bar axis, in direction dir (radians, bar frame).
//   Default {} is concentric.
//
// stock.turn(a, b, x, spindle)        keep only material inside radius x about the spindle axis, slices [a, b). Needs x > e.
// stock.flat(a, b, d, phi, spindle)   keep only the side of the plane at distance d from the spindle axis, normal at angle phi.
//                                     The plane must lie beyond the bar axis (d + e*cos(dir - phi) > 0).
// stock.reach(spindle, a, b)          largest distance from the spindle axis to any material in [a, b): what the tool touches.
// stock.minMax(i)                     [min, max] radius of slice i about the bar axis.
// stock.reset(radius)                 back to a round bar.
// stock.geometry()                    watertight, outward-facing BufferGeometry (end caps included). Rebuilds only
//                                     the chunks touched since the last call. Export a clone: exporters scale it in place.
//
// A slice is a number while it is round about the bar axis, otherwise a Float32Array(angles). Ops never mutate arrays,
// so slices can share them.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const NCH = 256; // slices per geometry chunk

export function createStock({ length, slices, radius, angles = 120 }) {
  if (!Number.isInteger(slices) || slices < 1) throw new RangeError('slices must be a positive integer');
  if (!Number.isInteger(angles) || angles % 24) throw new RangeError('angles must be a multiple of 24');
  const n = slices, N = angles, DZ = length / n;
  const cosT = Float64Array.from({ length: N }, (_, k) => Math.cos(TAU * k / N));
  const sinT = Float64Array.from({ length: N }, (_, k) => Math.sin(TAU * k / N));
  const S = new Array(n).fill(radius);
  const nChunks = Math.ceil(n / NCH);
  const dirty = new Uint8Array(nChunks).fill(1);
  const chunks = new Array(nChunks);
  let geo = null, memo = {};

  const at = (d, k) => (typeof d === 'number' ? d : d[k]);
  const same = (p, q) => {
    if (typeof p === 'number' || typeof q === 'number') return p === q;
    for (let k = 0; k < N; k++) if (p[k] !== q[k]) return false;
    return true;
  };
  const jump = (p, q) => {
    if (typeof p === 'number' && typeof q === 'number') return Math.abs(p - q);
    let m = 0;
    for (let k = 0; k < N; k++) m = Math.max(m, Math.abs(at(p, k) - at(q, k)));
    return m;
  };
  // a drop of more than two slices is a shoulder: split into two rings so its edges stay sharp
  const hard = b => jump(S[b - 1], S[b]) > 2 * DZ;
  // boundary b sits between slices b-1 and b; a run of identical slices needs only its two ends
  const emitted = b => b % NCH === 0 || hard(b) || !same(S[b - 1], S[b]) || !same(S[b], S[Math.min(b + 1, n - 1)]);

  // Rings are [boundary, radii, quadsToNext]. Seams at multiples of NCH are always emitted, so neighbouring chunks
  // share ring positions exactly and welding them closes the mesh.
  function buildChunk(c) {
    const s0 = c * NCH, s1 = Math.min(n, s0 + NCH);
    const R = [];
    const ring = (b, d, link) => R.push([b, d, link]);
    for (let b = s0; b < s1; b++) {
      if (b === 0) { ring(0, S[0], false); ring(0, S[0], true); continue; } // cap rim, then side
      if (b !== s0 && !emitted(b)) continue;
      if (hard(b)) { ring(b, S[b - 1], false); ring(b, S[b - 1], true); ring(b, S[b], false); ring(b, S[b], true); }
      else ring(b, S[b], true);
    }
    if (s1 < n) { if (hard(s1)) ring(s1, S[s1 - 1], false); else ring(s1, S[s1], false); }
    else { ring(n, S[n - 1], false); ring(n, S[n - 1], false); }

    const m = R.length, hasStart = s0 === 0 ? 1 : 0, hasEnd = s1 === n ? 1 : 0;
    const cStart = m * N, cEnd = cStart + hasStart;
    const pos = new Float32Array((m * N + hasStart + hasEnd) * 3);
    R.forEach(([b, d], j) => {
      const x = b * DZ;
      for (let k = 0; k < N; k++) {
        const r = at(d, k);
        pos.set([x, r * cosT[k], r * sinT[k]], (j * N + k) * 3);
      }
    });
    if (hasEnd) pos.set([n * DZ, 0, 0], cEnd * 3);

    let links = 0;
    for (let j = 0; j < m - 1; j++) if (R[j][2]) links++;
    const idx = new Uint32Array((2 * N * links + (hasStart + hasEnd) * N) * 3);
    let t = 0;
    const tri = (a, b, c) => { idx[t++] = a; idx[t++] = b; idx[t++] = c; };
    for (let j = 0; j < m - 1; j++) {
      if (!R[j][2]) continue;
      for (let k = 0; k < N; k++) {
        const k1 = (k + 1) % N, a = j * N + k, b = j * N + k1, cc = (j + 1) * N + k, d = (j + 1) * N + k1;
        tri(a, b, cc); tri(b, d, cc);
      }
    }
    if (hasStart) for (let k = 0; k < N; k++) tri(cStart, (k + 1) % N, k);
    if (hasEnd) for (let k = 0; k < N; k++) tri(cEnd, (m - 1) * N + k, (m - 1) * N + (k + 1) % N);
    // normals per chunk, so a cut only pays for the chunks it touched
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    cg.setIndex(new THREE.BufferAttribute(idx, 1));
    cg.computeVertexNormals();
    return { pos, idx, nor: cg.attributes.normal.array, nv: m * N + hasStart + hasEnd };
  }

  function geometry() {
    if (!geo) geo = new THREE.BufferGeometry();
    if (dirty.some(Boolean)) {
      for (let c = 0; c < nChunks; c++) if (dirty[c]) { chunks[c] = buildChunk(c); dirty[c] = 0; }
      let nv = 0, ni = 0;
      for (const ch of chunks) { nv += ch.nv; ni += ch.idx.length; }
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint32Array(ni);
      let vo = 0, io = 0;
      for (const ch of chunks) {
        pos.set(ch.pos, vo * 3);
        nor.set(ch.nor, vo * 3);
        for (let t = 0; t < ch.idx.length; t++) idx[io + t] = ch.idx[t] + vo;
        vo += ch.nv; io += ch.idx.length;
      }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    return geo;
  }

  const mark = (a, b) => {
    for (let c = Math.floor(Math.max(0, a - 2) / NCH); c <= Math.floor(Math.min(n - 1, b + 1) / NCH); c++) dirty[c] = 1;
  };

  // Upper radius bound per angle for a turn to x about the spindle axis: the far side of the circle centred on it.
  function limitTurn(x, e, dir) {
    if (!(x > e && x > 0)) throw new RangeError('turn radius must exceed the spindle offset');
    return Float64Array.from({ length: N }, (_, k) => {
      const t = TAU * k / N - dir, s = Math.sin(t);
      return e * Math.cos(t) + Math.sqrt(x * x - e * e * s * s);
    });
  }

  function limitFlat(d, phi, e, dir) {
    const D = e * Math.cos(dir - phi) + d;
    if (!(D > 0)) throw new RangeError('flat must lie beyond the bar axis');
    return Float64Array.from({ length: N }, (_, k) => {
      const c = Math.cos(TAU * k / N - phi);
      return c > 1e-9 ? D / c : Infinity;
    });
  }

  // min(radius, limit) per angle. Copy on write; collapses back to a number when the result is round.
  function cutTo(d, L) {
    if (memo.d === d && memo.L === L) return memo.out;
    let any = false;
    for (let k = 0; k < N && !any; k++) if (L[k] < at(d, k)) any = true;
    let out = d;
    if (any) {
      const arr = new Float32Array(N);
      for (let k = 0; k < N; k++) arr[k] = Math.min(at(d, k), L[k]);
      out = arr;
      let round = true;
      for (let k = 1; k < N; k++) if (arr[k] !== arr[0]) { round = false; break; }
      if (round) out = arr[0];
    }
    memo = { d, L, out };
    return out;
  }

  function apply(a, b, L) {
    const lo = Math.max(0, a), hi = Math.min(n, b);
    for (let i = lo; i < hi; i++) S[i] = cutTo(S[i], L);
    mark(lo, hi);
  }

  return {
    turn(a, b, x, { e = 0, dir = 0 } = {}) { apply(a, b, limitTurn(x, e, dir)); },
    flat(a, b, d, phi, { e = 0, dir = 0 } = {}) { apply(a, b, limitFlat(d, phi, e, dir)); },
    reach(spindle = {}, a = 0, b = n) {
      const { e = 0, dir = 0 } = spindle, px = e * Math.cos(dir), py = e * Math.sin(dir);
      let m = 0;
      for (let i = Math.max(0, a); i < Math.min(n, b); i++) {
        const d = S[i];
        if (typeof d === 'number') m = Math.max(m, d + Math.hypot(px, py));
        else for (let k = 0; k < N; k++) m = Math.max(m, Math.hypot(d[k] * cosT[k] - px, d[k] * sinT[k] - py));
      }
      return m;
    },
    minMax(i) {
      const d = S[i];
      if (typeof d === 'number') return [d, d];
      let lo = Infinity, hi = -Infinity;
      for (let k = 0; k < N; k++) { lo = Math.min(lo, d[k]); hi = Math.max(hi, d[k]); }
      return [lo, hi];
    },
    rows() { return S.slice(); }, // the slices as they stand; they are never changed in place, so this is a full copy for undo
    load(rows) { for (let i = 0; i < n; i++) S[i] = rows[i]; memo = {}; dirty.fill(1); }, // one radius list per slice
    reset(r) { S.fill(r); memo = {}; dirty.fill(1); },
    geometry,
  };
}
