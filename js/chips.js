// Swarf: curled chips thrown off the cut that fall and pile up on the bed, tray and bench.
import * as THREE from 'three';

const COUNT = 500; // oldest chips are reused beyond this
const spot = new THREE.Object3D(), color = new THREE.Color();
const floorAt = p => (p.x > -4.6 && p.x < 13.6 && Math.abs(p.z) < 2.6 ? -3.16 : p.z > 3.18 && p.z < 4.18 ? -4.02 : -4.18);

export function createChips(parent) {
  const mesh = new THREE.InstancedMesh(new THREE.TorusGeometry(.13, .028, 3, 12, Math.PI * 1.7),
    new THREE.MeshStandardMaterial({ metalness: .85, roughness: .3, side: THREE.DoubleSide }), COUNT);
  mesh.frustumCulled = false;
  mesh.count = 0;
  parent.add(mesh);
  const chips = [], flying = new Set();
  let next = 0, waste = 0;
  const place = (i, c) => {
    spot.position.copy(c.pos);
    spot.rotation.set(...c.rot);
    spot.scale.set(c.size, c.size, c.size * 3);
    spot.updateMatrix();
    mesh.setMatrixAt(i, spot.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  };
  return {
    // depth x distance is the metal removed; hot chips (no coolant) come off straw and blue
    emit(z, x, depth, dist, hot) {
      waste += depth * dist;
      for (let n = 0; waste > .0015 && n < 3; n++) {
        waste -= .0015;
        const i = next++ % COUNT, size = .5 + Math.min(1, depth * 3) + Math.random() * .3;
        chips[i] = {
          size, pos: new THREE.Vector3(z, .1, x + .1),
          vel: new THREE.Vector3((Math.random() - .5) * 3, 1 + Math.random() * 3, 1 + Math.random() * 3),
          rot: [Math.random() * 6, Math.random() * 6, Math.random() * 6],
        };
        mesh.setColorAt(i, color.set(!hot || Math.random() < .4 ? 0xcfd6de : Math.random() < .5 ? 0xd9a441 : 0x5b7fd6));
        mesh.instanceColor.needsUpdate = true;
        mesh.count = Math.max(mesh.count, i + 1);
        flying.add(i);
        place(i, chips[i]);
      }
      waste = Math.min(waste, .0015);
    },
    step(dt) {
      for (const i of flying) {
        const c = chips[i];
        c.vel.y -= 25 * dt;
        c.pos.addScaledVector(c.vel, dt);
        c.rot[0] += 9 * dt; c.rot[2] += 7 * dt;
        const floor = floorAt(c.pos) + Math.random() * .04;
        if (c.vel.y < 0 && c.pos.y <= floor) {
          c.pos.y = floor;
          c.rot[0] = Math.PI / 2 + (Math.random() - .5) * .5;
          flying.delete(i);
        }
        place(i, c);
      }
    },
    clear() { mesh.count = 0; next = 0; waste = 0; flying.clear(); },
  };
}
