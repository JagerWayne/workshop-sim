// 3D model of one lathe tool: holder shank, insert seat, insert with clamp shoe and screw, and for the knurl and
// thread tools their head. Local frame = lathe.js buildTool(): origin = cutting tip (cm), X across the bar, Y up,
// +Z back toward the tool post. Collision stays in lathe.js and is not changed here: every part in front of the
// holder (z < reach) lies inside the cutting outline (def.edge, or rectangle(width/2, 0 to reach); the thread insert
// is a smaller shape inside its rectangle), and the holder stays within x = ±block/2 from reach to 2.6.
// Procedural, one merged mesh per material. Materials are module-level and shared; a caller disposes only geometries.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildDrillTool, createBoringBar } from './boremodels.js';

const SHANK_H = .35, INSERT_T = .12, SEAT_T = .06, SHOE_T = .03, TEETH = 24;
const MAT = {
  holder: new THREE.MeshStandardMaterial({ color: 0x334155, metalness: .5, roughness: .45 }),
  seat: new THREE.MeshStandardMaterial({ color: 0x111827, metalness: .2, roughness: .7 }),
  steel: new THREE.MeshStandardMaterial({ color: 0xaeb6bf, metalness: .85, roughness: .3 }),
};
// carbide and knurl wheels take the tool's own colour; one material per colour, shared
const colourMats = new Map();
function colourMat(color) {
  if (!colourMats.has(color)) colourMats.set(color, new THREE.MeshStandardMaterial({ color, metalness: .35, roughness: .35 }));
  return colourMats.get(color);
}

const flat = g => (g.index ? g.toNonIndexed() : g);
const rect = (hw, reach) => [[-hw, 0], [hw, 0], [hw, reach], [-hw, reach]];
// [across, along] outline of the cutting edge; the insert and the thread head are drawn inside it
const outlineOf = def => def.edge || rect(def.width / 2, def.reach);
const threadHead = def => { const h = def.width / 2; return [[-h, .25], [0, 0], [h, .25], [h, def.reach], [-h, def.reach]]; };
// a flat plate from an [across, along] outline, t thick, bottom at y0 (same frame as lathe.js: shape y -> Z)
function plate(pts, t, y0) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))), { depth: t, bevelEnabled: false });
  return g.rotateX(Math.PI / 2).translate(0, y0 + t, 0);
}
// the outline shrunk toward the tip: the origin is on every outline, so the shrunk copy stays inside it
const shrink = (pts, f) => pts.map(([a, b]) => [a * f, b * f]);
const centre = pts => { let a = 0, b = 0; for (const [x, z] of pts) { a += x; b += z; } return [a / pts.length, b / pts.length]; };
// knurl wheel: a star of TEETH points, axis along X, centred at (0, 0, reach_wheel) with its rim from z 0 to 2R
function knurlWheel(W, R) {
  const cz = R, shape = new THREE.Shape();
  for (let i = 0; i < TEETH * 2; i++) {
    const a = Math.PI * i / TEETH, r = i % 2 ? R * .84 : R;
    // shape (x, y) maps to world (Z, Y): world Z = -x, so the centre sits at x = -cz
    const x = -cz + r * Math.cos(a), y = r * Math.sin(a);
    i ? shape.lineTo(x, y) : shape.moveTo(x, y);
  }
  // ExtrudeGeometry runs along +Z; rotate it onto +X, then centre it on the tool's X
  return new THREE.ExtrudeGeometry(shape, { depth: W, bevelEnabled: false, curveSegments: 1 })
    .rotateY(Math.PI / 2).translate(-W / 2, 0, 0);
}
function bake(group, bk, colour) {
  for (const k in bk) {
    if (!bk[k].length) continue;
    const m = new THREE.Mesh(mergeGeometries(bk[k].map(flat)), k === 'insert' ? colourMat(colour) : MAT[k]);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
}

// Boring bar in the lathe's frame: boremodels.js draws the bar along +Z from the insert, so it turns a quarter about Y
// (its +Z becomes the bar axis +X, toward the free end). Its insert is square (width = reach) and sits radially below the
// cutting point, which the shift puts at the origin; the bar body lies inside the insert, as in holes.js.
function boringEngineTool(key, def) {
  const bar = createBoringBar({ bar: def.block * 10, tip: def.width * 10 }).group;
  const group = new THREE.Group();
  group.name = key;
  bar.rotation.y = Math.PI / 2;
  bar.position.set(-def.width / 2, 0, -def.width);
  group.add(bar);
  return group;
}
// the lathe tool's 3D model; drill and boring bar come from boremodels.js, in the engine frame (x = the bar axis,
// z = the radius, the cutting point at the origin)
export function buildLatheTool(key, def) {
  if (def.kind === 'drill') return buildDrillTool(key, { diameter: def.width * 10 });
  if (def.kind === 'boring') return boringEngineTool(key, def);
  const group = new THREE.Group();
  group.name = key;
  const bk = { holder: [], seat: [], steel: [], insert: [] };
  const reach = def.reach, block = def.block;

  // holder shank: from the reach back to the tool post (2.6 cm from the tip)
  bk.holder.push(new THREE.BoxGeometry(block, SHANK_H, 2.6 - reach).translate(0, 0, (reach + 2.6) / 2));

  if (def.kind === 'knurl') {
    // wheel on an axle, carried by a bracket that stays inside the cutting outline (z reach-0.2 .. reach)
    const W = def.width, R = .2;
    bk.insert.push(knurlWheel(W, R));
    bk.steel.push(new THREE.CylinderGeometry(.035, .035, W * .96, 12).rotateZ(Math.PI / 2).translate(0, 0, R)); // inside the wheel's width: the outline stays truthful
    bk.holder.push(new THREE.BoxGeometry(W * .9, .24, reach - 2 * R).translate(0, 0, (2 * R + reach) / 2));
  } else {
    const pts = def.kind === 'thread' ? threadHead(def) : outlineOf(def);
    const [cx, cz] = centre(pts);
    bk.seat.push(plate(shrink(pts, .9), SEAT_T, -INSERT_T / 2 - SEAT_T));      // seat under the insert
    bk.insert.push(plate(pts, INSERT_T, -INSERT_T / 2));                     // the insert itself
    bk.steel.push(plate(shrink(pts, .6), SHOE_T, INSERT_T / 2));              // clamp shoe on top
    // clamp screw through the shoe, head above it
    bk.steel.push(new THREE.CylinderGeometry(.04, .04, .05, 12).translate(cx, INSERT_T / 2 + SHOE_T + .025, cz));
  }
  bake(group, bk, def.color);
  return group;
}
