// Frame pipeline. Order: shadows -> depth/normal prepass + SSAO -> planar reflection -> main HDR pass -> composite.
// settings.hdr false = the direct path (today's render, also used by ?test). Each pass is skipped when its
// setting is off; targets are rebuilt on a size change and freed on dispose.
//
// createPipeline({ renderer, scene, camera, view, reflection, settings }) -> { render, dispose }
//   settings: { hdr, ssao, reflection } booleans. Read on every frame, so a toggle takes effect at once.
//   view: the #view element (reflection is sized in CSS px)
//   render()  one frame; a 0x0 drawing buffer renders nothing.
import * as THREE from 'three';
import { shared } from './pbr.js';
import { createSSAO } from './ssao.js';
import { createVolumetrics } from './volumetrics.js';
import { createBloom } from './bloom.js';
import { BLIT_VERT, BLIT_FRAG } from './shaders/blit.glsl.js';

// Overlays, sparks, sprites and lines must not write depth or occlude the AO: hide them for the prepass.
const isOverlay = o => o.isPoints || o.isLine || o.isSprite || (o.isMesh && o.material?.transparent);
function hideOverlays(scene) {
  const hidden = [];
  scene.traverse(o => { if (o.visible && isOverlay(o)) { hidden.push(o); o.visible = false; } });
  return () => hidden.forEach(o => { o.visible = true; });
}

export function createPipeline({ renderer, scene, camera, view, reflection, lamp, settings }) {
  const ext = renderer.extensions;
  const hdrOK = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float');
  let hdr = null, ssao = null, vol = null, bloom = null, bloomT = null, hdrW = 0, hdrH = 0;
  // shortcut: the volumetrics depth is the half-res prepass, so the shafts are raymarched at quarter res.
  // upgrade: a full-res depth prepass when volumetrics is on.
  let lastW = 0, lastH = 0;

  const blit = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: BLIT_VERT, fragmentShader: BLIT_FRAG,
    uniforms: { tSrc: { value: null }, uSize: { value: new THREE.Vector2(1, 1) } }, depthTest: false, depthWrite: false,
  }));
  blit.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  blit.frustumCulled = false;
  const blitScene = new THREE.Scene(); blitScene.add(blit);
  const blitCam = new THREE.Camera();

  // the shadow map is drawn once per frame, by the first render call (see below)
  renderer.shadowMap.autoUpdate = false;

  function size(w, h) {
    if (!hdr) hdr = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
    else hdr.setSize(w, h);
    if (!ssao) ssao = createSSAO(renderer);
    ssao.setSize(w, h);
    if (!vol) vol = createVolumetrics(renderer, { steps: 24 });
    vol.setSize(Math.ceil(w / 2), Math.ceil(h / 2)); // matches the half-res prepass depth
    if (!bloom) bloom = createBloom(renderer, { threshold: 1.0, softness: .5, intensity: .6 });
    bloom.setSize(w, h);
    if (!bloomT) bloomT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
    else bloomT.setSize(w, h);
    hdrW = w; hdrH = h;
  }

  return {
    // context.lathe: volumetrics only lights the lathe's work lamp
    render(context = {}) {
      const w = renderer.domElement.width, h = renderer.domElement.height;
      if (!w || !h) return; // minimised or zero-sized: nothing to draw
      if (w !== lastW || h !== lastH) {
        lastW = w; lastH = h;
        reflection?.setSize(view.clientWidth, view.clientHeight);
      }
      renderer.shadowMap.needsUpdate = true;
      if (!settings.hdr || !hdrOK) { // direct path: the Low preset and the self-test
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }
      if (hdrW !== w || hdrH !== h) size(w, h);

      // 1. depth/normal prepass, then SSAO (indirect light only)
      shared.uSsaoOn.value = 0;
      if (settings.ssao) {
        const restore = hideOverlays(scene);
        ssao.prepass(scene, camera);
        restore();
        shared.uSsaoMap.value = ssao.compute(camera);
        shared.uSsaoRes.value.set(w, h);
      }
      // 2. planar reflection, drawn without the AO term
      if (settings.reflection) reflection?.render();

      // 3. main HDR pass
      shared.uSsaoOn.value = settings.ssao ? 1 : 0;
      renderer.setRenderTarget(hdr);
      renderer.render(scene, camera);

      // 4. work-lamp shafts, added onto the HDR buffer. The lamp's shadow map gives occlusion,
      // so castShadow is on only while the shafts are (it costs every material a texture unit).
      const shafts = settings.volumetrics && settings.ssao && context.lathe && lamp.visible;
      lamp.castShadow = !!shafts;
      if (shafts) vol.render({ camera, lamp, depthTexture: ssao.depthTexture, hdrTarget: hdr });

      // 5. bloom: only above the threshold (1.0 soft knee), so heatmap and gauge colours do not glow
      let final = hdr.texture;
      if (settings.bloom) {
        bloom.render(hdr.texture, { target: bloomT });
        final = bloomT.texture;
      }
      blit.material.uniforms.tSrc.value = final;
      blit.material.uniforms.uSize.value.set(w, h);
      renderer.setRenderTarget(null);
      renderer.render(blitScene, blitCam);
    },
    dispose() {
      hdr?.dispose();
      ssao?.dispose();
      vol?.dispose();
      bloom?.dispose();
      bloomT?.dispose();
      blit.geometry.dispose();
      blit.material.dispose();
    },
  };
}
