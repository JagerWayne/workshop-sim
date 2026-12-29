// 3D models of the hand tools on the lathe: outside tools (gouge, skew, parting, scraper) on a tool rest, the drill on the
// axis, the inside tools (hollow, inside scraper) entering from the free end, and the sandpaper strip.
// Procedural, one merged mesh per material per tool. Each tool is built at the size chosen in config.js (HAND_TOOLS);
// a tool is rebuilt when its size changes, and all of them when the bar's scale (k) changes. set() only moves
// and toggles the parts. Bar axis = +X, chuck at x = 0, operator at +Z, up +Y. Lengths are view units (cm / k).
// buildHandTool() makes one tool at true size for display (see the toolbox).
import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DATA, plain } from './data.js';
import { HAND_TOOLS } from './config.js';
import { SAND_W } from './handtools.js';

const HM = plain(DATA.tools.handModel);
const MAT = {
  wood: new THREE.MeshStandardMaterial({ color: HM.wood, roughness: .6 }),
  brass: new THREE.MeshStandardMaterial({ color: HM.brass, metalness: .9, roughness: .3 }),
  steel: new THREE.MeshStandardMaterial({ color: HM.steel, metalness: .85, roughness: .3 }),
  rest: new THREE.MeshStandardMaterial({ color: HM.rest, metalness: .3, roughness: .6 }),
  paper: new THREE.MeshStandardMaterial({ color: HM.paper, roughness: .95, side: THREE.DoubleSide }),
  ink: new THREE.MeshStandardMaterial({ color: DATA.tools.hand.marker.color, roughness: .4 }), // the blue marker's body
};
// Fixed proportions, in cm (scaled by 1 / k like the rest). Blade = the cutting part; handle profile = [radius, fraction of length].
const BLADE_L = .5, BLADE_H = .5, FERRULE_L = .35, FERRULE_R = .24, SHANK_R = .13, REST_TOP = -.3, REST_R = .12;
const BIT_L = 2.5; // drill bit length, cm, in the standalone model
const HANDLE = [[0, 0], [.22, 0], [.3, .08], [.42, .3], [.36, .55], [.42, .8], [.3, .92], [.3, .97], [0, 1]];

// Radial offset of the cutting edge at x from the tip (view units). Same shape rule as prof() in js/handtools.js.
function edge(shape, w, x) {
  if (shape === 'round') { const a = Math.min(1, Math.abs(x) / w); return w * (1 - Math.sqrt(1 - a * a)); }
  if (shape === 'bevel') return .35 * Math.max(0, x);
  return 0;
}
// Blade as the convex hull of its edge profile and its back; sign -1 for the inside tools (edge at -Z side of the bore wall).
function blade(shape, w, lb, bh, sign) {
  const pts = [];
  for (let i = 0; i <= 8; i++) {
    const x = -w + 2 * w * i / 8, p = sign * edge(shape, w, x);
    for (const y of [-bh / 2, bh / 2]) pts.push(new THREE.Vector3(x, y, p));
  }
  for (const x of [-w, w]) for (const y of [-bh / 2, bh / 2]) pts.push(new THREE.Vector3(x, y, sign * lb));
  return new ConvexGeometry(pts);
}
// cylinder of radius r from a to b along axis 'x' or 'z'
function seg(r, a, b, axis) {
  const g = new THREE.CylinderGeometry(r, r, b - a, 16, 1).translate(0, (a + b) / 2, 0);
  return axis === 'x' ? g.rotateZ(-Math.PI / 2) : g.rotateX(Math.PI / 2);
}
// turned handle from a0 along axis, length len (view units), radii scaled by u
function handle(u, len, a0, axis) {
  const g = new THREE.LatheGeometry(HANDLE.map(([r, t]) => new THREE.Vector2(r * u, t * len)), 24);
  return axis === 'x' ? g.rotateZ(-Math.PI / 2).translate(a0, 0, 0) : g.rotateX(Math.PI / 2).translate(0, 0, a0);
}
// one helix strand along X from 0 to 1: the drill's flutes
class Helix extends THREE.Curve {
  constructor(R, phase) { super(); this.R = R; this.phase = phase; }
  getPoint(t, out = new THREE.Vector3()) {
    const a = 2 * Math.PI * 3 * t + this.phase;
    return out.set(t, Math.cos(a) * this.R, Math.sin(a) * this.R);
  }
}
const noIndexUV = g => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); return g; };
function bake(parent, bk) {
  for (const key in bk) {
    if (!bk[key].length) continue;
    const m = new THREE.Mesh(mergeGeometries(bk[key].map(noIndexUV)), MAT[key]);
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
  }
}
const bucket = () => ({ wood: [], brass: [], steel: [], rest: [], paper: [], ink: [] });

// The blue marker as a pen, standing on its tip at the origin and pointing up +Y. w = half tip width (view units).
function pen(u, w) {
  const TIP = .5 * u, R = Math.max(.2 * u, 1.3 * w), H = 2.4 * u;
  const bk = bucket(), g = new THREE.Group();
  bk.steel.push(new THREE.CylinderGeometry(w, 0, TIP, 12).translate(0, TIP / 2, 0));
  bk.ink.push(new THREE.CylinderGeometry(R, R, H, 20).translate(0, TIP + H / 2, 0));
  bake(g, bk);
  return g;
}

// Sandpaper strip: an arc of the bar's front, unit radius and length. Each ring of vertices takes the bar's radius there.
const sandGeo = (() => {
  const half = Math.PI / 3;
  return new THREE.CylinderGeometry(1, 1, 1, 32, 32, true, -half, 2 * half).rotateZ(Math.PI / 2);
})();

// The tool rest: bar parallel to X, on a post standing on the bed ways (y = -2.9), with a base. Built per k.
function restGroup(u) {
  const g = new THREE.Group(), rk = bucket(), postTop = REST_TOP * u - 2 * REST_R, H = postTop + 2.9;
  rk.rest.push(seg(REST_R, -.9, .9, 'x').translate(0, REST_TOP * u - REST_R, 0));
  rk.rest.push(new THREE.BoxGeometry(.22, H, .22).translate(0, -2.9 + H / 2, 0));
  rk.rest.push(new THREE.BoxGeometry(.9, .15, .9).translate(0, -2.825, 0));
  bake(g, rk);
  return g;
}

// One tool on the bar at scale u (= 1 / k), from its size in HAND_TOOLS. Returns { group, rest, place(s), restX }.
function makeTool(key, u) {
  const T = HAND_TOOLS[key];
  const LB = BLADE_L * u, BH = BLADE_H * u, SR = SHANK_R * u, FR = FERRULE_R * u, FL = FERRULE_L * u;
  const HL = HM.handleLength * u, SL = HM.shankLength * u;

  // Blue marker: stands on the surface at its tip; no rest, nothing to pivot.
  if (key === 'marker') {
    const p = pen(u, T.tip.w * u);
    return { group: p, rest: false, place(s) { p.position.set(s.z, 0, s.r); } };
  }

  // Outside tools: blade at the contact point; the shank pivots at the blade's back so it lies on the rest.
  if (['gouge', 'skew', 'parting', 'scraper'].includes(key)) {
    const w = T.tip.w * u;
    const g = new THREE.Group(), pivot = new THREE.Group();
    pivot.position.z = LB;
    g.add(pivot);
    const bk = bucket(), pk = bucket();
    bk.steel.push(blade(T.tip.shape, w, LB, BH, 1));
    pk.steel.push(seg(SR, 0, SL, 'z'));
    pk.brass.push(seg(FR, SL, SL + FL, 'z'));
    pk.wood.push(handle(u, HL, SL + FL, 'z'));
    bake(g, bk); bake(pivot, pk);
    return {
      group: g, rest: true,
      place(s) {
        g.position.set(s.z, 0, s.r);
        g.rotation.y = -(s.angle || 0) * Math.PI / 180;   // turned about the tip, as handtools.js turns the outline
        // the shank runs from the blade back to the rest's top, so it lies on the rest
        pivot.rotation.x = Math.atan2(-(REST_TOP * u + SR), Math.max(s.rest - s.r - LB, .2 * u));
      },
      restX: s => s.z,
    };
  }

  // Drill: twisted bit from the tip (x = z) to the free end, then chuck and handle on the axis.
  if (key === 'drill') {
    const w = T.tip.w * u, tip = w;
    const g = new THREE.Group(), bit = new THREE.Group(), chuck = new THREE.Group();
    const bk = bucket(), bitK = bucket(), ck = bucket();
    // point at the tip (x = 0), base at x = tip where the shaft starts; the shaft and flutes scale along X with the hole's depth
    bk.steel.push(new THREE.CylinderGeometry(0, w, tip, 16).rotateZ(Math.PI / 2).translate(tip / 2, 0, 0));
    bitK.steel.push(seg(w, 0, 1, 'x'));
    bitK.steel.push(new THREE.TubeGeometry(new Helix(.8 * w, 0), 60, .2 * w, 6, false));
    bitK.steel.push(new THREE.TubeGeometry(new Helix(.8 * w, Math.PI), 60, .2 * w, 6, false));
    bake(g, bk);
    bake(bit, bitK);
    g.add(bit);
    ck.brass.push(seg(.45 * u, 0, .8 * u, 'x'));
    ck.wood.push(handle(u, HL, .8 * u, 'x'));
    bake(chuck, ck);
    g.add(chuck);
    return {
      group: g, rest: false,
      place(s) {
        g.position.set(s.z, 0, 0);
        const L = Math.max(s.end - s.z, tip + .01 * u);
        bit.position.x = tip; bit.scale.x = L - tip;
        chuck.position.x = L;
      },
    };
  }

  // Inside tools: shank along the axis from the tip to the free end, a short arm out to the contact point,
  // handle beyond the free end. The rest stands just past the free end.
  const w = T.tip.w * u, rr = .8 * T.shank * u;
  const g = new THREE.Group(), arm = new THREE.Group(), cut = new THREE.Group(), ext = new THREE.Group();
  const bk = bucket(), ak = bucket(), sk = bucket(), hk = bucket();
  bk.steel.push(blade(T.tip.shape, w, LB, BH, -1));
  bake(cut, bk);
  ak.steel.push(seg(rr, 0, 1, 'z'));
  bake(arm, ak);
  sk.steel.push(seg(rr, 0, 1, 'x'));
  bake(ext, sk);
  hk.brass.push(seg(FR, 0, FL, 'x'));
  hk.wood.push(handle(u, HL, FL, 'x'));
  const hG = new THREE.Group();
  bake(hG, hk);
  g.add(cut, arm, ext, hG);
  return {
    group: g, rest: true,
    place(s) {
      const L = Math.max(s.end - s.z, .01 * u);
      g.position.set(s.z, 0, 0);
      cut.position.set(0, 0, s.r);
      arm.scale.z = Math.max(s.r - LB, .01 * u);
      ext.scale.x = L; hG.position.x = L;
    },
    restX: s => s.end + .6 * u,
  };
}

// A hand tool at true size (cm) for display: lying flat (Y up), tip at the origin, handle toward +Z.
// Not in the bar's scale: the caller owns the group and disposes its geometries.
export function buildHandTool(key, def) {
  const g = new THREE.Group();
  g.name = key;
  const w = def.tip.w, sr = def.shank ? .8 * def.shank : SHANK_R;
  if (key === 'marker') { const p = pen(1, w); p.rotation.x = Math.PI / 2; g.add(p); return g; } // lies along +Z, tip at the origin, as the other hand tools
  if (key === 'drill') {
    // the drill is built along +X (as on the bar), then turned so its handle points to +Z
    const bk = bucket(), bitK = bucket(), ck = bucket(), bit = new THREE.Group(), chuck = new THREE.Group();
    bk.steel.push(new THREE.CylinderGeometry(0, w, w, 16).rotateZ(Math.PI / 2).translate(w / 2, 0, 0));
    const lay = new THREE.Group(); // turned inside g, so a caller that turns g does not undo it
    g.add(lay);
    bake(lay, bk);
    bitK.steel.push(seg(w, 0, 1, 'x'));
    bitK.steel.push(new THREE.TubeGeometry(new Helix(.8 * w, 0), 60, .2 * w, 6, false));
    bitK.steel.push(new THREE.TubeGeometry(new Helix(.8 * w, Math.PI), 60, .2 * w, 6, false));
    bake(bit, bitK);
    bit.position.x = w; bit.scale.x = BIT_L - w;
    lay.add(bit);
    ck.brass.push(seg(.45, 0, .8, 'x'));
    ck.wood.push(handle(1, HM.handleLength, .8, 'x'));
    bake(chuck, ck);
    chuck.position.x = BIT_L;
    lay.add(chuck);
    lay.rotation.y = -Math.PI / 2; // +X -> +Z
    return g;
  }
  const bk = bucket();
  bk.steel.push(blade(def.tip.shape, w, BLADE_L, BLADE_H, 1));
  // shank behind the blade, ferrule, handle (inside tools: the bore shank's radius)
  bk.steel.push(seg(sr, 0, HM.shankLength, 'z').translate(0, 0, BLADE_L));
  bk.brass.push(seg(FERRULE_R, HM.shankLength, HM.shankLength + FERRULE_L, 'z').translate(0, 0, BLADE_L));
  bk.wood.push(handle(1, HM.handleLength, HM.shankLength + FERRULE_L, 'z').translate(0, 0, BLADE_L));
  bake(g, bk);
  return g;
}

export function createHandModels(parent) {
  const root = new THREE.Group();
  parent.add(root);
  let holder = null, built = 0, parts = {}, sigs = {}, restG = null;
  const sand = new THREE.Mesh(sandGeo.clone(), MAT.paper);
  sand.frustumCulled = false; // its shape changes under the fingers
  sand.castShadow = true; sand.receiveShadow = true;
  sand.visible = false;
  root.add(sand);

  // what a tool's mesh depends on: its tip (width, shape) and bore shank; a change rebuilds that tool only
  const sig = key => { const T = HAND_TOOLS[key]; return `${T.tip.w}|${T.tip.shape}|${T.shank ?? ''}`; };
  const dropTool = key => {
    const p = parts[key];
    if (!p) return;
    p.group.removeFromParent();
    p.group.traverse(o => o.geometry?.dispose());
    delete parts[key];
  };
  // all tools and the rest at the bar's scale k (the tools are rebuilt on their next use)
  function build(k) {
    if (holder) { root.remove(holder); holder.traverse(o => o.geometry?.dispose()); }
    holder = new THREE.Group(); root.add(holder);
    parts = {}; sigs = {};
    restG = restGroup(1 / k);
    holder.add(restG);
  }
  function ensure(key, k) {
    const s = sig(key);
    if (parts[key] && sigs[key] === s) return parts[key];
    dropTool(key);
    const p = makeTool(key, 1 / k);
    holder.add(p.group);
    parts[key] = p; sigs[key] = s;
    return p;
  }

  return {
    set(s) {
      if (s && s.tool !== 'sand' && s.k !== built) { build(s.k); built = s.k; }
      for (const key in parts) parts[key].group.visible = false;
      sand.visible = false;
      if (restG) restG.visible = false;
      if (!s) return;
      if (s.tool === 'sand') {
        const base = sandGeo.attributes.position, pos = sand.geometry.attributes.position, n = s.strip.length - 1;
        for (let i = 0; i < pos.count; i++) {
          const R = s.strip[Math.round((base.getX(i) + .5) * n)] * 1.005 + .005;
          pos.setXYZ(i, base.getX(i), base.getY(i) * R, base.getZ(i) * R);
        }
        pos.needsUpdate = true;
        sand.geometry.computeVertexNormals();
        sand.position.set(s.z, 0, 0);
        sand.scale.set(SAND_W / s.k, 1, 1);
        sand.visible = true;
        return;
      }
      if (!HAND_TOOLS[s.tool]) return;
      const p = ensure(s.tool, s.k);
      p.group.visible = true;
      p.place(s);
      if (p.rest) {
        restG.visible = true;
        restG.position.set(p.restX(s), 0, s.rest);
      }
    },
    dispose() {
      if (holder) { root.remove(holder); holder.traverse(o => o.geometry?.dispose()); holder = null; }
      sand.geometry.dispose();
      restG = null; parts = {}; sigs = {}; built = 0;
      root.removeFromParent();
    },
  };
}
