// A 3D model as lathe stock: for every slice along the spindle and every angle, the furthest surface from the axis.
// The grid keeps any outline seen from the axis; hollows and undercuts behind that surface are filled in.
import * as THREE from 'three';

export const ANGLES = 120;            // matches createStock's default
const MAX_LEN = 100, MAX_DIA = 25;    // cm, the free-stock limits
const MAX_BYTES = 40e6;               // bigger files stall a phone
const TAU = Math.PI * 2;

// Triangle corners in cm, nine numbers per triangle.
export async function readModel(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (!['stl', 'obj', 'glb', '3mf'].includes(ext)) throw new Error('Pick an STL, OBJ, GLB or 3MF file.');
  if (file.size > MAX_BYTES) throw new Error('This file is over 40 MB. Reduce the model first.');
  let root;
  if (ext === 'obj') {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
    root = new OBJLoader().parse(await file.text());
  } else {
    const data = await file.arrayBuffer();
    if (ext === 'stl') {
      const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
      root = new THREE.Mesh(new STLLoader().parse(data));
    } else if (ext === 'glb') {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      root = (await new GLTFLoader().parseAsync(data, '')).scene;
    } else {
      const { ThreeMFLoader } = await import('three/addons/loaders/3MFLoader.js');
      root = new ThreeMFLoader().parse(data);
    }
  }
  return triangles(root, ext === 'glb' ? 100 : .1); // glTF is in metres, the others in millimetres
}

export function triangles(root, toCm) {
  const out = [], v = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position, index = o.geometry.index;
    for (let i = 0, n = index ? index.count : p.count; i < n; i++) {
      v.fromBufferAttribute(p, index ? index.getX(i) : i).applyMatrix4(o.matrixWorld);
      out.push(v.x * toCm, v.y * toCm, v.z * toCm);
    }
  });
  if (!out.length) throw new Error('No solid surface found in this file.');
  return Float64Array.from(out);
}

// axis: 'auto' (the longest side), 'x', 'y' or 'z'. Returns the stock size and rows(slices): one radius list per slice.
export function modelStock(tri, { axis = 'auto', flip = false } = {}) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < tri.length; i++) { const a = i % 3; lo[a] = Math.min(lo[a], tri[i]); hi[a] = Math.max(hi[a], tri[i]); }
  const size = hi.map((v, a) => v - lo[a]);
  const a = axis === 'auto' ? size.indexOf(Math.max(...size)) : 'xyz'.indexOf(axis);
  const u = (a + 1) % 3, w = (a + 2) % 3; // cyclic, so the model is not mirrored
  const cu = (lo[u] + hi[u]) / 2, cw = (lo[w] + hi[w]) / 2;
  let far = 0;
  for (let i = 0; i < tri.length; i += 3) far = Math.max(far, Math.hypot(tri[i + u] - cu, tri[i + w] - cw));
  if (!(size[a] >= .5) || !(far >= .25)) throw new Error('The model is too small: it needs at least 5 mm of length and diameter.');
  const scale = Math.min(1, MAX_LEN / size[a], MAX_DIA / 2 / far);
  const length = Math.round(size[a] * scale * 100) / 100, radius = far * scale;

  function rows(slices) {
    const out = Array.from({ length: slices }, () => new Float32Array(ANGLES));
    const dz = length / slices, s = [0, 0, 0], pts = [];
    for (let t = 0; t < tri.length; t += 9) {
      for (let k = 0; k < 3; k++) s[k] = (flip ? hi[a] - tri[t + 3 * k + a] : tri[t + 3 * k + a] - lo[a]) * scale;
      const first = Math.max(0, Math.ceil(Math.min(...s) / dz - .5)), last = Math.min(slices - 1, Math.floor(Math.max(...s) / dz - .5));
      for (let i = first; i <= last; i++) {
        const z = (i + .5) * dz;
        pts.length = 0;
        for (let k = 0; k < 3; k++) {
          const m = (k + 1) % 3;
          if ((s[k] > z) === (s[m] > z)) continue;
          const f = (z - s[k]) / (s[m] - s[k]), at = c => tri[t + 3 * k + c] + (tri[t + 3 * m + c] - tri[t + 3 * k + c]) * f;
          pts.push((at(u) - cu) * scale, (at(w) - cw) * scale * (flip ? -1 : 1));
        }
        if (pts.length === 4) span(out[i], ...pts);
      }
    }
    return out;
  }
  return { length, radius, scale, rows };
}

// Marks the samples whose ray from the axis crosses the segment (px,py)-(qx,qy).
function span(row, px, py, qx, qy) {
  const step = TAU / ANGLES, dx = qx - px, dy = qy - py;
  let from = Math.atan2(py, px), turn = Math.atan2(qy, qx) - from;
  turn -= TAU * Math.round(turn / TAU); // the short way round
  if (turn < 0) { from += turn; turn = -turn; }
  for (let k = Math.ceil(from / step - 1e-6), end = Math.floor((from + turn) / step + 1e-6); k <= end; k++) {
    const c = Math.cos(k * step), s = Math.sin(k * step), den = c * dy - s * dx;
    if (Math.abs(den) < 1e-12) continue;
    const r = (px * dy - py * dx) / den, at = (k % ANGLES + ANGLES) % ANGLES;
    if (r > row[at]) row[at] = r;
  }
}
