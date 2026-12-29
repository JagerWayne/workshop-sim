// Swarf: curled chips thrown off the cut that fall and pile up on the bed, tray and bench.
import * as THREE from 'three';
import { createInstanced, scatter } from './render/instancing.js';
import { DATA, plain } from './data.js';

const COUNT = DATA.scene.chips.count; // per shape; oldest chips are reused beyond this (data/scene.json)
const spot = new THREE.Object3D(), color = new THREE.Color();
// Where the swarf lands. The bench lathe and the desk lathe stand on different surfaces; setBench() switches them.
const BENCH = plain(DATA.scene.bench); // the bench top and the chip tray: data/scene.json
let ext = BENCH;
const onBench = (x, z) => x > ext.x0 && x < ext.x1 && z > ext.z0 && z < ext.z1;
const floorAt = p => (onBench(p.x, p.z) ? ext.top : ext.tray && p.z > ext.tray.z0 && p.z < ext.tray.z1 ? ext.tray.y : ext.floor);

// Static dust: scattered on the bench top and the floor around it. Never re-uploaded; setBench() scatters it again.
function createDust(parent) {
  const dust = createInstanced({
    geometry: new THREE.IcosahedronGeometry(.035, 0).scale(1, .35, 1),
    material: new THREE.MeshStandardMaterial({ metalness: .8, roughness: .4 }),
    capacity: 360,
    parent,
  });
  const scatterDust = () => {
    const bench = scatter({ rect: { x0: ext.x0, x1: ext.x1, z0: ext.z0, z1: ext.z1 }, density: 2.5, radius: .05, minSpacing: .12, seed: 11, max: 200 })
      .map(p => ({ ...p, y: ext.top + .02 }));
    const floor = scatter({ rect: { x0: -10, x1: 16, z0: -6, z1: 6 }, density: .8, radius: .05, minSpacing: .25, seed: 23, max: 160,
      ok: (x, z) => !onBench(x, z) }).map(p => ({ ...p, y: ext.floor + .02 }));
    dust.set([...bench, ...floor], 0x9aa3ad);
  };
  scatterDust();
  return { dust, scatterDust };
}

export { BENCH };
export function createChips(parent) {
  const { dust, scatterDust } = createDust(parent);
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
    // extents: BENCH for the bench lathe, or the desk lathe's bench (see deskExtents in main.js)
    setBench(e) { ext = e ?? BENCH; scatterDust(); },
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
