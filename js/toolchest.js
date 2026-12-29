// The tool chest: a closed box with a lid and a TOOLS label, on a wall shelf above the back of the lathe (below the bar it
// would be hidden by the bed), with tool handles peeking out of one end. A tap (not an orbit drag or a pinch) plays a short lid-open and then calls onOpen(). It lives in
// world space, outside the lathe group, so the carriage and the chuck never move it. A few merged meshes, so it is cheap.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const W = 4.4, D = 1.7;                  // cm: width across x, depth along z (the box and the lid)
const BODY = 1.4, LID = .8, CARRY = .2;  // body height, lid height, carry handle above the lid: total 2.4 cm
const FLOOR = 2.6;                       // the shelf top: above the biggest bar as drawn, so the default view sees the box
// behind the lathe (bench back edge z -2.6); x near the spindle line
const SPOT = { x: .6, z: -3.55 };
const OPEN = 1.7, OPEN_TIME = .35;       // lid angle (radians) and the time the lift takes (seconds)
const TAP_MOVE = 8, TAP_MS = 500;        // px of drag and ms of hold that still count as a tap

const MAT = {
  paint: new THREE.MeshStandardMaterial({ color: 0xb3301f, metalness: .15, roughness: .55 }), // red, like the tool cabinet
  steel: new THREE.MeshStandardMaterial({ color: 0xaeb6bf, metalness: .85, roughness: .3 }),
  black: new THREE.MeshStandardMaterial({ color: 0x16181b, metalness: .05, roughness: .55 }), // tool grips
};
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
// a cylinder along x, centred at (x, y, z). Along z it would poke into the bench behind the lathe (the gap is only ~2 cm deep)
const rodX = (r, h, x, y, z) => new THREE.CylinderGeometry(r, r, h, 8).rotateZ(Math.PI / 2).translate(x, y, z);
// one merged mesh per material, cast and receive shadows
function bake(parent, geos, mat) {
  const m = new THREE.Mesh(mergeGeometries(geos), mat);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  geos.forEach(g => g.dispose());
  return m;
}
function labelTexture() {
  const cv = Object.assign(document.createElement('canvas'), { width: 384, height: 128 });
  const g = cv.getContext('2d');
  g.fillStyle = '#f8fafc'; g.fillRect(0, 0, 384, 128);
  g.fillStyle = '#0f172a'; g.font = 'bold 84px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('TOOLS', 192, 68);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function createToolChest({ scene, camera, renderer, onOpen = () => {}, blocked = () => false }) {
  const dom = renderer.domElement;
  const group = new THREE.Group();
  scene.add(group);

  // static body, and three tool grips peeking out of the right-hand end, under the lid
  bake(group, [box(W, BODY, D, 0, BODY / 2, 0)], MAT.paint);
  const gx = W / 2 - .3; // each grip starts inside the wall
  // the dark floor of the tray shows when the lid is up (hidden by the lid when closed)
  bake(group, [rodX(.11, .9, gx + .45, BODY - .3, 0), rodX(.11, .7, gx + .35, BODY - .6, 0), rodX(.11, .8, gx + .4, BODY - .9, 0), box(W - .4, .03, D - .4, 0, BODY, 0)], MAT.black);

  // the shelf under the box, on two brackets, so it does not hang in the air
  bake(group, [box(W + 1, .25, D + .3, 0, -.125, -.1), box(.2, 1.1, .2, -W * .35, -.8, -D / 2), box(.2, 1.1, .2, W * .35, -.8, -D / 2)], MAT.black);

  // the lid: pivots on its back top edge; its front face carries the label, and a carry handle sits on top
  const lid = new THREE.Group();
  lid.position.set(0, BODY, -D / 2);
  group.add(lid);
  bake(lid, [box(W, LID, D, 0, LID / 2, D / 2)], MAT.paint);
  bake(lid, [box(W * .4, .08, .12, 0, LID + CARRY, D / 2), box(.1, CARRY, .1, -W * .2, LID + CARRY / 2, D / 2), box(.1, CARRY, .1, W * .2, LID + CARRY / 2, D / 2)], MAT.steel);
  const labelMat = new THREE.MeshStandardMaterial({ map: labelTexture(), roughness: .5 });
  const label = new THREE.Mesh(new THREE.PlaneGeometry(W * .7, LID * .6).translate(0, LID / 2, D + .01), labelMat);
  lid.add(label);

  // the parts a tap can hit (the scene's first mesh under the pointer must be one of these)
  const parts = new Set();
  group.traverse(o => { if (o.isMesh) parts.add(o); });

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let opening = false, fired = false, t = 0, ptr = null, count = 0;
  place();

  // the chest stands on its shelf behind the lathe (both lathes use the same spot)
  function place() { group.position.set(SPOT.x, FLOOR, SPOT.z); }

  // the lid rises with an ease, then onOpen fires once; the lid stays up until the chest is shown again
  function update(dt) {
    if (!opening || fired) return;
    t = Math.min(OPEN_TIME, t + dt);
    const k = t / OPEN_TIME, e = k * k * (3 - 2 * k);
    lid.rotation.x = -OPEN * e; // negative: the front edge rises, the lid swings back
    if (t >= OPEN_TIME) { fired = true; onOpen(); }
  }

  // hidden: no taps; shown again after a hide: the lid is closed
  function setVisible(b) {
    if (b && !group.visible) { lid.rotation.x = 0; opening = false; fired = false; t = 0; }
    group.visible = b;
  }

  // ray from the tap onto the chest; the first mesh the ray meets must be the chest, so a lathe part in front blocks it
  function pick(x, y) {
    if (!group.visible || opening || blocked()) return;
    const r = dom.getBoundingClientRect();
    ndc.set((x - r.left) / r.width * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const first = ray.intersectObjects(scene.children, true).find(h => h.object.isMesh);
    if (first && parts.has(first.object)) { opening = true; t = 0; }
  }

  const down = e => {
    count++;
    if (count === 1 && group.visible) ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
    else if (ptr) ptr.moved = Infinity; // a second finger: a pinch, not a tap
  };
  const move = e => {
    if (!ptr || e.pointerId !== ptr.id) return;
    ptr.moved += Math.abs(e.clientX - ptr.x) + Math.abs(e.clientY - ptr.y);
    ptr.x = e.clientX; ptr.y = e.clientY;
  };
  const up = e => {
    count = Math.max(0, count - 1);
    if (!ptr || e.pointerId !== ptr.id) return;
    const tap = e.type === 'pointerup' && count === 0 && ptr.moved < TAP_MOVE && performance.now() - ptr.t < TAP_MS;
    ptr = null;
    if (tap) pick(e.clientX, e.clientY);
  };
  dom.addEventListener('pointerdown', down);
  dom.addEventListener('pointermove', move);
  dom.addEventListener('pointerup', up);
  dom.addEventListener('pointercancel', up);

  function dispose() {
    dom.removeEventListener('pointerdown', down);
    dom.removeEventListener('pointermove', move);
    dom.removeEventListener('pointerup', up);
    dom.removeEventListener('pointercancel', up);
    scene.remove(group);
    group.traverse(o => o.geometry?.dispose());
    labelMat.map.dispose();
    labelMat.dispose();
  }

  return { place, update, setVisible, dispose };
}
