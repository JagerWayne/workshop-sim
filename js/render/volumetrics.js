// Volumetric light shafts for the work lamp (scene.js `lamp`).
//
// createVolumetrics(renderer, options?) -> { setSize, render, dispose }
//   options: { steps = 24 (capped at 32), density = .04, strength = .5, anisotropy = .6 }
//     strength scales the lamp's radiance into the haze; tune on device, not verified visually.
//   setSize(w, h)
//     Full-resolution drawing-buffer size in device pixels. Scatter buffer is ceil(w/2) x ceil(h/2).
//     setSize(0, x) or setSize(x, 0) disables the pass.
//   render({ camera, lamp, depthTexture, hdrTarget })
//     camera        THREE.Camera that drew the scene.
//     lamp          THREE.SpotLight; lamp.target must be in the scene.
//     depthTexture  THREE.DepthTexture from the scene pass: non-multisampled, same size as setSize,
//                   and not the depth attachment of hdrTarget (WebGL feedback loop).
//     hdrTarget     WebGLRenderTarget the light is added onto (linear), or null for the canvas.
//     Skipped when the lamp is hidden, has no intensity, or the size is 0.
//     Call after the scene pass in the same frame, so the lamp's shadow map and matrices are current.
//   dispose()
//
// Occlusion needs lamp.castShadow = true. Without it the shafts are unshadowed.
import * as THREE from 'three';
import { VOL_VERT, VOL_RAYMARCH_FRAG, VOL_COMPOSITE_FRAG } from './shaders/volumetrics.glsl.js';

const MAX_STEPS = 32;

export function createVolumetrics(renderer, options = {}) {
  const { steps = 24, density = .04, strength = .5, anisotropy = .6 } = options;
  // half float is the HDR path; without it the scatter clips to [0,1], so keep strength low there
  const ext = renderer.extensions;
  const type = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float')
    ? THREE.HalfFloatType : THREE.UnsignedByteType;

  const vol = new THREE.WebGLRenderTarget(1, 1, {
    type, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
  });
  // used when the lamp does not cast shadows (uUseShadow = 0 skips the read); sampler2DShadow needs a depth texture with compare mode
  const noShadow = new THREE.DepthTexture(1, 1);
  noShadow.compareFunction = THREE.LessEqualCompare;
  noShadow.needsUpdate = true; // without this the depth texture is never allocated and the bind can fail

  const uniforms = {
    tDepth: { value: null }, tShadow: { value: noShadow }, tVol: { value: null },
    uInvViewProj: { value: new THREE.Matrix4() },
    uLampShadow: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() },
    uLampPos: { value: new THREE.Vector3() },
    uLampDir: { value: new THREE.Vector3() },
    uLampColor: { value: new THREE.Vector3() },
    uCosOuter: { value: 0 }, uCosInner: { value: 0 }, uDecay: { value: 2 }, uRange: { value: 50 },
    uDensity: { value: density }, uG: { value: anisotropy }, uFar: { value: 200 },
    uUseShadow: { value: 0 }, uShadowBias: { value: 0 }, uSteps: { value: steps },
    uVolSize: { value: new THREE.Vector2(1, 1) },
  };

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const pass = new THREE.Mesh(geo);
  pass.frustumCulled = false;
  const passScene = new THREE.Scene();
  passScene.add(pass);
  const identity = new THREE.Camera();

  const raymarch = new THREE.ShaderMaterial({
    uniforms, defines: { MAX_STEPS }, vertexShader: VOL_VERT, fragmentShader: VOL_RAYMARCH_FRAG,
    depthTest: false, depthWrite: false,
  });
  const composite = new THREE.ShaderMaterial({
    uniforms, vertexShader: VOL_VERT, fragmentShader: VOL_COMPOSITE_FRAG,
    depthTest: false, depthWrite: false, transparent: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, // keep HDR alpha intact
  });

  let live = false;
  const _lamp = new THREE.Vector3(), _tgt = new THREE.Vector3();

  function setSize(w, h) {
    live = w > 0 && h > 0;
    if (!live) return;
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    vol.setSize(hw, hh);
    uniforms.uVolSize.value.set(hw, hh);
  }

  function render({ camera, lamp, depthTexture, hdrTarget = null }) {
    if (!live || !lamp.visible || lamp.intensity <= 0 || !depthTexture) return;

    lamp.getWorldPosition(_lamp);
    lamp.target.getWorldPosition(_tgt);
    camera.updateMatrixWorld();
    uniforms.uLampPos.value.copy(_lamp);
    uniforms.uLampDir.value.subVectors(_tgt, _lamp).normalize();
    uniforms.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
    uniforms.uInvViewProj.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    uniforms.uFar.value = camera.far;

    // three's spot cone: smoothstep(cos(angle), cos(angle * (1 - penumbra)), cosine)
    uniforms.uCosOuter.value = Math.cos(lamp.angle);
    uniforms.uCosInner.value = Math.cos(lamp.angle * (1 - lamp.penumbra));
    uniforms.uDecay.value = lamp.decay;
    uniforms.uRange.value = lamp.distance > 0 ? lamp.distance : 50;
    uniforms.uLampColor.value.set(lamp.color.r, lamp.color.g, lamp.color.b).multiplyScalar(lamp.intensity * strength);
    uniforms.uSteps.value = Math.min(steps, MAX_STEPS);

    // three (r182+) keeps spot shadow depth in the map's depthTexture; shadow.matrix maps world to that map's uv+depth
    const sm = lamp.castShadow && lamp.shadow.map?.depthTexture;
    uniforms.uUseShadow.value = sm ? 1 : 0;
    uniforms.tShadow.value = sm || noShadow;
    uniforms.uLampShadow.value.copy(lamp.shadow.matrix);
    uniforms.uShadowBias.value = lamp.shadow.bias;

    uniforms.tDepth.value = depthTexture;
    const prevTarget = renderer.getRenderTarget();
    const prevAuto = renderer.autoClear;
    renderer.autoClear = false; // the composite must not wipe the HDR target

    renderer.setRenderTarget(vol);
    pass.material = raymarch;
    renderer.render(passScene, identity);

    uniforms.tVol.value = vol.texture;
    renderer.setRenderTarget(hdrTarget);
    pass.material = composite;
    renderer.render(passScene, identity);

    renderer.autoClear = prevAuto;
    renderer.setRenderTarget(prevTarget);
  }

  function dispose() {
    vol.dispose();
    noShadow.dispose();
    raymarch.dispose();
    composite.dispose();
    geo.dispose();
  }

  return { setSize, render, dispose };
}
