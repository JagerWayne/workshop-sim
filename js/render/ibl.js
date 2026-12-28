// Image-based lighting for scene.environment.
//
// createIBL(renderer, options?) -> { setSize, render, apply, dispose, get texture }
//   renderer          THREE.WebGLRenderer
//   options.hdri      optional URL of an equirect .hdr (RGBE). Loads async; the procedural room
//                     stays in use until it arrives, and a failed load keeps the room and warns.
//   options.sunDir    [x,y,z] toward the sun as seen through the window (default ~[-.35,.55,-.75]).
//                     Kept off the key light's side so the window sun is not counted twice.
//   options.exposure  multiplier on the sky window (default 1)
//   options.sigma     PMREM pre-blur for the room capture (default .04)
// render() -> THREE.Texture   the current environment texture (builds nothing per frame)
// apply(scene)                sets scene.environment now and on every later swap
// setSize()                   no-op; the environment is resolution-independent (kept for the shared contract)
// dispose()                   frees the environment and clears scene.environment if it still points here
//
// Reused from three: PMREM prefiltering across roughness mips, the irradiance lookup at the coarsest mip,
// the BRDF approximation in MeshStandardMaterial's shader, and RGBELoader for .hdr files.
// Reimplemented here: only the source radiance, the procedural sky and the room.
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { SKY_VERT, SKY_FRAG } from './shaders/ibl.glsl.js';

const R = 10; // room half-size in cm; the capture point is the origin in the middle of it

function buildRoom(sky) {
  const room = new THREE.Scene();
  const wall = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(.22, .21, .2), side: THREE.DoubleSide });
  const floor = new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(.05), side: THREE.DoubleSide });
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(6), side: THREE.DoubleSide });
  const frame = new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(.02), side: THREE.DoubleSide });
  const add = (geo, mat, x, y, z, ry = 0, rx = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    room.add(m);
    return m;
  };

  // back wall carries the window hole: x -3..3, y -.5..4.5
  const shape = new THREE.Shape().moveTo(-R, -R).lineTo(R, -R).lineTo(R, R).lineTo(-R, R).closePath();
  const hole = new THREE.Path().moveTo(-3, -.5).lineTo(3, -.5).lineTo(3, 4.5).lineTo(-3, 4.5).closePath();
  shape.holes.push(hole);
  add(new THREE.ShapeGeometry(shape), wall, 0, 0, -R);
  add(new THREE.PlaneGeometry(2 * R, 2 * R), wall, 0, 0, R, Math.PI);
  add(new THREE.PlaneGeometry(2 * R, 2 * R), wall, -R, 0, 0, Math.PI / 2);
  add(new THREE.PlaneGeometry(2 * R, 2 * R), wall, R, 0, 0, -Math.PI / 2);
  add(new THREE.PlaneGeometry(2 * R, 2 * R), floor, 0, -R, 0, 0, -Math.PI / 2);
  add(new THREE.PlaneGeometry(2 * R, 2 * R), wall, 0, R, 0, 0, Math.PI / 2);

  // two bright ceiling panels give the metal its overhead highlights
  add(new THREE.PlaneGeometry(6, 3), lamp, -5, R - .05, 0, 0, Math.PI / 2);
  add(new THREE.PlaneGeometry(6, 3), lamp, 5, R - .05, 0, 0, Math.PI / 2);

  // window sky, plus mullions so the sun is not one flat hole
  add(new THREE.PlaneGeometry(6, 5), sky, 0, 2, -R);
  add(new THREE.PlaneGeometry(.2, 5), frame, 0, 2, -R + .02);
  add(new THREE.PlaneGeometry(6, .2), frame, 0, 2, -R + .02);
  return room;
}

export function createIBL(renderer, options = {}) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const sigma = options.sigma ?? .04;
  const sunDir = new THREE.Vector3(...(options.sunDir ?? [-.35, .55, -.75])).normalize();
  const sky = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: {
      uSunDir: { value: sunDir },
      uExposure: { value: options.exposure ?? 1 },
      uHaze: { value: .02 },
    },
    side: THREE.DoubleSide,
  });

  let current = null;   // PMREM render target currently feeding the scene
  let scene = null;     // scene that apply() targeted
  let disposed = false;

  function build() {
    const room = buildRoom(sky);
    const rt = pmrem.fromScene(room, sigma, .1, 100);
    room.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); });
    return rt;
  }

  function swap(rt) {
    const old = current;
    current = rt;
    if (scene) scene.environment = rt.texture;
    old?.dispose();
  }

  swap(build());

  if (options.hdri) {
    new RGBELoader().loadAsync(options.hdri).then(tex => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      const rt = pmrem.fromEquirectangular(tex);
      tex.dispose();
      if (disposed) rt.dispose();
      else swap(rt);
    }).catch(err => console.warn('ibl: HDRI failed, keeping the procedural room', err));
  }

  return {
    setSize() {},
    render() { return current.texture; },
    apply(s) {
      scene = s;
      s.environment = current.texture;
      return s;
    },
    dispose() {
      disposed = true;
      if (scene && scene.environment === current?.texture) scene.environment = null;
      current?.dispose();
      current = null;
      pmrem.dispose();
      sky.dispose();
    },
    get texture() { return current?.texture ?? null; },
  };
}
