// Surface finish for lathe stock. Roughness per slice: 0 = polished, 1 = raw. Tool marks set it, sanding lowers it.
// Each grit can only work on a surface already within its reach, so skipping grades leaves scratches.
import * as THREE from 'three';
import { DZ } from './config.js';
import { DATA } from './data.js';

// grits, floors, stock and rates are data/materials.json (sanding)
const SAND = DATA.materials.sanding;
export const GRITS = SAND.grits;
const FLOOR = Object.fromEntries(GRITS.map((g, i) => [g, SAND.floor[i]])); // roughest surface each grit leaves
const REACH = Object.fromEntries(GRITS.map((g, i) => [g, i ? FLOOR[GRITS[i - 1]] : 1])); // roughest surface it can start on
const STOCK = SAND.stock;         // bar as bought
const SAND_CUT = SAND.cut;        // cm of material per second at 80 grit; finer grits cut less
const SAND_RATE = SAND.rate;      // share of the roughness gap closed per second of sanding
const MAX_TEX = 2048;     // finish texture width; longer stock is averaged into buckets
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// the roughness a tool mark leaves at this depth share (0..1)
export const markFor = load => .1 + .85 * clamp(load, 0, 1);

export function createFinish(slices) {
  const outer = new Float32Array(slices), inner = new Float32Array(slices);
  // blue marker ink on the outside, 1 per slice: drawn over the finish, cleared by any cut (see lathe.js)
  const mark = new Uint8Array(slices);
  return {
    outer, inner, mark,
    reset() { outer.fill(STOCK); inner.fill(STOCK); mark.fill(0); },
    unmark(lo, hi) { mark.fill(0, Math.max(0, lo), Math.min(slices, hi + 1)); },
    // a cut sets the surface its tool leaves: heavy load tears it (rough), a light pass is fine
    // mark: the roughness the tool leaves (realism may adjust it, see lathe.js cut); default is today's mark for this depth share
    toolMarks(lo, hi, load, inside = false, mark = markFor(load)) {
      const a = inside ? inner : outer;
      for (let i = Math.max(0, lo); i <= Math.min(slices - 1, hi); i++) a[i] = mark;
    },
    // removes a little material from the slices under the belt (z ± width/2, cm) and eases roughness toward the grit's floor
    sand({ z, width, grit, seconds = 0, spinning = true, inside = false, radii, bore, dz = DZ }) {
      if (!(grit in REACH)) throw new RangeError(`grit must be one of ${GRITS.join(', ')}`);
      const a = inside ? inner : outer, eff = (spinning ? 1 : .5) * Math.max(0, seconds), half = width / 2;
      const from = Math.max(0, Math.ceil((z - half) / dz - .5 - 1e-6)), to = Math.min(slices - 1, Math.floor((z + half) / dz - .5 + 1e-6));
      const cut = SAND_CUT * 80 / grit * eff, gap = 1 - Math.exp(-SAND_RATE * eff);
      let removed = 0;
      for (let i = from; i <= to; i++) {
        if (a[i] > REACH[grit] + 1e-6) continue; // too rough for this grit: it only scratches
        const d = inside ? Math.min(cut, Math.max(0, radii[i] - bore[i] - 1e-3)) : Math.min(cut, Math.max(0, radii[i] - bore[i] - 1e-3)); // the wall stays: never sand past the bore
        if (d <= 0) continue;
        if (inside) bore[i] += d; else radii[i] -= d;
        removed += d * dz;
        const v = FLOOR[grit] + (a[i] - FLOOR[grit]) * (1 - gap);
        a[i] = v - FLOOR[grit] < .01 ? FLOOR[grit] : v; // snap: an exponential never quite reaches the floor, the next grit must still reach it
      }
      return { removed, lo: from, hi: to };
    },
    average(inside = false) {
      const a = inside ? inner : outer;
      let s = 0;
      for (let i = 0; i < slices; i++) s += a[i];
      return slices ? s / slices : 0;
    },
  };
}

// Base material with the per-slice finish: dull and streaked when rough, sheen on wood, near-polish on steel when fine.
// The texture runs along the bar (u = position / length). Cheap: no extra geometry; call update() after changes.
export function finishMaterial(baseMaterial, finish, length, axis = 'y') {
  if (axis !== 'x' && axis !== 'y') throw new RangeError('axis must be x or y');
  const m = baseMaterial.clone();
  m.userData = { ...baseMaterial.userData }; // clone() would JSON-copy wood uniforms; share the originals instead
  const n = finish.outer.length, W = Math.max(1, Math.min(n, MAX_TEX));
  const data = new Uint8Array(W * 4);
  const tex = new THREE.DataTexture(data, W, 1);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  // G: 255 where the blue marker is on the slices of this column (a column with any mark shows it)
  const fill = () => {
    for (let x = 0; x < W; x++) {
      const a = Math.floor(x * n / W), b = Math.max(a + 1, Math.floor((x + 1) * n / W));
      let s = 0, ink = 0;
      for (let i = a; i < b; i++) { s += finish.outer[i]; ink |= finish.mark[i]; }
      data[4 * x] = data[4 * x + 2] = Math.round(255 * s / (b - a)); // R and B: roughness
      data[4 * x + 1] = ink ? 255 : 0;
      data[4 * x + 3] = 255;
    }
    tex.needsUpdate = true;
  };
  fill();
  const prev = baseMaterial.onBeforeCompile, key = baseMaterial.customProgramCacheKey();
  const inkCol = new THREE.Color(DATA.tools.hand.marker.color);
  m.onBeforeCompile = function (shader, renderer) {
    prev?.call(this, shader, renderer);
    shader.uniforms.finMap = { value: tex };
    shader.uniforms.finLen = { value: length };
    shader.uniforms.finInk = { value: inkCol };
    const along = axis === 'y' ? 'position.y' : 'position.x';
    shader.vertexShader = 'varying float vFin;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n vFin = ${along};`);
    shader.fragmentShader = 'uniform sampler2D finMap;\nuniform float finLen;\nuniform vec3 finInk;\nvarying float vFin;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
 vec4 finTex = texture2D(finMap, vec2(clamp(vFin / finLen, 0.0, 1.0), 0.5));
 float finR = finTex.r;
 diffuseColor.rgb *= mix(1.0, 0.82, finR);
 diffuseColor.rgb = mix(diffuseColor.rgb, finInk, finTex.g);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
 roughnessFactor = mix(roughnessFactor * 0.3, max(roughnessFactor, 0.9), finR) + 0.1 * finR * (0.5 + 0.5 * sin(vFin * 52.36));
 roughnessFactor = clamp(roughnessFactor, 0.04, 1.0);`);
  };
  m.customProgramCacheKey = () => `${key}|fin${axis}`;
  m.update = fill;
  m.addEventListener('dispose', () => tex.dispose());
  return m;
}

// Export: the finish as a picture with the same layout as bakePaint (columns run along the bar).
// With a colour canvas, it is darkened where rough. With null, it is a roughness map (G channel, glTF style).
export function bakeFinish(canvas, finish) {
  const n = finish.outer.length;
  const out = document.createElement('canvas');
  const W = canvas ? canvas.width : Math.max(1, Math.min(n, MAX_TEX)), H = canvas ? canvas.height : 4;
  out.width = W; out.height = H;
  const ctx = out.getContext('2d');
  const col = x => finish.outer[Math.min(n - 1, Math.floor((x + .5) / W * n))];
  if (canvas) {
    ctx.drawImage(canvas, 0, 0);
    const img = ctx.getImageData(0, 0, W, H), d = img.data;
    for (let x = 0; x < W; x++) {
      const k = mix(1, .82, col(x));
      for (let y = 0; y < H; y++) {
        const p = 4 * (y * W + x);
        d[p] *= k; d[p + 1] *= k; d[p + 2] *= k;
      }
    }
    ctx.putImageData(img, 0, 0);
  } else {
    const img = ctx.createImageData(W, H), d = img.data;
    for (let x = 0; x < W; x++) {
      const g = Math.round(255 * col(x));
      for (let y = 0; y < H; y++) { const p = 4 * (y * W + x); d[p] = 255; d[p + 1] = g; d[p + 2] = 0; d[p + 3] = 255; }
    }
    ctx.putImageData(img, 0, 0);
  }
  return out;
}
const mix = (a, b, t) => a + (b - a) * t;

// Self-test: returns a list of failures (empty = pass).
export function selfCheck() {
  const fails = [], ok = (c, msg) => { if (!c) fails.push(msg); };
  const N = 100, f = createFinish(N), radii = new Float32Array(N).fill(1.5), bore = new Float32Array(N);
  f.reset();
  ok(Math.abs(f.average() - STOCK) < 1e-6, 'reset: bar not at stock finish');
  f.toolMarks(0, N - 1, 1, false);
  ok(f.average() > .9, 'heavy cut should leave a rough surface');
  f.toolMarks(0, N - 1, 0, false);
  ok(f.average() < .2, 'light pass should leave a fine surface');

  const before = f.outer.slice();
  f.toolMarks(0, N - 1, 1, false);
  const skip = f.sand({ z: .5, width: 2, grit: 1200, seconds: 30, radii, bore });
  ok(skip.removed === 0 && radii[50] === 1.5, 'grit 1200 on a rough surface must not cut');
  ok(Math.abs(f.average() - .95) < .01, 'grit 1200 on a rough surface must not lower roughness');

  f.reset();
  let prev = f.average();
  for (const g of GRITS) {
    const r = f.sand({ z: .5, width: 2, grit: g, seconds: 30, radii, bore });
    const now = f.average();
    ok(now < prev - 1e-4, `grit ${g} should refine the surface`);
    ok(r.removed > 0 && r.lo >= 0 && r.hi < N, `grit ${g} should remove material inside the range`);
    prev = now;
  }
  ok(f.average() < .12, 'after all grits the surface should be near polish');
  ok(radii[50] < 1.5, 'sanding should lower the outer radius');

  const g = createFinish(N), rb = new Float32Array(N).fill(1.5), bb = new Float32Array(N);
  g.reset();
  const o = g.outer[10];
  g.sand({ z: .1, width: .2, grit: 80, seconds: 20, inside: true, radii: rb, bore: bb });
  ok(bb[10] > 0 && rb[10] === 1.5, 'inside sanding should open the bore, not the outside');
  ok(g.outer[10] === o && g.inner[10] < STOCK, 'inside sanding should touch the inner finish only');

  let threw = false;
  try { g.sand({ z: .5, width: 1, grit: 333, seconds: 1, radii: rb, bore: bb }); } catch { threw = true; }
  ok(threw, 'unknown grit must throw');
  return fails;
}
