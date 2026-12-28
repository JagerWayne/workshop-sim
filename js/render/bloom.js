// Bloom for a linear HDR scene, as a post-process pass.
//
// createBloom(renderer, { threshold = 1.0, softness = 0.5, intensity = 0.6 })
//   setSize(w, h)          scene size in pixels; builds a 5-level half-res mip chain.
//                          0 or negative in either axis disables bloom (render() copies src).
//   render(src, opts?)     src: HalfFloat RGBA texture of the linear HDR scene, same size as setSize.
//                          opts.target: WebGLRenderTarget to write into, or null for the canvas (default).
//                          opts.intensity: overrides the constructor value for this call.
//                          Writes src + intensity * bloom. Output stays linear HDR, so tonemap follows.
//   dispose()              frees targets, materials and geometry.
//
// Why additive mips: each upsample adds into the finer level instead of overwriting, so
// the chain keeps a wide, smooth glow without a separate combine pass.

import * as THREE from 'three';
import {
  BLOOM_VERT,
  BLOOM_PREFILTER_FRAG,
  BLOOM_DOWN_FRAG,
  BLOOM_UP_FRAG,
  BLOOM_COMPOSITE_FRAG,
} from './shaders/bloom.glsl.js';

const LEVELS = 5;

export function createBloom(renderer, options = {}) {
  const threshold = Math.max(0, options.threshold ?? 1.0);
  const softness = Math.min(1, Math.max(0, options.softness ?? 0.5));
  const intensity = options.intensity ?? 0.6;

  // Full-screen triangle: one oversized triangle is cheaper than a quad and has no diagonal seam.
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const quad = new THREE.Mesh(geometry, null);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const camera = new THREE.Camera();

  const makeMaterial = (fragmentShader, uniforms, blending = THREE.NoBlending) =>
    new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: BLOOM_VERT,
      fragmentShader,
      uniforms,
      blending,
      transparent: blending !== THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    });

  const matPrefilter = makeMaterial(BLOOM_PREFILTER_FRAG, {
    tSrc: { value: null }, uTexel: { value: new THREE.Vector2() },
    uThreshold: { value: threshold }, uKnee: { value: Math.max(threshold * softness, 1e-4) },
  });
  const matDown = makeMaterial(BLOOM_DOWN_FRAG, {
    tSrc: { value: null }, uTexel: { value: new THREE.Vector2() },
  });
  // Additive: the upsample accumulates into the level it was downsampled to.
  const matUp = makeMaterial(BLOOM_UP_FRAG, {
    tSrc: { value: null }, uTexel: { value: new THREE.Vector2() },
  }, THREE.AdditiveBlending);
  const matComposite = makeMaterial(BLOOM_COMPOSITE_FRAG, {
    tScene: { value: null }, tBloom: { value: null }, uIntensity: { value: intensity },
  });
  const materials = [matPrefilter, matDown, matUp, matComposite];

  let chain = [];   // chain[i] is half-res of level i, each one half the previous.
  let sizes = [];   // [w, h] per level, cached so texel sizes don't re-read textures.
  let width = 0;
  let height = 0;

  function disposeChain() {
    for (const rt of chain) rt.dispose();
    chain = [];
    sizes = [];
  }

  function setSize(w, h) {
    w = Math.max(0, Math.floor(w));
    h = Math.max(0, Math.floor(h));
    width = w;
    height = h;
    disposeChain();
    if (w === 0 || h === 0) return;
    for (let i = 0; i < LEVELS; i++) {
      const lw = Math.max(1, w >> (i + 1));
      const lh = Math.max(1, h >> (i + 1));
      chain.push(new THREE.WebGLRenderTarget(lw, lh, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
        generateMipmaps: false,
      }));
      sizes.push([lw, lh]);
    }
  }

  // A render target resets the viewport to its own size, but the canvas uses whatever the
  // renderer last set, so an app viewport would clip the canvas output.
  function runPass(material, target) {
    quad.material = material;
    renderer.setRenderTarget(target);
    if (!target) {
      const css = renderer.getSize(new THREE.Vector2());
      renderer.setViewport(0, 0, css.x, css.y);
    }
    renderer.render(scene, camera);
  }

  function setTexel(material, level, src) {
    const [sw, sh] = sizes[level];
    material.uniforms.tSrc.value = src;
    material.uniforms.uTexel.value.set(1 / sw, 1 / sh);
  }

  function render(src, opts = {}) {
    const target = opts.target ?? null;
    const amount = opts.intensity ?? intensity;

    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevViewport = renderer.getViewport(new THREE.Vector4());
    renderer.autoClear = false;

    if (chain.length === 0) {
      // Disabled: a zero-intensity composite is a copy, so callers keep one code path.
      matComposite.uniforms.tScene.value = src;
      matComposite.uniforms.tBloom.value = src;
      matComposite.uniforms.uIntensity.value = 0;
      runPass(matComposite, target);
    } else {
      // Prefilter reads the full-res scene, so its texel size is the scene's, not level 0's.
      matPrefilter.uniforms.tSrc.value = src;
      matPrefilter.uniforms.uTexel.value.set(1 / width, 1 / height);
      runPass(matPrefilter, chain[0]);

      for (let i = 1; i < LEVELS; i++) {
        setTexel(matDown, i - 1, chain[i - 1].texture);
        runPass(matDown, chain[i]);
      }

      for (let i = LEVELS - 1; i > 0; i--) {
        setTexel(matUp, i, chain[i].texture);
        runPass(matUp, chain[i - 1]);
      }

      matComposite.uniforms.tScene.value = src;
      matComposite.uniforms.tBloom.value = chain[0].texture;
      matComposite.uniforms.uIntensity.value = amount;
      runPass(matComposite, target);
    }

    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = prevAutoClear;
    renderer.setViewport(prevViewport);
  }

  function dispose() {
    disposeChain();
    for (const m of materials) m.dispose();
    geometry.dispose();
  }

  return { setSize, render, dispose };
}
