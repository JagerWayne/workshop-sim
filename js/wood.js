// Wood grain for bar stock. One GLSL function, a solid 3D pattern in geometry (object) space, is used for
// the live view and for the export bake, so the saved file looks like the screen.
//
// woodMaterial({ axis, radius, tone, seed }) -> MeshStandardMaterial with the grain as albedo.
//   axis:   'x' | 'y' | 'z', the geometry axis the bar runs along. barGeo (lathe) is 'y'; createStock geometry is 'x'.
//           partGeometry() is 'y' and matches the 'x' stock on screen. Mesh rotation does not matter, only geometry.
//   radius: bar radius in cm. It places the pith (off-centre). Pass the same value to woodMaterial and bakeWood.
//   tone:   'ash' | 'oak' | 'walnut'.   seed: integer, chooses pith direction and ring pattern.
//   Composes with pbr.js: the shared prototype hook runs first, then the wood patch.
// setWood(material, opts)                 change an existing woodMaterial in place (uniforms only, no recompile).
// bakeWood(geometry, { axis, radius, tone, seed, size = 2048 }) -> { geometry, canvas }
//   geometry: non-indexed copy with uv in [0, 1]. canvas: size x size sRGB image (flipY, as CanvasTexture).
//   Input must be in cm; call before partFile() scales the geometry in place. Accepts any barGeo or createStock output,
//   including flats, eccentrics and shoulders. Side surfaces are unrolled isometrically (no stretch); flat faces
//   (end caps, shoulders) are projected. All charts share one texel density, and 1 px gutters are drawn around them.
//   Resolution: texel = (packed size in cm) / size. A 100 cm x 25 cm bar gets about 0.5 mm texels at 2048 and
//   about 0.25 mm at 4096 (tested 2048 and 4096 in desktop Chrome; 4096 bakes in about 0.3 s). Pores below about
//   0.5 mm fade out at that density, on purpose. Sizes above 4096 are not guaranteed on phones.
//   Creates one WebGL context and releases it before returning.

import * as THREE from 'three';

const TONES = {
  ash:    { early: [.86, .73, .52], late: [.66, .50, .30], ray: [.94, .85, .68], ring: .20 },
  oak:    { early: [.78, .62, .42], late: [.52, .36, .20], ray: [.86, .74, .56], ring: .22 },
  walnut: { early: [.50, .36, .26], late: [.27, .18, .12], ray: [.58, .44, .32], ring: .25 },
};
// Columns: along the bar, cross axis 1, cross axis 2. For y, (y, -x, z) makes partGeometry() (a rotateZ of the
// x stock) show the same grain as the x stock on screen.
const FRAMES = {
  x: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  y: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]],
  z: [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
};
const PAD = 1;
const OFFSETS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1], [0, 0]]; // centre last

// Uses only integer hashes and wrapping uint maths, so every GPU gives the same grain.
const GLSL_WOOD = /* glsl */`
uniform vec3 uWoodAxis, uWoodE1, uWoodE2;
uniform float uWoodPlank;          // 1: planks across the bar (a bowl blank's grain), 0: rings round the pith
uniform vec2 uWoodPith;
uniform vec4 uWoodA;                 // ring width, warp, pith drift (cm), seed
uniform vec3 uWoodEarly, uWoodLate, uWoodRay;

uint woodHash(ivec3 c, uint s) {
  uint h = uint(c.x) * 374761393u + uint(c.y) * 668265263u + uint(c.z) * 2147483647u + s * 1442695041u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return h ^ (h >> 16u);
}
float woodRand(ivec3 c, uint s) { return float(woodHash(c, s)) * (1.0 / 4294967296.0); }
float woodNoise(vec3 p, uint s) {
  vec3 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  ivec3 c = ivec3(i);
  float x00 = mix(woodRand(c, s), woodRand(c + ivec3(1, 0, 0), s), f.x);
  float x10 = mix(woodRand(c + ivec3(0, 1, 0), s), woodRand(c + ivec3(1, 1, 0), s), f.x);
  float x01 = mix(woodRand(c + ivec3(0, 0, 1), s), woodRand(c + ivec3(1, 0, 1), s), f.x);
  float x11 = mix(woodRand(c + ivec3(0, 1, 1), s), woodRand(c + ivec3(1, 1, 1), s), f.x);
  return mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z);
}
// sRGB albedo at object-space point p. fw = footprint in cm (x along the bar, y across). Fine detail fades
// when a pixel or texel is larger than it, instead of shimmering.
vec3 woodColor(vec3 p, vec2 fw) {
  float a = dot(p, uWoodAxis);
  vec2 c = vec2(dot(p, uWoodE1), dot(p, uWoodE2));
  float seed = uWoodA.w, ph = seed * 0.73;
  // the pith wanders slowly, so rings are not perfect cylinders
  vec2 pc = uWoodPith + uWoodA.z * vec2(sin(a * 0.09 + ph), cos(a * 0.067 + 2.0 * ph));
  vec2 d = c - pc;
  float r = uWoodPlank > .5 ? abs(a) : length(d); // planks: distance along the bar, so each ring is a plank
  float warp = woodNoise(vec3(c * 0.9, a * 0.05), 11u) - 0.5;
  float q = (r + 2.0 * uWoodA.y * warp) / uWoodA.x;
  float ring = floor(q), t = q - ring;
  float dark = 0.55 + 0.45 * woodRand(ivec3(int(ring), 0, 0), uint(seed) + 3u);
  float late = smoothstep(0.4, 0.95, t) * dark;

  float fine = 1.0 - smoothstep(0.02, 0.05, fw.y);
  vec3 pq = vec3(c, a) / vec3(0.035, 0.035, 0.14);
  vec3 cell = floor(pq), f = pq - cell - 0.5;
  float pore = step(0.65, woodRand(ivec3(cell), uint(seed) + 5u))
             * (1.0 - smoothstep(0.17, 0.27, length(f.xy)))
             * (1.0 - smoothstep(0.25, 0.45, abs(f.z)))
             * fine * (1.0 - late);

  float fib = woodNoise(vec3(c * 18.0, a * 0.7), 21u);

  // rays are radial lines from the pith; 90 per turn, so the seam at +-pi lands on a whole cell
  float ang = atan(d.y, d.x) * (90.0 / 6.2831853);
  float rc = floor(ang + 0.5);
  float ray = step(0.7, woodRand(ivec3(int(mod(rc, 90.0)), int(floor(a / 0.6)), 0), uint(seed) + 9u))
            * (1.0 - smoothstep(0.0, 0.07, abs(ang - rc))) * fine;

  vec3 col = mix(uWoodEarly, uWoodLate, late);
  col *= 1.0 - 0.3 * pore;
  col *= 1.0 + (fib - 0.5) * 0.2 * fine;
  return mix(col, uWoodRay, 0.75 * ray * (1.0 - uWoodPlank));
}
`;

const LIVE_FRAGMENT = /* glsl */`
{
  vec3 fwv = fwidth(vWoodP);
  vec3 wc = woodColor(vWoodP, vec2(abs(dot(fwv, uWoodAxis)), length(fwv)));
  diffuseColor.rgb = pow(wc, vec3(2.2));
}`;

// plank: the grain runs across the bar (planks, as on a faceplate bowl blank) instead of rings round the pith
function uniforms({ axis = 'y', radius = 1.5, tone = 'ash', seed = 7, plank = false } = {}) {
  const f = FRAMES[axis];
  if (!f) throw new RangeError('axis must be x, y or z');
  const t = TONES[tone] ?? TONES.ash;
  const phi = seed * 2.39996, pith = .36 * radius; // golden-angle direction; pith sits 36% of the radius off-centre
  return {
    uWoodAxis: { value: new THREE.Vector3(...f[0]) },
    uWoodE1: { value: new THREE.Vector3(...f[1]) },
    uWoodE2: { value: new THREE.Vector3(...f[2]) },
    uWoodPith: { value: new THREE.Vector2(pith * Math.cos(phi), pith * Math.sin(phi)) },
    uWoodA: { value: new THREE.Vector4(t.ring, .08, .015 * radius + .03, seed) }, // drift stays small so big bars don't swirl
    uWoodEarly: { value: new THREE.Vector3(...t.early) },
    uWoodLate: { value: new THREE.Vector3(...t.late) },
    uWoodRay: { value: new THREE.Vector3(...t.ray) },
    uWoodPlank: { value: plank ? 1 : 0 },
  };
}

export function woodMaterial(opts = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .6, metalness: 0 });
  m.userData.wood = uniforms(opts);
  const base = m.onBeforeCompile; // read before we override: the pbr.js SSAO hook
  m.onBeforeCompile = function (shader, renderer) {
    base.call(this, shader, renderer);
    Object.assign(shader.uniforms, this.userData.wood);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWoodP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWoodP = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWoodP;\n' + GLSL_WOOD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + LIVE_FRAGMENT);
  };
  m.customProgramCacheKey = () => 'wood'; // axis is a uniform, so one program serves every axis
  return m;
}

export function setWood(material, opts = {}) {
  const u = uniforms(opts);
  for (const k in u) {
    const to = material.userData.wood[k];
    if (typeof u[k].value === 'number') to.value = u[k].value; // uWoodPlank: a number has no copy()
    else to.value.copy(u[k].value);
  }
}

const dist3 = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

// Unrolls side triangles isometrically, then packs charts at one texel density and bakes on the GPU.
export function bakeWood(geometry, { axis = 'y', radius, tone = 'ash', seed = 7, size = 2048, plank = false } = {}) {
  const f = FRAMES[axis];
  if (!f) throw new RangeError('axis must be x, y or z');
  const [A, E1, E2] = f;
  const pos = geometry.attributes.position.array;
  const nv = pos.length / 3;
  const index = geometry.index ? geometry.index.array : null;
  const T = index ? index.length / 3 : nv / 3;
  // barGeo duplicates the apex and seam vertices, so adjacency is by position (welded ids), not by index
  const weld = new Int32Array(nv), byPos = new Map();
  for (let v = 0; v < nv; v++) {
    const k = `${pos[3 * v].toFixed(5)},${pos[3 * v + 1].toFixed(5)},${pos[3 * v + 2].toFixed(5)}`;
    if (!byPos.has(k)) byPos.set(k, v);
    weld[v] = byPos.get(k);
  }
  const raw = (t, k) => (index ? index[3 * t + k] : 3 * t + k);
  const vid = (t, k) => weld[raw(t, k)];
  const at = v => [pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];

  let R = radius;
  if (R === undefined) {
    R = 0;
    for (let v = 0; v < nv; v++) {
      const p = at(v), along = dot(p, A);
      R = Math.max(R, Math.sqrt(Math.max(0, dot(p, p) - along * along)));
    }
  }

  // 0 side, 1 flat (normal along the bar: caps and shoulders), 2 degenerate (zero area, e.g. collapsed apex rows)
  const kind = new Uint8Array(T);
  for (let t = 0; t < T; t++) {
    const a = at(vid(t, 0)), b = at(vid(t, 1)), c = at(vid(t, 2));
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const L = Math.hypot(...n);
    kind[t] = L < 1e-12 ? 2 : Math.abs(dot(n, A)) / L > .999 ? 1 : 0;
  }

  const key = (a, b) => (a < b ? a * nv + b : b * nv + a);
  const edges = new Map();
  for (let t = 0; t < T; t++) {
    for (let k = 0; k < 3; k++) {
      const e = key(vid(t, k), vid(t, (k + 1) % 3));
      if (edges.has(e)) edges.get(e).push(t); else edges.set(e, [t]);
    }
  }

  const P2 = new Float64Array(6 * T); // 2D coordinates per triangle slot
  const done = new Uint8Array(T);
  const slotOf = (t, g) => (vid(t, 0) === g ? 0 : vid(t, 1) === g ? 1 : 2);
  const project = t => {
    for (let k = 0; k < 3; k++) {
      const p = at(vid(t, k));
      P2[6 * t + 2 * k] = dot(p, E1);
      P2[6 * t + 2 * k + 1] = dot(p, E2);
    }
  };
  const placeRoot = t => {
    const p = [0, 1, 2].map(k => at(vid(t, k)));
    const d01 = dist3(p[0], p[1]), d02 = dist3(p[0], p[2]), d12 = dist3(p[1], p[2]);
    const x = (d02 * d02 - d12 * d12 + d01 * d01) / (2 * d01);
    P2.set([0, 0, d01, 0, x, Math.sqrt(Math.max(0, d02 * d02 - x * x))], 6 * t);
  };
  // unfold a neighbour across its shared edge, on the side away from the parent's third vertex
  const placeSide = (t, nb) => {
    const shared = [], other = [];
    for (let k = 0; k < 3; k++) {
      const s = slotOf(t, vid(nb, k));
      if (vid(t, s) === vid(nb, k)) shared.push([k, s]); else other.push(k);
    }
    const [[ka, sa], [kb, sb]] = shared, kc = other[0], sp = 3 - sa - sb;
    const A2 = [P2[6 * t + 2 * sa], P2[6 * t + 2 * sa + 1]], B2 = [P2[6 * t + 2 * sb], P2[6 * t + 2 * sb + 1]];
    const C2t = [P2[6 * t + 2 * sp], P2[6 * t + 2 * sp + 1]];
    const ga = vid(nb, ka), gb = vid(nb, kb), gc = vid(nb, kc);
    const la = dist3(at(gc), at(ga)), lb = dist3(at(gc), at(gb));
    const dx = B2[0] - A2[0], dy = B2[1] - A2[1], d = Math.hypot(dx, dy);
    const ex = dx / d, ey = dy / d, along = (la * la - lb * lb + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, la * la - along * along));
    let px = -ey, py = ex;
    if ((C2t[0] - A2[0]) * px + (C2t[1] - A2[1]) * py > 0) { px = -px; py = -py; }
    const C2 = [A2[0] + ex * along + px * h, A2[1] + ey * along + py * h];
    P2[6 * nb + 2 * ka] = A2[0]; P2[6 * nb + 2 * ka + 1] = A2[1];
    P2[6 * nb + 2 * kb] = B2[0]; P2[6 * nb + 2 * kb + 1] = B2[1];
    P2[6 * nb + 2 * kc] = C2[0]; P2[6 * nb + 2 * kc + 1] = C2[1];
  };
  const grow = (t0, kd, place) => {
    const list = [t0];
    done[t0] = 1;
    for (let q = 0; q < list.length; q++) {
      const t = list[q];
      for (let k = 0; k < 3; k++) {
        for (const nb of edges.get(key(vid(t, k), vid(t, (k + 1) % 3)))) {
          if (done[nb] || kind[nb] !== kd) continue;
          done[nb] = 1;
          place(t, nb);
          list.push(nb);
        }
      }
    }
    return list;
  };

  const charts = [];
  for (let t = 0; t < T; t++) {
    if (done[t] || kind[t] === 2) continue;
    if (kind[t] === 0) { placeRoot(t); charts.push(grow(t, 0, placeSide)); }
    else { project(t); charts.push(grow(t, 1, (p, nb) => project(nb))); }
  }
  const chartOf = new Int32Array(T).fill(-1);
  charts.forEach((list, ci) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const t of list) {
      chartOf[t] = ci;
      for (let k = 0; k < 3; k++) {
        x0 = Math.min(x0, P2[6 * t + 2 * k]); x1 = Math.max(x1, P2[6 * t + 2 * k]);
        y0 = Math.min(y0, P2[6 * t + 2 * k + 1]); y1 = Math.max(y1, P2[6 * t + 2 * k + 1]);
      }
    }
    Object.assign(list, { minX: x0, minY: y0, w: x1 - x0, h: y1 - y0 });
  });

  // shelf packing; rotation lets long thin charts share rows with the caps
  const fit = D => {
    const items = charts.map((c, i) => ({ i, w: Math.ceil(c.w * D) + 2 * PAD, h: Math.ceil(c.h * D) + 2 * PAD }));
    items.sort((p, q) => Math.max(q.w, q.h) - Math.max(p.w, p.h));
    const out = new Array(charts.length);
    let x = 0, y = 0, rowH = 0;
    for (const it of items) {
      const opts = [[it.w, it.h, false], [it.h, it.w, true]];
      let best = null;
      for (const o of opts) if (x + o[0] <= size && (!best || o[1] < best[1])) best = o;
      if (!best) {
        y += rowH; x = 0; rowH = 0;
        for (const o of opts) if (o[0] <= size && (!best || o[1] < best[1])) best = o;
        if (!best) return null;
      }
      if (y + best[1] > size) return null;
      out[it.i] = { x, y, rot: best[2] };
      x += best[0];
      rowH = Math.max(rowH, best[1]);
    }
    return out;
  };
  let lo = 0, hi = size, layout = null;
  for (let it = 0; it < 40; it++) {
    const mid = (lo + hi) / 2, trial = fit(mid);
    if (trial) { lo = mid; layout = trial; } else hi = mid;
  }
  if (!layout) throw new RangeError('wood: bar too long or too thick for this texture size');
  const D = lo; // px per cm, shared by every chart

  const outPos = new Float32Array(T * 9), outUv = new Float32Array(T * 6), src = geometry.attributes.normal?.array;
  const outNor = src ? new Float32Array(T * 9) : null;
  for (let t = 0; t < T; t++) {
    const pl = chartOf[t] >= 0 ? layout[chartOf[t]] : null, c = pl ? charts[chartOf[t]] : null;
    for (let k = 0; k < 3; k++) {
      const g = raw(t, k);
      outPos.set([pos[3 * g], pos[3 * g + 1], pos[3 * g + 2]], 9 * t + 3 * k);
      if (src) outNor.set([src[3 * g], src[3 * g + 1], src[3 * g + 2]], 9 * t + 3 * k);
      if (!pl) continue;
      const u = (P2[6 * t + 2 * k] - c.minX) * D, v = (P2[6 * t + 2 * k + 1] - c.minY) * D;
      const px = pl.x + PAD + (pl.rot ? v : u), py = pl.y + PAD + (pl.rot ? u : v);
      outUv.set([px / size, 1 - py / size], 6 * t + 2 * k);
    }
  }
  const baked = new THREE.BufferGeometry();
  baked.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  baked.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  if (outNor) baked.setAttribute('normal', new THREE.BufferAttribute(outNor, 3));
  else baked.computeVertexNormals();

  // GPU bake: each triangle is drawn at its UV, shading the object-space position it carries. Offset passes
  // first give a 1 px gutter; the centre pass goes last so it wins.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const r = new THREE.WebGLRenderer({ antialias: false, alpha: false, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(size, size, false);
  r.autoClear = false;
  r.setClearColor(0x000000, 1);
  r.clear();
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...uniforms({ axis, radius: R, tone, seed, plank }), uOff: { value: new THREE.Vector2() }, uWoodFw: { value: new THREE.Vector2(1 / D, 1 / D) } },
    vertexShader: 'varying vec3 vWoodP; uniform vec2 uOff; void main() { vWoodP = position; gl_Position = vec4(uv * 2.0 - 1.0 + uOff, 0.0, 1.0); }',
    fragmentShader: `precision highp float; varying vec3 vWoodP; uniform vec2 uWoodFw;\n${GLSL_WOOD}\nvoid main() { gl_FragColor = vec4(woodColor(vWoodP, uWoodFw), 1.0); }`,
    side: THREE.DoubleSide, depthTest: false, depthWrite: false,
  });
  const mesh = new THREE.Mesh(baked, mat);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  for (const [dx, dy] of OFFSETS) {
    mat.uniforms.uOff.value.set(2 * dx / size, 2 * dy / size);
    r.render(scene, cam);
  }
  ctx.drawImage(r.domElement, 0, 0);
  mat.dispose();
  r.dispose();
  r.forceContextLoss();
  return { geometry: baked, canvas };
}
