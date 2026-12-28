// GPU-instanced batches: typed-array transforms, per-instance tint and seed, partial uploads.
// Static batches are written once; flush() only sends the rows that changed since the last flush.
import * as THREE from 'three';

// Seeded RNG so a scatter looks the same on every load and in the self-test.
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Poisson-style dart throw. density = candidates per unit area; radius = footprint of one
// instance (its spacing is at least 2 * radius); minSpacing raises that floor.
// rect = { x0, x1, z0, z1 }, ok(x, z) lets the caller reject spots (e.g. under the bench).
// Returns [{ x, z, rot, scale, seed }]. Brute-force spacing check: batches are a few hundred.
export function scatter({ rect, density, radius, minSpacing = 0, seed = 1, max = 400, ok = () => true }) {
  const rand = rng(seed);
  const area = (rect.x1 - rect.x0) * (rect.z1 - rect.z0);
  const tries = Math.min(20000, Math.floor(area * density));
  const gap = Math.max(minSpacing, 2 * radius);
  const out = [];
  for (let t = 0; t < tries && out.length < max; t++) {
    const x = rect.x0 + rand() * (rect.x1 - rect.x0), z = rect.z0 + rand() * (rect.z1 - rect.z0);
    if (!ok(x, z)) continue;
    if (out.some(p => (p.x - x) ** 2 + (p.z - z) ** 2 < gap * gap)) continue;
    out.push({ x, z, rot: rand() * Math.PI * 2, scale: .7 + rand() * .6, seed: rand() });
  }
  return out;
}

const up = new THREE.Vector3(0, 1, 0);
const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3(), mat = new THREE.Matrix4();
const col = new THREE.Color();

export function createInstanced({ geometry, material, capacity, parent }) {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // colour is a real per-instance attribute, so three multiplies it into the material colour
  const colors = new Float32Array(capacity * 3).fill(1);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage);
  const seeds = new Float32Array(capacity);
  geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1)); // for shaders that want per-instance variance
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false; // bounds are not kept per batch; the batch is small
  parent.add(mesh);
  let lo = Infinity, hi = -1; // dirty row range since the last flush

  const dirty = i => { lo = Math.min(lo, i); hi = Math.max(hi, i); };
  return {
    mesh,
    get count() { return mesh.count; },
    // rows [0, items.length) are written; anything past that is hidden by count
    set(items, tint = 0xffffff) {
      const n = Math.min(items.length, capacity);
      const base = col.set(tint);
      for (let i = 0; i < n; i++) {
        const it = items[i];
        pos.set(it.x, it.y ?? 0, it.z);
        quat.setFromAxisAngle(up, it.rot ?? 0);
        scl.setScalar(it.scale ?? 1);
        mat.compose(pos, quat, scl);
        mesh.instanceMatrix.array.set(mat.elements, i * 16);
        const v = .85 + .3 * (it.seed ?? .5); // brightness follows the seed: no two dust grains read identical
        colors[i * 3] = base.r * v; colors[i * 3 + 1] = base.g * v; colors[i * 3 + 2] = base.b * v;
        seeds[i] = it.seed ?? 0;
        dirty(i);
      }
      mesh.count = n;
      mesh.visible = n > 0; // count 0 must never reach the GPU as a draw
      if (n) { lo = Math.min(lo, 0); hi = Math.max(hi, n - 1); }
      this.flush();
    },
    // uploads only the changed rows; a static batch does nothing after its first flush
    flush() {
      if (hi < 0) return;
      const m = mesh.instanceMatrix, c = mesh.instanceColor, s = geometry.attributes.aSeed;
      m.clearUpdateRanges(); m.addUpdateRange(lo * 16, (hi - lo + 1) * 16); m.needsUpdate = true;
      c.clearUpdateRanges(); c.addUpdateRange(lo * 3, (hi - lo + 1) * 3); c.needsUpdate = true;
      s.clearUpdateRanges(); s.addUpdateRange(lo, hi - lo + 1); s.needsUpdate = true;
      lo = Infinity; hi = -1;
    },
    clear() {
      mesh.count = 0;
      mesh.visible = false;
    },
    dispose() {
      parent.remove(mesh);
      mesh.dispose();
    },
  };
}
