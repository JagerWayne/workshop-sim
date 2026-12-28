// Half-resolution ambient occlusion: a normal + depth prepass, a hemisphere SSAO pass with a tiled
// 4x4 noise rotation, and a depth-aware blur. The result only feeds indirect light (see render/pbr.js).
//
// createSSAO(renderer) -> { setSize, prepass, compute, texture, depthTexture, dispose }
//   setSize(w, h)            full drawing-buffer size in device px; targets are half of it (rounded up)
//   prepass(scene, camera)   draws view normals and depth; the caller hides objects that must not occlude
//   compute(camera)          SSAO + blur; returns the AO texture (1 = open, 0 = fully occluded)
//   texture / depthTexture   the blurred AO and the prepass depth (depth is reused by volumetrics)
//   dispose()                frees targets, materials and geometry
import * as THREE from 'three';
import { SSAO_VERT, SSAO_FRAG, SSAO_BLUR_FRAG } from './shaders/ssao.glsl.js';

const KERNEL = 16, RADIUS = .45, BIAS = .02; // radius in cm (the workshop scale)

export function createSSAO(renderer) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const quad = new THREE.Mesh(geometry);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.Camera();

  // hemisphere samples, denser near the centre
  const kernel = Array.from({ length: KERNEL }, (_, i) => {
    const v = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * .9 + .1).normalize().multiplyScalar(Math.random());
    const t = i / KERNEL;
    return v.multiplyScalar(.1 + .9 * t * t);
  });
  // 4x4 tile of random rotations around the normal; repeats across the screen
  const noiseData = new Uint8Array(4 * 4 * 4);
  for (let i = 0; i < 16; i++) {
    const a = Math.random() * Math.PI * 2;
    noiseData.set([(Math.cos(a) * .5 + .5) * 255, (Math.sin(a) * .5 + .5) * 255, 128, 255], i * 4);
  }
  const noise = new THREE.DataTexture(noiseData, 4, 4);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = noise.minFilter = THREE.NearestFilter;
  noise.needsUpdate = true;

  const mk = (frag, uniforms) => new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: SSAO_VERT, fragmentShader: frag, uniforms,
    depthTest: false, depthWrite: false,
  });
  const ssaoMat = mk(SSAO_FRAG, {
    tNormal: { value: null }, tDepth: { value: null }, tNoise: { value: noise },
    uSize: { value: new THREE.Vector2() }, uProj: { value: new THREE.Matrix4() }, uInvProj: { value: new THREE.Matrix4() },
    uRadius: { value: RADIUS }, uBias: { value: BIAS }, uKernel: { value: kernel },
  });
  const blurMat = mk(SSAO_BLUR_FRAG, {
    tAO: { value: null }, tDepth: { value: null }, uSize: { value: new THREE.Vector2() }, uInvProj: { value: new THREE.Matrix4() },
  });
  const normalMat = new THREE.MeshNormalMaterial();

  let prepassT = null, aoT = null, blurT = null, w = 0, h = 0;
  const pass = (material, target) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  };
  const free = () => { prepassT?.dispose(); aoT?.dispose(); blurT?.dispose(); prepassT = aoT = blurT = null; };

  return {
    setSize(cw, ch) {
      if (!cw || !ch) return; // 0x0 canvas: keep the old targets, nothing renders
      const hw = Math.ceil(cw / 2), hh = Math.ceil(ch / 2);
      if (hw === w && hh === h) return;
      free();
      w = hw; h = hh;
      prepassT = new THREE.WebGLRenderTarget(w, h, { depthTexture: new THREE.DepthTexture(w, h) });
      aoT = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
      blurT = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
      ssaoMat.uniforms.uSize.value.set(w, h);
      blurMat.uniforms.uSize.value.set(w, h);
    },
    prepass(scene, camera) {
      if (!prepassT) return;
      scene.overrideMaterial = normalMat;
      renderer.setRenderTarget(prepassT);
      renderer.render(scene, camera);
      scene.overrideMaterial = null;
    },
    compute(camera) {
      if (!prepassT) return null;
      const u = ssaoMat.uniforms;
      u.tNormal.value = prepassT.texture;
      u.tDepth.value = prepassT.depthTexture;
      u.uProj.value.copy(camera.projectionMatrix);
      u.uInvProj.value.copy(camera.projectionMatrixInverse);
      pass(ssaoMat, aoT);
      blurMat.uniforms.tAO.value = aoT.texture;
      blurMat.uniforms.tDepth.value = prepassT.depthTexture;
      blurMat.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
      pass(blurMat, blurT);
      return blurT.texture;
    },
    get texture() { return blurT?.texture ?? null; },
    get depthTexture() { return prepassT?.depthTexture ?? null; },
    dispose() {
      free();
      noise.dispose(); ssaoMat.dispose(); blurMat.dispose(); normalMat.dispose(); geometry.dispose();
    },
  };
}
