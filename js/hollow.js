// Hollow turned part: per-slice outer radius and bore -> one closed mesh, same frame as lathe.js barGeo
// (axis +Y from y=0, x = r sin a, z = r cos a). Units are cm, slices are dz thick.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const HARD = .02; // cm: a step this big is a shoulder and stays sharp; smaller steps are tapers and get smooth
const SMOOTH = Math.cos(35 * Math.PI / 180); // corners bent further than this keep separate normals
const EPS = 1e-9;

const bored = (bore, i) => bore[i] > 0 ? bore[i] : 0;

// Runs of slices that form one connected piece; each run is one closed profile. Neighbours join only where
// their annuli overlap: disjoint annuli touch at a plane but are separate pieces, and a loop through them self-cuts.
function runsOf(radii, bore) {
  const has = i => radii[i] > bored(bore, i) + EPS, runs = [];
  const joined = j => has(j - 1) && has(j) && Math.max(bored(bore, j - 1), bored(bore, j)) < Math.min(radii[j - 1], radii[j]) - EPS;
  for (let i = 0; i < radii.length; i++) {
    if (!has(i)) continue;
    let j = i + 1;
    while (j < radii.length && joined(j)) j++;
    runs.push([i, j]);
    i = j - 1;
  }
  return runs;
}

// Wall knots [r, z] from slice a to b-1, bottom to top. A shoulder doubles its knot so the step stays sharp.
function wall(val, a, b, dz) {
  const out = [[val(a), a * dz]];
  for (let j = a + 1; j < b; j++) {
    const below = val(j - 1), above = val(j), z = j * dz;
    if (Math.abs(above - below) > HARD) out.push([below, z], [above, z]);
    else out.push([(below + above) / 2, z]);
  }
  out.push([val(b - 1), b * dz]);
  return out;
}

// Drops knots on a straight line between their neighbours, so a long run of equal slices is one segment.
function trim(k) {
  const out = [];
  for (const p of k) {
    const q = out[out.length - 1];
    if (q && Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) < EPS) continue;
    while (out.length >= 2) {
      const a = out[out.length - 2], b = out[out.length - 1];
      const ur = b[0] - a[0], uz = b[1] - a[1], vr = p[0] - b[0], vz = p[1] - b[1];
      const straight = Math.abs(ur * vz - uz * vr) <= 1e-9 * Math.hypot(ur, uz) * Math.hypot(vr, vz) && ur * vr + uz * vz > 0;
      if (!straight) break;
      out.pop();
    }
    out.push(p);
  }
  return out;
}

// Per run: outer wall and inner wall, both bottom to top.
function profiles(radii, bore, dz) {
  return runsOf(radii, bore).map(([a, b]) => ({
    O: trim(wall(i => radii[i], a, b, dz)),
    I: trim(wall(i => bored(bore, i), a, b, dz)),
  }));
}

// Triangles of the simple profile loop, from its own vertices only, so the cut's faces meet the wall strips
// edge for edge (splitting at another height would leave a T-junction; the wall knots are trimmed).
function earClip(poly) {
  const n = poly.length, cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let area = 0;
  for (let i = 0; i < n; i++) area += poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1];
  const idx = Array.from({ length: n }, (_, i) => i);
  if (area < 0) idx.reverse();
  const out = [];
  while (idx.length > 3) {
    const m = idx.length;
    let pick = -1;
    for (let k = 0; k < m && pick < 0; k++) {
      const a = poly[idx[(k + m - 1) % m]], b = poly[idx[k]], c = poly[idx[(k + 1) % m]];
      if (cr(a, b, c) <= 0) continue;
      let blocked = false;
      for (let q = 0; q < m && !blocked; q++) {
        if (q === k || q === (k + m - 1) % m || q === (k + 1) % m) continue;
        const p = poly[idx[q]];
        blocked = cr(a, b, p) >= -1e-12 && cr(b, c, p) >= -1e-12 && cr(c, a, p) >= -1e-12;
      }
      if (!blocked) pick = k;
    }
    if (pick < 0) pick = 0; // no free ear: only degenerate loops get here, and selfCheck flags the result
    const m1 = idx.length;
    out.push([poly[idx[(pick + m1 - 1) % m1]], poly[idx[pick]], poly[idx[(pick + 1) % m1]]]);
    idx.splice(pick, 1);
  }
  // the last triangle is not tested as an ear, so a near-collinear one may come out clockwise: normalise all
  if (idx.length === 3) out.push(idx.map(i => poly[i]));
  return out.map(t => cr(t[0], t[1], t[2]) < 0 ? [t[0], t[2], t[1]] : t);
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = a => Math.hypot(a[0], a[1], a[2]);

// Loop per run = outer up, top cap, inner down, bottom cap, so the material is always on the left of each edge.
// Each edge revolves into a strip; its outward normal is the edge's right-hand normal (dz, -dr).
// Edges on the axis have no area and are skipped, which removes the zero-area faces.
// cut > 0 removes the wedge from angle 0 to cut and closes it with the two section faces.
export function shellGeometry(radii, bore, { dz = 1, segments: S = 96, cut = 0 } = {}) {
  const rings = S + 1, ang = s => cut + (TAU - cut) * s / S;
  const sn = Float64Array.from({ length: rings }, (_, s) => Math.sin(ang(s)));
  const cs = Float64Array.from({ length: rings }, (_, s) => Math.cos(ang(s)));
  if (!cut) { sn[S] = sn[0]; cs[S] = cs[0]; } // sin(2π) is not exactly 0: the seam must close on the same vertices
  const strips = [], sections = [];
  for (const { O, I } of profiles(radii, bore, dz)) {
    const loop = O.concat(I.slice().reverse()), L = loop.length;
    const n = loop.map((p, k) => {
      const q = loop[(k + 1) % L], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l];
    });
    const startN = n.slice(), endN = n.slice();
    for (let k = 0; k < L; k++) { // smooth corners share an averaged normal; shoulders keep each edge's own
      const k2 = (k + 1) % L, a = n[k], b = n[k2];
      if (a[0] * b[0] + a[1] * b[1] <= SMOOTH) continue;
      const m = [a[0] + b[0], a[1] + b[1]], l = Math.hypot(m[0], m[1]);
      endN[k] = startN[k2] = [m[0] / l, m[1] / l];
    }
    for (let k = 0; k < L; k++) {
      const k2 = (k + 1) % L;
      if (loop[k][0] > EPS || loop[k2][0] > EPS) strips.push([loop[k], loop[k2], startN[k], endN[k]]);
    }
    if (cut > 0) {
      const tris = earClip(loop);
      for (const [s, sign] of [[0, -1], [S, 1]]) {
        // one orientation per face: a zero-area ear must stay to keep the edges matched with its neighbours
        const a = ang(s), out = [sign * Math.cos(a), 0, -sign * Math.sin(a)];
        const mapped = tris.map(tri => tri.map(([r, z]) => [r * Math.sin(a), z, r * Math.cos(a)]));
        const ref = mapped.find(P => len(cross(sub(P[1], P[0]), sub(P[2], P[0]))) > 1e-9);
        const flip = ref !== undefined && dot(cross(sub(ref[1], ref[0]), sub(ref[2], ref[0])), out) < 0;
        for (const P of mapped) sections.push({ P: flip ? [P[0], P[2], P[1]] : P, n: out });
      }
    }
  }

  const V = strips.length * 2 * rings + sections.length * 3;
  const pos = new Float32Array(V * 3), nor = new Float32Array(V * 3);
  const idx = new Uint32Array(strips.length * S * 6 + sections.length * 3);
  const put = (k, x, y, z, nx, ny, nz) => {
    const o = 3 * k;
    pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
    nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
  };
  let v = 0, t = 0;
  for (const [P, Q, nP, nQ] of strips) {
    const b = v, q = v + rings;
    for (let s = 0; s < rings; s++) {
      put(b + s, P[0] * sn[s], P[1], P[0] * cs[s], nP[0] * sn[s], nP[1], nP[0] * cs[s]);
      put(q + s, Q[0] * sn[s], Q[1], Q[0] * cs[s], nQ[0] * sn[s], nQ[1], nQ[0] * cs[s]);
    }
    for (let s = 0; s < S; s++) {
      const p0 = b + s, p3 = p0 + 1, p1 = q + s, p2 = p1 + 1;
      if (P[0] > EPS) { idx[t++] = p0; idx[t++] = p3; idx[t++] = p1; }
      if (Q[0] > EPS) { idx[t++] = p1; idx[t++] = p3; idx[t++] = p2; }
    }
    v += 2 * rings;
  }
  for (const { P, n } of sections) {
    for (const p of P) put(v++, p[0], p[1], p[2], n[0], n[1], n[2]);
    idx[t++] = v - 3; idx[t++] = v - 2; idx[t++] = v - 1;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setIndex(new THREE.BufferAttribute(idx.slice(0, t), 1));
  return geo;
}

// Thinnest wall where the part is bored. A slice whose bore reaches its radius has no wall, so it is skipped.
export function wallInfo(radii, bore) {
  let min = Infinity, at = -1;
  for (let i = 0; i < radii.length; i++) {
    const b = bored(bore, i);
    if (b <= 0 || b >= radii[i]) continue;
    if (radii[i] - b < min) { min = radii[i] - b; at = i; }
  }
  return { min, at };
}

function volumeOf(g) {
  const p = g.attributes.position.array, ix = g.index.array, P = v => [p[3 * v], p[3 * v + 1], p[3 * v + 2]];
  let vol = 0;
  for (let t = 0; t < ix.length; t += 3) vol += dot(P(ix[t]), cross(P(ix[t + 1]), P(ix[t + 2]))) / 6;
  return vol;
}

// Welded: every edge used once each way, no repeated vertices, faces agree with their normals, volume positive.
function problemOf(g) {
  const p = g.attributes.position.array, nr = g.attributes.normal.array, ix = g.index.array;
  if (!ix.length) return null;
  const id = new Map(), ids = new Uint32Array(p.length / 3);
  for (let v = 0; v < ids.length; v++) {
    const k = `${Math.round(p[3 * v] * 1e5)},${Math.round(p[3 * v + 1] * 1e5)},${Math.round(p[3 * v + 2] * 1e5)}`;
    if (!id.has(k)) id.set(k, id.size);
    ids[v] = id.get(k);
  }
  const edges = new Map();
  for (let t = 0; t < ix.length; t += 3) {
    const corners = [ix[t], ix[t + 1], ix[t + 2]], w = corners.map(c => ids[c]);
    if (w[0] === w[1] || w[1] === w[2] || w[2] === w[0]) return 'zero-area triangle (repeated vertex)';
    const P = corners.map(c => [p[3 * c], p[3 * c + 1], p[3 * c + 2]]);
    const c = cross(sub(P[1], P[0]), sub(P[2], P[0]));
    if (len(c) > 1e-6) { // slivers below float32 rounding have no reliable winding; their edges must still match
      const vn = [0, 0, 0];
      for (const cc of corners) for (let j = 0; j < 3; j++) vn[j] += nr[3 * cc + j];
      if (dot(c, vn) <= 0) return 'triangle faces inward';
    }
    for (let e = 0; e < 3; e++) {
      const key = `${w[e]},${w[(e + 1) % 3]}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  for (const [key, n] of edges) {
    const [a, b] = key.split(',').map(Number);
    if (n !== 1 || edges.get(`${b},${a}`) !== 1) return 'open or non-manifold edge';
  }
  if (volumeOf(g) <= 0) return 'negative volume (inside out)';
  return null;
}

export function selfCheck() {
  const fails = [];
  const flat = (n, v) => Array(n).fill(v);
  const at = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const cases = {
    solid: { radii: flat(20, 2), bore: flat(20, 0), dz: .5 },
    tube: { radii: flat(20, 2), bore: flat(20, 1), dz: .5 },
    cupFromTop: { radii: flat(20, 2), bore: at(20, i => i >= 8 ? 1.2 : 0), dz: .5 },
    boredBothEnds: { radii: flat(20, 2), bore: at(20, i => i < 5 || i >= 15 ? 1 : 0), dz: .5 },
    grooves: { radii: at(20, i => i >= 6 && i < 10 ? 1.5 : 2), bore: at(20, i => i >= 12 && i < 14 ? 1.4 : 1), dz: .5 },
    noMaterialSplits: { radii: flat(20, 2), bore: at(20, i => i >= 5 && i < 8 ? 2.5 : 1), dz: .5 },
    taper: { radii: at(200, i => 2 - i * .005), bore: at(200, i => 1 - i * .0025), dz: .05 },
    shoulder: { radii: at(20, i => i < 10 ? 2 : 1), bore: flat(20, .5), dz: .5 },
    disjointSteps: { radii: [1, 2, 2, 1], bore: [.5, 1.5, 1.5, .5], dz: .5 },
    empty: { radii: flat(5, 1), bore: flat(5, 1), dz: 1 },
  };
  for (const [name, c] of Object.entries(cases)) {
    for (const cut of [0, 1.2]) {
      const why = problemOf(shellGeometry(c.radii, c.bore, { dz: c.dz, segments: 24, cut }));
      if (why) fails.push(`${name} cut=${cut}: ${why}`);
    }
  }

  const N = 24, sides = N / 2 * Math.sin(TAU / N), L = 20 * .5, R2 = 4;
  const expect = [
    ['solid volume', volumeOf(shellGeometry(flat(20, 2), flat(20, 0), { dz: .5, segments: N })), sides * R2 * L],
    ['tube volume', volumeOf(shellGeometry(flat(20, 2), flat(20, 1), { dz: .5, segments: N })), sides * (R2 - 1) * L],
    ['cut solid volume', volumeOf(shellGeometry(flat(20, 2), flat(20, 0), { dz: .5, segments: N, cut: 1.2 })), N / 2 * Math.sin((TAU - 1.2) / N) * R2 * L],
  ];
  for (const [name, got, want] of expect) {
    if (Math.abs(got - want) > 1e-6 * want) fails.push(`${name}: ${got} != ${want}`);
  }

  const w = wallInfo([2, 2, 2], [1, 1.5, 2]);
  if (w.min !== .5 || w.at !== 1) fails.push(`wallInfo: ${JSON.stringify(w)}`);
  return fails;
}
