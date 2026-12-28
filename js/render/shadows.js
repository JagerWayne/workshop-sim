// Key-light shadow: one orthographic map that follows the view target in whole texels.
// Snapping keeps shadow edges still when the camera orbits or the tool moves.
// shortcut: one shadow map, not cascades. three's directional shadow path cannot choose a
// cascade per fragment without patching its shadow chunk; upgrade: a cascade chunk patch.
import * as THREE from 'three';

const OFFSET = new THREE.Vector3(4, 9, 6); // key light position relative to what it lights (scene.js)

export function setShadowSize(light, size) {
  if (light.shadow.mapSize.x === size) return;
  light.shadow.map?.dispose(); // a new size needs a new map; three rebuilds it on the next render
  light.shadow.map = null;
  light.shadow.mapSize.set(size, size);
}

// target: world point the view is centred on (controls.target)
export function snapKeyShadow(light, target) {
  const cam = light.shadow.camera;
  const texel = (cam.right - cam.left) / light.shadow.mapSize.x;
  light.target.position.set(Math.round(target.x / texel) * texel, 0, Math.round(target.z / texel) * texel);
  light.position.copy(light.target.position).add(OFFSET);
  light.target.updateMatrixWorld();
  light.updateMatrixWorld();
}
