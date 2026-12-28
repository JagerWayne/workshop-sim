// Planar mirror for one horizontal surface (the bench top; the chip tray is 0.08 above it, so one plane serves both).
//
// createPlanarReflection(renderer, options) -> { setSize, render, dispose, mesh }
//   renderer            THREE.WebGLRenderer
//   options.scene       the main scene; the overlay mesh is added to it
//   options.camera      the camera that renders the main pass
//   options.y           plane height (default -4.2, the bench top in workshop.js)
//   options.center      [x,z] footprint centre (default [1,0])
//   options.size        [width,depth] footprint (default [24,9] = bench top x -11..13, z ±4.5)
//   options.scale       reflection target size relative to the drawing buffer (default .5)
//   options.strength    overlay opacity multiplier (default .35)
// setSize(cssW, cssH)   call on every canvas resize; rebuilds the target at scale × drawing buffer
// render()              call once per frame BEFORE the main render. Hides the overlay for its own pass.
//                       Skips (and hides the overlay) when the camera is below the plane or the footprint is off-screen.
// dispose()             frees the target, geometry and material, and removes the mesh from the scene
//
// The mirrored camera and oblique near-plane follow the math in three/addons/objects/Reflector.js,
// reimplemented because that addon's shader is fixed and cannot take our Fresnel overlay.
import * as THREE from 'three';
import { REFLECT_VERT, REFLECT_FRAG } from './shaders/planarReflection.glsl.js';

const CLIP_BIAS = .003;

export function createPlanarReflection(renderer, options) {
  const { scene, camera } = options;
  let y = options.y ?? -4.2;
  let [cx, cz] = options.center ?? [1, 0];
  let [w, d] = options.size ?? [24, 9];
  const scale = options.scale ?? .5;

  const target = new THREE.WebGLRenderTarget(1, 1);
  const uniforms = {
    tReflect: { value: target.texture },
    uTextureMatrix: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() },
    uStrength: { value: options.strength ?? .35 },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: REFLECT_VERT,
    fragmentShader: REFLECT_FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  // lifted off the surface so it does not z-fight with the bench; the mirror plane itself stays at y
  const footprint = () => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(cx, y + .02, cz);
  const mesh = new THREE.Mesh(footprint(), material);
  mesh.castShadow = mesh.receiveShadow = false;
  mesh.layers.set(1); // the main camera enables layer 1; the top view draws layer 0 only, so it gets no mirror
  scene.add(mesh);

  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y); // plane.constant follows y in place()
  const virtual = new THREE.PerspectiveCamera();
  const frustum = new THREE.Frustum();
  const camPos = new THREE.Vector3(), reflPos = new THREE.Vector3(), lookAt = new THREE.Vector3();
  const fwd = new THREE.Vector3(), up = new THREE.Vector3(), anchor = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const clip = new THREE.Vector4(), clipQ = new THREE.Vector4();
  const viewPlane = new THREE.Plane();
  const m4 = new THREE.Matrix4();

  return {
    mesh,
    // move the mirror to another surface (the desk lathe's bench top differs from the bench's)
    place(newY, center, size) {
      y = newY; [cx, cz] = center; [w, d] = size;
      mesh.geometry.dispose();
      mesh.geometry = footprint();
      plane.constant = -y;
    },
    setSize(cssW, cssH) {
      const pr = renderer.getPixelRatio();
      target.setSize(Math.max(1, Math.round(cssW * pr * scale)), Math.max(1, Math.round(cssH * pr * scale)));
    },
    render() {
      camera.getWorldPosition(camPos);
      if (plane.distanceToPoint(camPos) < 0) { mesh.visible = false; return; }
      frustum.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      mesh.visible = true;
      if (!frustum.intersectsObject(mesh)) { mesh.visible = false; return; }

      // mirrored eye and look direction, with up reflected as Reflector does
      const n = plane.normal;
      reflPos.copy(camPos).addScaledVector(n, -2 * plane.distanceToPoint(camPos));
      camera.getWorldDirection(fwd);
      lookAt.copy(fwd).addScaledVector(n, -2 * fwd.dot(n)).add(reflPos);
      up.set(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(q));
      up.addScaledVector(n, -2 * up.dot(n));
      virtual.position.copy(reflPos);
      virtual.up.copy(up);
      virtual.lookAt(lookAt);
      virtual.projectionMatrix.copy(camera.projectionMatrix);
      virtual.layers.mask = camera.layers.mask;
      virtual.updateMatrixWorld();

      // where each point of the mirror falls in the mirrored picture (taken before the clip plane bends the projection)
      uniforms.uTextureMatrix.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1)
        .multiply(virtual.projectionMatrix).multiply(virtual.matrixWorldInverse);

      // oblique near plane: drop geometry on the far side of the mirror (Reflector's formula)
      viewPlane.setFromNormalAndCoplanarPoint(n, anchor.set(0, y, 0)).applyMatrix4(virtual.matrixWorldInverse);
      clip.set(viewPlane.normal.x, viewPlane.normal.y, viewPlane.normal.z, viewPlane.constant);
      const pm = virtual.projectionMatrix.elements;
      clipQ.x = (Math.sign(clip.x) + pm[8]) / pm[0];
      clipQ.y = (Math.sign(clip.y) + pm[9]) / pm[5];
      clipQ.z = -1;
      clipQ.w = (1 + pm[10]) / pm[14];
      clip.multiplyScalar(2 / clip.dot(clipQ));
      pm[2] = clip.x; pm[6] = clip.y; pm[10] = clip.z + 1 - CLIP_BIAS; pm[14] = clip.w;

      // the mirror pass renders without the overlay and without rebuilding shadow maps (one frame stale is invisible in a mirror)
      const prevTarget = renderer.getRenderTarget();
      const prevAuto = renderer.shadowMap.autoUpdate;
      mesh.visible = false;
      // the target wireframe and other see-through guides are not real objects, so they have no reflection
      const guides = [];
      scene.traverse(o => { if (o.visible && (o.isLine || o.material?.wireframe || o.material?.transparent)) { guides.push(o); o.visible = false; } });
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, virtual);
      renderer.setRenderTarget(prevTarget);
      renderer.shadowMap.autoUpdate = prevAuto;
      guides.forEach(o => { o.visible = true; });
      mesh.visible = true;

      uniforms.uCamPos.value.copy(camPos);
    },
    dispose() {
      scene.remove(mesh);
      mesh.geometry.dispose();
      material.dispose();
      target.dispose();
    },
  };
}
