// Final tonemap: linear HDR -> sRGB-encoded output, ACES filmic (same curve as
// three's ACESFilmicToneMapping), with exposure, contrast, saturation, vignette and dither.
//
// createTonemap(renderer, { exposure = 0, contrast = 1, saturation = 1, vignette = 0, dither = true })
//   setSize(w, h)        drawing size in CSS px; used for the vignette aspect when render() gets no viewport.
//   render(src, opts?)   src: linear HDR texture (e.g. bloom output).
//                        opts.target: WebGLRenderTarget or null for the canvas (default).
//                        opts.viewport: { x, y, w, h } in renderer units (as renderer.setViewport); default full target.
//                        opts.exposure / contrast / saturation / vignette: per-call overrides.
//                        Draws a fullscreen triangle clipped to the viewport; restores renderer state.
//   dispose()            frees material and geometry.

import * as THREE from 'three';
import { TONEMAP_VERT, TONEMAP_FRAG } from './shaders/tonemap.glsl.js';

export function createTonemap(renderer, options = {}) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const quad = new THREE.Mesh(geometry, null);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const camera = new THREE.Camera();

  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: TONEMAP_VERT,
    fragmentShader: TONEMAP_FRAG,
    uniforms: {
      tSrc: { value: null },
      uExposure: { value: 1 },
      uContrast: { value: 1 },
      uSaturation: { value: 1 },
      uVignette: { value: 0 },
      uAspect: { value: 1 },
      uDither: { value: 1 },
    },
    depthTest: false,
    depthWrite: false,
  });
  quad.material = material;

  // null until setSize(): the canvas default then comes from renderer.getSize().
  let size = null;

  // Exposure is in EV stops so +1 is a doubling; the shader's /0.6 keeps 0 EV identical to three.
  function applyParams(o) {
    const u = material.uniforms;
    const exposure = o.exposure ?? options.exposure ?? 0;
    u.uExposure.value = Math.pow(2, exposure);
    u.uContrast.value = o.contrast ?? options.contrast ?? 1;
    u.uSaturation.value = o.saturation ?? options.saturation ?? 1;
    u.uVignette.value = o.vignette ?? options.vignette ?? 0;
    u.uDither.value = (options.dither ?? true) ? 1 : 0;
  }

  function setSize(w, h) {
    size = { w: Math.max(1, Math.floor(w)), h: Math.max(1, Math.floor(h)) };
  }

  function render(src, opts = {}) {
    const target = opts.target ?? null;
    const prevTarget = renderer.getRenderTarget();
    const prevViewport = renderer.getViewport(new THREE.Vector4());
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;

    renderer.setRenderTarget(target);
    let vp = opts.viewport;
    if (!vp) {
      if (target) vp = { x: 0, y: 0, w: target.width, h: target.height };
      else {
        // Canvas viewport is in CSS px; the renderer applies pixelRatio itself.
        const s = size ?? renderer.getSize(new THREE.Vector2());
        vp = { x: 0, y: 0, w: s.w ?? s.x, h: s.h ?? s.y };
      }
    }
    renderer.setViewport(vp.x, vp.y, vp.w, vp.h);

    material.uniforms.tSrc.value = src;
    material.uniforms.uAspect.value = vp.w / Math.max(vp.h, 1);
    applyParams(opts);

    renderer.render(scene, camera);

    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = prevAutoClear;
    renderer.setViewport(prevViewport);
  }

  function dispose() {
    material.dispose();
    geometry.dispose();
  }

  return { setSize, render, dispose };
}
