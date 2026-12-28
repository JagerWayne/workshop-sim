// PBR layer. Three's MeshStandardMaterial already runs the Cook-Torrance BRDF (GGX distribution,
// Smith visibility, Schlick Fresnel), so we keep it and patch it in ONE place: every
// MeshStandardMaterial gets the same injected SSAO hook, driven by shared uniforms.
// Tool parts are rebuilt on each tool change, so per-material patching would be lost.
//
// Material interface (createPbrMaterial):
//   { color, roughness, metalness, emissive, emissiveIntensity,
//     maps: { map (sRGB albedo), normalMap (linear tangent-space), packed (linear: G = roughness, B = metal),
//             aoMap (linear R), emissiveMap (sRGB) } }
// Missing maps fall back to 1x1 DataTextures, only on materials built here (other materials pay no units).
import * as THREE from 'three';

// Shared by every standard material. Change .value, never replace the object.
export const shared = {
  uSsaoMap: { value: null },          // set by the SSAO pass (step 6); until then a white 1x1
  uSsaoRes: { value: new THREE.Vector2(1, 1) },
  uSsaoOn: { value: 0 },              // 0 = ignored, 1 = multiply indirect light by the SSAO texel
};

const white1 = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
white1.needsUpdate = true;
shared.uSsaoMap.value = white1;

const GLSL_COMMON = `
uniform sampler2D uSsaoMap;
uniform vec2 uSsaoRes;
uniform float uSsaoOn;
`;
// SSAO touches only indirect light (diffuse and specular). Direct sun and emissive are not in
// these two terms, so they are never darkened. Three's aomap_fragment runs before this.
const GLSL_SSAO = `
float ssaoTerm = mix(1.0, texture2D(uSsaoMap, gl_FragCoord.xy / uSsaoRes).r, uSsaoOn);
reflectedLight.indirectDiffuse *= ssaoTerm;
reflectedLight.indirectSpecular *= ssaoTerm;
`;

// Patch once, for every standard material. The default callback is empty in three, so there is nothing to chain.
const proto = THREE.MeshStandardMaterial.prototype;
proto.onBeforeCompile = function (shader) {
  Object.assign(shader.uniforms, shared);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n' + GLSL_COMMON)
    .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + GLSL_SSAO);
};

// 1x1 fallbacks, built once.
const dataTex = (rgba, color) => {
  const t = new THREE.DataTexture(new Uint8Array(rgba), 1, 1);
  t.colorSpace = color;
  t.needsUpdate = true;
  return t;
};
export const fallbacks = {
  map: dataTex([255, 255, 255, 255], THREE.SRGBColorSpace),
  normalMap: dataTex([128, 128, 255, 255], THREE.NoColorSpace), // flat tangent-space normal
  packed: dataTex([0, 255, 0, 255], THREE.NoColorSpace),         // roughness 1, metalness 0
  aoMap: dataTex([255, 255, 255, 255], THREE.NoColorSpace),
  emissiveMap: dataTex([255, 255, 255, 255], THREE.SRGBColorSpace),
};

export function createPbrMaterial({ color = 0xffffff, roughness = 1, metalness = 0, emissive = 0x000000, emissiveIntensity = 1, maps = {}, ...rest } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity, ...rest });
  // a packed texture drives both channels; it is linear data, so no colour space change
  const use = (slot, tex) => { m[slot] = tex ?? fallbacks[slot === 'roughnessMap' ? 'packed' : slot] ?? null; };
  if (maps.map !== undefined) use('map', maps.map);
  if (maps.normalMap !== undefined) use('normalMap', maps.normalMap);
  if (maps.packed !== undefined) { m.roughnessMap = maps.packed ?? fallbacks.packed; m.metalnessMap = m.roughnessMap; }
  if (maps.aoMap !== undefined) use('aoMap', maps.aoMap);
  if (maps.emissiveMap !== undefined) use('emissiveMap', maps.emissiveMap);
  return m;
}

/* ---------- procedural maps: tileable, canvas-based, no image files ---------- */

// Value noise on a lattice that wraps at `period`, so the result tiles seamlessly.
function tileNoise(size, period, rand) {
  const g = new Float32Array(period * period);
  for (let i = 0; i < g.length; i++) g[i] = rand();
  const out = new Float32Array(size * size), step = period / size;
  const fade = t => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = x * step, fy = y * step, x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fade(fx - x0), ty = fade(fy - y0);
    const a = g[(y0 % period) * period + x0 % period], b = g[(y0 % period) * period + (x0 + 1) % period];
    const c = g[((y0 + 1) % period) * period + x0 % period], d = g[((y0 + 1) % period) * period + (x0 + 1) % period];
    out[y * size + x] = (a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * ty;
  }
  return out;
}

// Heightmap for a tileable surface: four octaves, each period dividing the size.
export function heightField(size, seed) {
  let s = seed >>> 0;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const h = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (const period of [4, 8, 16, 32]) {
    const n = tileNoise(size, period, rand);
    for (let i = 0; i < h.length; i++) h[i] += n[i] * amp;
    total += amp; amp *= .5;
  }
  for (let i = 0; i < h.length; i++) h[i] /= total;
  return h;
}

// Sobel filter on the heightmap, wrapping at the edges so the normal map tiles too.
export function normalFromHeight(h, size, strength = 2.5) {
  const out = new Uint8Array(size * size * 4);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    let nx = -dx * strength, ny = -dy * strength, nz = 1;
    const len = Math.hypot(nx, ny, nz);
    const i = (y * size + x) * 4;
    out[i] = (nx / len * .5 + .5) * 255; out[i + 1] = (ny / len * .5 + .5) * 255; out[i + 2] = (nz / len * .5 + .5) * 255; out[i + 3] = 255;
  }
  return out;
}

function fromPixels(pixels, size, color) {
  const t = new THREE.DataTexture(pixels, size, size);
  t.colorSpace = color;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// Concrete-style set: albedo (sRGB), tangent normal and roughness (linear). Tileable.
export function proceduralConcrete({ size = 256, seed = 7, base = [123, 125, 121] } = {}) {
  const h = heightField(size, seed);
  const albedo = new Uint8Array(size * size * 4), rough = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = .8 + .35 * h[i];
    for (let c = 0; c < 3; c++) albedo[i * 4 + c] = Math.min(255, base[c] * v);
    albedo[i * 4 + 3] = 255;
    const r = Math.round(200 + 50 * (1 - h[i])); // coarse roughness variation, mostly rough
    rough[i * 4] = 0; rough[i * 4 + 1] = r; rough[i * 4 + 2] = 0; rough[i * 4 + 3] = 255; // G = roughness
  }
  return {
    map: fromPixels(albedo, size, THREE.SRGBColorSpace),
    normalMap: fromPixels(normalFromHeight(h, size), size, THREE.NoColorSpace),
    packed: fromPixels(rough, size, THREE.NoColorSpace),
  };
}
