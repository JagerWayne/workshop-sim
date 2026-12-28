// Low-poly model of the overhead camera that feeds the top view. Body, lens and a mounting arm on the carriage.
// It is one merged mesh (one draw call), casts and receives no shadows, and sits on layer 1: the main camera
// sees layer 1, the top view (layer 0 only) does not, so the model never shows in its own screen.
// It hangs over the tool post (carriage z = POST) and up above the largest bar (y >= 2.1, bar radius <= 1.5),
// so it clears any stock, however big, at every tool position and holder angle.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { POST } from '../config.js';

export function createOverheadCamera(parent) {
  const parts = [];
  const add = (geo, x, y, z) => {
    geo.translate(x, y, z);
    parts.push(geo);
  };
  // arm: from above the holder block (y .4) up to the body; the lens points straight down, its bottom at y 2.13
  add(new THREE.BoxGeometry(.12, 1.97, .12), 0, 1.385, POST);
  add(new THREE.BoxGeometry(.6, .36, .7), 0, 2.55, POST);            // body
  add(new THREE.CylinderGeometry(.16, .2, .24, 8), 0, 2.25, POST);   // lens barrel, pointing down
  const merged = mergeGeometries(parts.map(g => g.toNonIndexed()), false);
  parts.forEach(g => g.dispose());
  const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: 0x334155, metalness: .4, roughness: .5 }));
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.layers.set(1);
  parent.add(mesh);
  return mesh;
}
