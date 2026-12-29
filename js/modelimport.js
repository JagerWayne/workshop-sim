// A 3D model as lathe stock: for every slice along the spindle and every angle, the furthest surface from the axis.
// The grid keeps any outline seen from the axis; hollows and undercuts behind that surface are filled in.
import * as THREE from 'three';
import { DATA } from './data.js';

export const ANGLES = 120;            // matches createStock's default
const MAX_LEN = DATA.stock.limits.maxLen, MAX_DIA = DATA.stock.limits.maxDia; // cm, the free-stock limits (data/stock.json)
const MAX_BYTES = DATA.stock.limits.maxFileBytes; // bigger files stall a phone
const TAU = Math.PI * 2;

// Triangle corners in cm, nine numbers per triangle.
export async function readModel(files) {
  const extOf = f => f.name.split('.').pop().toLowerCase();
  const file = files.find(f => ['stl', 'obj', 'glb', '3mf'].includes(extOf(f)));
  if (!file) throw new Error('Pick an STL, OBJ, GLB or 3MF file.');
  const ext = extOf(file);
  if (file.size > MAX_BYTES) throw new Error('This file is over 40 MB. Reduce the model first.');
  let root;
  if (ext === 'obj') {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
    const obj = new OBJLoader(), mtl = files.find(f => extOf(f) === 'mtl');
    if (mtl) { // the .mtl names its pictures; hand it the picked files in their place
      const { MTLLoader } = await import('three/addons/loaders/MTLLoader.js');
      const urls = new Map(files.map(f => [f.name, URL.createObjectURL(f)]));
      const manager = new THREE.LoadingManager();
      manager.setURLModifier(u => urls.get(decodeURIComponent(u.split(/[\\/]/).pop())) ?? u);
      const materials = new MTLLoader(manager).parse(await mtl.text(), '');
      materials.preload();
      obj.setMaterials(materials);
    }
    root = obj.parse(await file.text());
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
  await picturesLoaded(root);
  return triangles(root, ext === 'glb' ? 100 : .1); // glTF is in metres, the others in millimetres
}

// 3MF and OBJ textures arrive after parse() returns; wait a few seconds for them, then go without.
async function picturesLoaded(root) {
  const maps = [];
  root.traverse(o => { if (o.isMesh) for (const m of [o.material].flat()) if (m?.map) maps.push(m.map); });
  for (let i = 0; i < 100 && maps.some(m => !m.image || m.image.complete === false); i++) await new Promise(r => setTimeout(r, 50));
}

function pixels(map) {
  const img = map.image;
  if (!img?.width) return null;
  const k = Math.min(1, 1024 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, c.width, c.height);
  return { data: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height, flip: map.flipY };
}

// Nine numbers per triangle. .paint, when the file has colours: r, g, b (linear), u, v per corner and a picture per triangle.
export function triangles(root, toCm) {
  const out = [], corner = [], picture = [], pictures = [], seen = new Map(), v = new THREE.Vector3();
  let coloured = false;
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry, p = g.attributes.position, index = g.index, col = g.attributes.color, uv = g.attributes.uv;
    const mats = [o.material].flat(), n = index ? index.count : p.count;
    for (let i = 0; i < n; i++) {
      const vi = index ? index.getX(i) : i;
      const group = mats.length > 1 ? g.groups.find(q => i >= q.start && i < q.start + q.count) : null;
      const m = mats[group?.materialIndex ?? 0];
      v.fromBufferAttribute(p, vi).applyMatrix4(o.matrixWorld);
      out.push(v.x * toCm, v.y * toCm, v.z * toCm);
      const base = m?.color ?? { r: 1, g: 1, b: 1 };
      corner.push(base.r * (col ? col.getX(vi) : 1), base.g * (col ? col.getY(vi) : 1), base.b * (col ? col.getZ(vi) : 1),
        uv ? uv.getX(vi) : 0, uv ? uv.getY(vi) : 0);
      if (i % 3 === 0) {
        let at = -1;
        if (m?.map && uv) {
          if (!seen.has(m.map)) { const px = pixels(m.map); seen.set(m.map, px ? pictures.push(px) - 1 : -1); }
          at = seen.get(m.map);
        }
        picture.push(at);
        coloured ||= at >= 0 || !!col || base.r < .999 || base.g < .999 || base.b < .999;
      }
    }
  });
  if (!out.length) throw new Error('No solid surface found in this file.');
  const tri = Float64Array.from(out);
  tri.paint = coloured ? { corner: Float32Array.from(corner), picture, pictures } : null;
  return tri;
}

const encode = x => Math.round(255 * (x <= .0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - .055));
const decode = x => (x /= 255, x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);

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

  // with paint, rows().paint is a picture of the outer skin: x along the spindle, y around it
  function rows(slices) {
    const paint = tri.paint, cols = Math.min(slices, 2048);
    const data = paint && new Uint8ClampedArray(cols * ANGLES * 4).map((_, i) => (i % 4 === 3 ? 255 : 160));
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
          if (paint) {
            const c = paint.corner, p0 = (t / 3 + k) * 5, p1 = (t / 3 + m) * 5;
            for (let q = 0; q < 5; q++) pts.push(c[p0 + q] + (c[p1 + q] - c[p0 + q]) * f);
          }
        }
        const n = paint ? 7 : 2;
        if (pts.length !== 2 * n) continue;
        span(out[i], pts[0], pts[1], pts[n], pts[n + 1], paint && ((angle, f) => {
          const at = q => pts[2 + q] + (pts[n + 2 + q] - pts[2 + q]) * f, pic = paint.pictures[paint.picture[t / 9]];
          let r = at(0), g = at(1), b = at(2);
          if (pic) {
            const tu = at(3) - Math.floor(at(3)), tv = at(4) - Math.floor(at(4));
            const x = Math.min(pic.w - 1, tu * pic.w | 0), y = Math.min(pic.h - 1, (pic.flip ? 1 - tv : tv) * pic.h | 0), o = (y * pic.w + x) * 4;
            r *= decode(pic.data[o]); g *= decode(pic.data[o + 1]); b *= decode(pic.data[o + 2]);
          }
          const o = (angle * cols + Math.floor(i * cols / slices)) * 4;
          data[o] = encode(r); data[o + 1] = encode(g); data[o + 2] = encode(b);
        }));
      }
    }
    if (paint) out.paint = { data, cols, length };
    return out;
  }
  return { length, radius, scale, rows, coloured: !!tri.paint };
}

// Marks the samples whose ray from the axis crosses the segment (px,py)-(qx,qy).
function span(row, px, py, qx, qy, mark) {
  const step = TAU / ANGLES, dx = qx - px, dy = qy - py;
  let from = Math.atan2(py, px), turn = Math.atan2(qy, qx) - from;
  turn -= TAU * Math.round(turn / TAU); // the short way round
  if (turn < 0) { from += turn; turn = -turn; }
  for (let k = Math.ceil(from / step - 1e-6), end = Math.floor((from + turn) / step + 1e-6); k <= end; k++) {
    const c = Math.cos(k * step), s = Math.sin(k * step), den = c * dy - s * dx;
    if (Math.abs(den) < 1e-12) continue;
    const r = (px * dy - py * dx) / den, at = (k % ANGLES + ANGLES) % ANGLES;
    if (r > row[at]) {
      row[at] = r;
      if (mark) mark(at, ((r * c - px) * dx + (r * s - py) * dy) / (dx * dx + dy * dy));
    }
  }
}

// The stock's look on screen: the skin picture wrapped round the axis (+X), so cut faces keep the colour above them.
export function paintMaterial({ data, cols, length }) {
  const map = new THREE.DataTexture(data, cols, ANGLES);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapT = THREE.RepeatWrapping;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({ roughness: .65, metalness: .05 });
  material.onBeforeCompile = shader => {
    shader.uniforms.paintMap = { value: map };
    shader.vertexShader = 'varying vec3 vPaint;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vPaint = position;');
    shader.fragmentShader = 'uniform sampler2D paintMap;\nvarying vec3 vPaint;\n' + shader.fragmentShader.replace('#include <color_fragment>',
      `#include <color_fragment>\n diffuseColor.rgb *= texture2D(paintMap, vec2(vPaint.x / ${length.toFixed(5)}, atan(vPaint.z, vPaint.y) / 6.2831853 + ${(.5 / ANGLES).toFixed(6)})).rgb;`);
  };
  material.customProgramCacheKey = () => `paint${length}`;
  material.addEventListener('dispose', () => map.dispose());
  return material;
}

// Export: the same picture as a PNG with matching uv. The part's axis is +Y here (see partGeometry).
// The picture holds two turns, so a triangle crossing the seam needs no wrapping.
export function bakePaint(geometry, { data, cols, length }) {
  const canvas = document.createElement('canvas');
  canvas.width = cols; canvas.height = ANGLES * 2;
  const image = new ImageData(cols, ANGLES * 2);
  for (let y = 0; y < ANGLES * 2; y++) { // canvas rows run top down, v runs bottom up
    const k = (ANGLES * 2 - 1 - y) % ANGLES;
    image.data.set(data.subarray(k * cols * 4, (k + 1) * cols * 4), y * cols * 4);
  }
  canvas.getContext('2d').putImageData(image, 0, 0);
  const flat = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const p = flat.attributes.position, uv = new Float32Array(p.count * 2);
  for (let t = 0; t < p.count; t += 3) {
    const turn = [0, 1, 2].map(j => {
      const x = p.getX(t + j), z = p.getZ(t + j);
      return Math.hypot(x, z) < 1e-4 ? null : (Math.atan2(z, -x) / TAU + 1) % 1;
    });
    const known = turn.filter(a => a !== null);
    if (known.length && Math.max(...known) - Math.min(...known) > .5) turn.forEach((a, j) => { if (a !== null && a < .5) turn[j] = a + 1; });
    const around = turn.filter(a => a !== null), mean = around.reduce((s, a) => s + a, 0) / (around.length || 1);
    for (let j = 0; j < 3; j++) {
      uv[2 * (t + j)] = p.getY(t + j) / length;
      uv[2 * (t + j) + 1] = ((turn[j] ?? mean) + .5 / ANGLES) / 2;
    }
  }
  flat.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return { geometry: flat, canvas };
}

// Square or rectangular bar stock (cm): w lies along +Y, h along +Z. Every slice is the same section, so they share one row.
export function rectStock(length, w, h) {
  const section = [w / 2, h / 2];
  const row = Float32Array.from({ length: ANGLES }, (_, k) => rectRadius(section, TAU * k / ANGLES));
  return { length, radius: Math.hypot(...section), section, own: false, rows: slices => Array(slices).fill(row) };
}
// distance from the axis to the face of the section at angle a (from +Y toward +Z)
export const rectRadius = ([hw, hh], a) => Math.min(hw / Math.abs(Math.cos(a)), hh / Math.abs(Math.sin(a)));
