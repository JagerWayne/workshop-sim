// Low-poly model of the overhead camera that feeds the top view. Body, lens and a mounting arm on the carriage.
// It is one merged mesh (one draw call), casts and receives no shadows, and sits on layer 1: the main camera
// sees layer 1, the top view (layer 0 only) does not, so the model never shows in its own screen.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function createOverheadCamera(parent) {
  const parts = [];
  const add = (geo, x, y, z, rx = 0) => {
    geo.rotateX(rx).translate(x, y, z);
    parts.push(geo);
  };
  // arm: from the carriage up to the body, the lens points straight down at the tool tip
  add(new THREE.BoxGeometry(.12, 1.1, .12), 0, .55, -.05);
  add(new THREE.BoxGeometry(.12, .12, .5), 0, 1.1, -.25);
  add(new THREE.BoxGeometry(.6, .36, .7), 0, 1.4, -.4);          // body
  add(new THREE.CylinderGeometry(.16, .2, .24, 8), 0, .98, -.4); // lens barrel, pointing down
  const merged = mergeGeometries(parts.map(g => g.toNonIndexed()), false);
  parts.forEach(g => g.dispose());
  const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: 0x334155, metalness: .4, roughness: .5 }));
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.layers.set(1);
  parent.add(mesh);
  return mesh;
}
