// Renderer, camera, lights, sparks and the small mesh helpers.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createIBL } from './render/ibl.js';
import './render/pbr.js'; // patches every MeshStandardMaterial; must load before anything compiles
import { DATA } from './data.js';

const S = DATA.scene; // camera, lights and background: data/scene.json

export const view = document.querySelector('#view');
export const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // r182+: PCF is the soft filter; PCFSoftShadowMap is removed
view.append(renderer.domElement);
export const scene = new THREE.Scene();
scene.background = new THREE.Color(S.background);
export const camera = new THREE.PerspectiveCamera(S.camera.fov, 1, S.camera.near, S.camera.far);
camera.layers.enable(1); // the work lamp: seen here, hidden from the top-down screen
export const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = S.camera.damping;
controls.minDistance = S.camera.minDistance; // closer than this the camera ends up inside the part
controls.maxDistance = S.camera.maxDistance;
// keep the camera out of the bench and the walls
controls.minPolarAngle = S.camera.minPolar;
controls.maxPolarAngle = S.camera.maxPolar;
controls.minAzimuthAngle = S.camera.minAzimuth;
controls.maxAzimuthAngle = S.camera.maxAzimuth;
const key = new THREE.DirectionalLight(S.key.colour, S.key.intensity);
key.position.set(...S.key.position);
key.castShadow = true;
export const keyLight = key;
scene.add(key.target); // the shadow box follows the target (see render/shadows.js)
key.shadow.mapSize.set(2048, 2048);
key.shadow.normalBias = .03; // stops the jagged self-shadow on curved faces
Object.assign(key.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7 });
const rim = new THREE.DirectionalLight(S.rim.colour, S.rim.intensity);
rim.position.set(...S.rim.position);
scene.add(new THREE.AmbientLight(S.ambient.colour, S.ambient.intensity), key, rim);
export const rimLight = rim; // the quality presets switch it off on Low

// something for the metal to reflect
// a room with a window onto a procedural sky (no HDRI file is shipped); prefiltered by PMREM
export const ibl = createIBL(renderer);
ibl.apply(scene);
scene.environmentIntensity = S.environmentIntensity;
// the machine's work lamp, aimed at wherever the tool is
export const lamp = new THREE.SpotLight(S.lamp.colour, S.lamp.intensity.bench, S.lamp.distance, S.lamp.angle, S.lamp.penumbra, S.lamp.decay);
lamp.position.set(...S.lamp.position);
scene.add(lamp, lamp.target);

export function frame() {
  const w = view.clientWidth, h = view.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
export function aim(target, dir) {
  frame();
  controls.target.set(...target);
  const k = Math.max(1, 1.5 / camera.aspect); // back off on narrow screens
  camera.position.set(...dir).multiplyScalar(k).add(controls.target);
}
new ResizeObserver(frame).observe(view);

export const metal = (color, extra) => new THREE.MeshStandardMaterial({ color, metalness: .5, roughness: .46, ...extra });
export const heatMaterial = () => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: .1, roughness: .8 });
export const mesh = (geo, mat, parent) => {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
};
export const overlay = parent => {
  const m = mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xfbbf24, wireframe: true, transparent: true, opacity: .13, depthTest: false }), parent);
  m.renderOrder = 2;
  m.castShadow = false;
  return m;
};
export const swapGeo = (m, geo) => { m.geometry.dispose(); m.geometry = geo; };
// colorOf(vertexIndex) -> hex
export function paint(geo, colorOf) {
  const n = geo.attributes.position.count, col = new Float32Array(n * 3), c = new THREE.Color();
  for (let i = 0; i < n; i++) c.set(colorOf(i)).toArray(col, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/* sparks: fixed pool, no allocations per frame */
const MAX = 240;
const pos = new Float32Array(MAX * 3).fill(-999), vel = new Float32Array(MAX * 3), life = new Float32Array(MAX), col = new Float32Array(MAX * 3);
const sparkGeo = new THREE.BufferGeometry();
sparkGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
sparkGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
const points = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ size: .07, vertexColors: true }));
points.frustumCulled = false;
scene.add(points);
let next = 0;
const sparkColor = new THREE.Color();
export function emitSparks(x, y, z, count, color) {
  sparkColor.set(color);
  for (let n = 0; n < count; n++) {
    const i = next = (next + 1) % MAX, j = i * 3;
    pos[j] = x; pos[j + 1] = y; pos[j + 2] = z;
    vel[j] = (Math.random() - .5) * 3; vel[j + 1] = Math.random() * 3; vel[j + 2] = (Math.random() - .5) * 3;
    sparkColor.toArray(col, j);
    life[i] = .3 + Math.random() * .4;
  }
  sparkGeo.attributes.color.needsUpdate = true;
}
export function updateSparks(dt) {
  for (let i = 0; i < MAX; i++) {
    if (life[i] <= 0) continue;
    const j = i * 3;
    life[i] -= dt;
    vel[j + 1] -= 9.8 * dt;
    for (let k = 0; k < 3; k++) pos[j + k] += vel[j + k] * dt;
    if (life[i] <= 0) pos[j + 1] = -999;
  }
  sparkGeo.attributes.position.needsUpdate = true;
}
export function clearSparks() { life.fill(0); pos.fill(-999); sparkGeo.attributes.position.needsUpdate = true; }
