// Swarf: curled chips thrown off the cut that fall and pile up on the bed, tray and bench.
import * as THREE from 'three';
import { createInstanced, scatter } from './render/instancing.js';

const COUNT = 400; // per shape; oldest chips are reused beyond this
const spot = new THREE.Object3D(), color = new THREE.Color();
const onBench = (x, z) => x > -4.6 && x < 13.6 && Math.abs(z) < 2.6;
const floorAt = p => (onBench(p.x, p.z) ? -3.16 : p.z > 3.18 && p.z < 4.18 ? -4.02 : -4.18);

// Static dust: scattered once on the bench top and the floor around it. Never re-uploaded.
function createDust(parent) {
  const dust = createInstanced({
    geometry: new THREE.IcosahedronGeometry(.035, 0).scale(1, .35, 1),
    material: new THREE.MeshStandardMaterial({ metalness: .8, roughness: .4 }),
    capacity: 360,
    parent,
  });
  const bench = scatter({ rect: { x0: -4.6, x1: 13.6, z0: -2.6, z1: 2.6 }, density: 2.5, radius: .05, minSpacing: .12, seed: 11, max: 200 })
    .map(p => ({ ...p, y: -3.14 }));
  const floor = scatter({ rect: { x0: -10, x1: 16, z0: -6, z1: 6 }, density: .8, radius: .05, minSpacing: .25, seed: 23, max: 160,
    ok: (x, z) => !onBench(x, z) }).map(p => ({ ...p, y: -4.16 }));
  dust.set([...bench, ...floor], 0x9aa3ad);
  return dust;
}

export function createChips(parent) {
  const dust = createDust(parent);
  const material = new THREE.MeshStandardMaterial({ metalness: .85, roughness: .3, side: THREE.DoubleSide });
  const helix = new THREE.CatmullRomCurve3(Array.from({ length: 33 }, (_, i) => {
    const a = i * Math.PI / 4; // four turns
    return new THREE.Vector3(.09 * Math.cos(a), .09 * Math.sin(a), i * .022 - .35);
  }));
  const woodMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .8, metalness: 0 });
  const shape = (geo, mat = material) => {
    const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
    mesh.frustumCulled = false;
    mesh.count = 0;
    parent.add(mesh);
    return { mesh, chips: [], flying: new Set(), next: 0 };
  };
  // short broken chips from heavy cuts, long stringy curls from light ones
  const short = shape(new THREE.TorusGeometry(.13, .028, 3, 10, Math.PI * 1.7).scale(1, 1, 3));
  const long = shape(new THREE.TubeGeometry(helix, 48, .016, 3));
  // wood: flat flakes from short cuts, thin curled shavings from light ones (no sparks, no metal)
  const flake = shape(new THREE.BoxGeometry(.2, .03, .09), woodMaterial);
  const shaving = shape(new THREE.TubeGeometry(helix, 48, .02, 3).scale(1, .6, 1), woodMaterial);
  let waste = 0;
  const place = (k, i) => {
    const c = k.chips[i];
    spot.position.copy(c.pos);
    spot.rotation.set(...c.rot);
    spot.scale.setScalar(c.size);
    spot.updateMatrix();
    k.mesh.setMatrixAt(i, spot.matrix);
    k.mesh.instanceMatrix.needsUpdate = true;
  };
  return {
    // depth x distance is the metal removed; hot chips (no coolant) come off straw and blue
    emit(z, x, depth, dist, hot, wood = false) {
      waste += depth * dist;
      for (let n = 0; waste > .006 && n < 2; n++) {
        waste -= .006;
        const k = wood ? (depth < .12 ? shaving : flake) : depth < .12 ? long : short, i = k.next++ % COUNT;
        k.chips[i] = {
          size: .6 + Math.min(1, depth * 3) + Math.random() * .3, pos: new THREE.Vector3(z, .1, x + .1),
          vel: new THREE.Vector3((Math.random() - .5) * 3, 1 + Math.random() * 3, 1 + Math.random() * 3),
          rot: [Math.random() * 6, Math.random() * 6, Math.random() * 6],
        };
        const tint = Math.random();
        k.mesh.setColorAt(i, wood ? color.set(tint < .6 ? 0xe2c99a : 0xc69c63) : color.set(!hot || tint < .75 ? 0xcfd6de : tint < .93 ? 0xc9a86a : 0x7488b8));
        k.mesh.instanceColor.needsUpdate = true;
        k.mesh.count = Math.max(k.mesh.count, i + 1);
        k.flying.add(i);
        place(k, i);
      }
      waste = Math.min(waste, .006);
    },
    step(dt) {
      for (const k of [short, long, flake, shaving]) {
        for (const i of k.flying) {
          const c = k.chips[i];
          c.vel.y -= 25 * dt;
          c.pos.addScaledVector(c.vel, dt);
          c.rot[0] += 9 * dt; c.rot[2] += 7 * dt;
          const floor = floorAt(c.pos) + Math.random() * .04;
          if (c.vel.y < 0 && c.pos.y <= floor) {
            c.pos.y = floor;
            c.rot[0] = (Math.random() - .5) * .4; c.rot[1] = Math.random() * 6; // lying flat-ish
            k.flying.delete(i);
          }
          place(k, i);
        }
      }
    },
    clear() {
      for (const k of [short, long, flake, shaving]) { k.mesh.count = k.next = 0; k.flying.clear(); }
      waste = 0;
    },
  };
}
