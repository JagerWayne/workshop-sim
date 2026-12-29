// 3D tool box: every lathe and hand tool in every size, on two trays in the scene ("Lathe" and "Hand"). A row per tool,
// a column per size; each compartment holds the tool's 3D model and a dimension plate (one canvas atlas per tray).
// Built on the first open and hidden when closed. While open, the camera looks down into the tray and the orbit
// controls are off: a tap picks a compartment (drags and pinches scroll and zoom), and the DOM list below the view
// does the same with real buttons. The printed width is the cutting width for the current bar (K, config.js).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DATA, plain } from './data.js';
import { K, toolAt, sizeIds } from './config.js';
import { buildLatheTool } from './lathemodels.js';
import { buildHandTool } from './handmodels.js';

const KINDS = ['lathe', 'hand'];
const TOOLS = { lathe: plain(DATA.tools.lathe), hand: plain(DATA.tools.hand) };
const TITLE = { lathe: 'Lathe', hand: 'Hand' };
const CELL_W = 6.2, CELL_D = 4.4;        // compartment, cm (x across the tray, z along it)
const TOOL_Z = .3, PLATE_Z = 2.85, PLATE_H = 1.3, PLATE_INSET = .2; // tool and plate place inside a compartment (cm)
const LIFT = { lathe: .2, hand: .45 };   // tool origin above the tray floor (cm)
const BOX = { x: 0, y: -4.1, zNear: 6 }; // the trays stand on the floor in front of the bench: their near edge at z 6, clear of the chip tray (z 3.2 to 4.2)
const TILE = { w: 600, h: 134 };         // atlas pixels per plate (4.5 : 1, like the plate)
const ATLAS_MAX = 4096;                  // the widest texture many phones take: a tray with more columns is drawn smaller (scale)
const FIT_W = CELL_W * 4 + 1.6;          // the width a 4-size tray needs on screen
const ELEV = 1.0, DIR = new THREE.Vector3(0, Math.sin(ELEV), Math.cos(ELEV)); // camera from above and the front
const SPOT = 220;
const MIN_ZOOM = .45;                    // 1 = the whole tray fits the width; smaller zooms in

const tray = new THREE.MeshStandardMaterial({ color: 0x9a7650, roughness: .8 }); // wood, so the dark holders stand out
const ring = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
const norm = g => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); return g; };
const mmOf = (kind, def) => kind === 'hand' ? 2 * def.tip.w * 10 : (def.noseRadius ?? def.width) * K * 10;
const fmt = v => String(Number(v.toFixed(1)));
const sizeText = (kind, def) => `${def.noseRadius !== undefined ? 'R ' : ''}${fmt(mmOf(kind, def))} mm`;
const titleOf = (kind, key) => kind === 'lathe' ? TOOLS.lathe[key].name : TOOLS.hand[key].label;
const hex = c => `#${c.toString(16).padStart(6, '0')}`;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

// Builds one tray: the tools (merged per material), the plates (one textured quad each), the walls and the highlight.
function buildTray(kind, renderer) {
  const keys = Object.keys(TOOLS[kind]);
  const rows = keys.length, cols = Math.max(1, ...keys.map(k => sizeIds(kind, k).length));
  const W = cols * CELL_W, D = rows * CELL_D;
  const oz = BOX.zNear + D / 2; // the tray's centre along z
  const group = new THREE.Group();
  group.position.set(BOX.x, BOX.y, oz);
  group.visible = false;
  const cells = [], byMat = new Map(), walls = [];
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

  keys.forEach((key, r) => {
    const ids = sizeIds(kind, key), list = ids.length ? ids : [undefined];
    list.forEach((id, c) => {
      const def = toolAt(kind, key, id);
      const x0 = -W / 2 + c * CELL_W, z0 = -D / 2 + r * CELL_D;
      const obj = kind === 'lathe' ? buildLatheTool(key, def) : buildHandTool(key, def);
      // lathe: the holder runs along +Z; hand: the tool lies along +X (handle to +X)
      // the drill is about 12.5 cm long, along the tray's x: scaled to its compartment, tip at the left edge
      if (kind === 'lathe' && def.kind === 'drill') { obj.scale.setScalar(Math.min(1, (CELL_W - .6) / 12.5)); obj.position.set(x0 + .3, LIFT.lathe, z0 + TOOL_Z); }
      else if (kind === 'lathe' && def.kind === 'boring') obj.position.set(x0 + .6, LIFT.lathe, z0 + TOOL_Z);
      else if (kind === 'lathe') obj.position.set(x0 + CELL_W / 2, LIFT.lathe, z0 + TOOL_Z);
      else { obj.rotation.y = Math.PI / 2; obj.position.set(x0 + TOOL_Z, LIFT.hand, z0 + CELL_D * .4); }
      obj.updateMatrixWorld(true);
      obj.traverse(m => {
        if (!m.isMesh) return;
        const g = norm(m.geometry.applyMatrix4(m.matrixWorld));
        if (!byMat.has(m.material)) byMat.set(m.material, []);
        byMat.get(m.material).push(g);
        if (g !== m.geometry) m.geometry.dispose();
      });
      obj.traverse(m => m.geometry?.dispose());
      cells.push({ key, id, def, x0, z0, row: r, col: c, btn: null });
    });
  });
  for (const [mat, geos] of byMat) {
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    geos.forEach(g => g.dispose());
  }

  // the tray: floor, four walls and the dividers, one merged mesh
  walls.push(box(W + .6, .2, D + .6, 0, -.1, 0));
  walls.push(box(W + .6, .9, .2, 0, .45, -D / 2 - .1), box(W + .6, .9, .2, 0, .45, D / 2 + .1));
  walls.push(box(.2, .9, D, -W / 2 - .1, .45, 0), box(.2, .9, D, W / 2 + .1, .45, 0));
  for (let c = 1; c < cols; c++) walls.push(box(.08, .18, D, -W / 2 + c * CELL_W, .09, 0));
  for (let r = 1; r < rows; r++) walls.push(box(W, .18, .08, 0, .09, -D / 2 + r * CELL_D)); // low, or it hides the plate behind it
  const trayMesh = new THREE.Mesh(mergeGeometries(walls), tray);
  trayMesh.castShadow = trayMesh.receiveShadow = true;
  group.add(trayMesh);
  walls.forEach(g => g.dispose());

  // the plates: one quad per compartment, all on one atlas texture
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, ATLAS_MAX / (cols * TILE.w));
  canvas.width = Math.round(cols * TILE.w * scale); canvas.height = Math.round(rows * TILE.h * scale);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const plateMat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: .35, roughness: .6 });
  const P = [], U = [], N = [];
  for (const cell of cells) {
    const { row: r, col: c } = cell;
    const xa = cell.x0 + PLATE_INSET, xb = cell.x0 + CELL_W - PLATE_INSET;
    const za = cell.z0 + PLATE_Z, zb = za + PLATE_H;
    const u0 = c / cols, u1 = (c + 1) / cols, v0 = 1 - (r + 1) / rows, v1 = 1 - r / rows;
    // text reads from the front: the top of the tile lies toward the back (-z)
    const q = [[xa, zb, u0, v0], [xb, zb, u1, v0], [xb, za, u1, v1], [xa, za, u0, v1]];
    for (const i of [0, 1, 2, 0, 2, 3]) { P.push(q[i][0], .01, q[i][1]); U.push(q[i][2], q[i][3]); N.push(0, 1, 0); }
    cell.tile = { c, r };
  }
  const plateGeo = new THREE.BufferGeometry();
  plateGeo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  plateGeo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  plateGeo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  const plates = new THREE.Mesh(plateGeo, plateMat);
  group.add(plates);

  // the highlight: a ring around the chosen compartment
  const fw = CELL_W - .1, fd = CELL_D - .1, t = .12;
  const frame = mergeGeometries([box(fw, .05, t, 0, 0, -fd / 2 + t / 2), box(fw, .05, t, 0, 0, fd / 2 - t / 2),
    box(t, .05, fd, -fw / 2 + t / 2, 0, 0), box(t, .05, fd, fw / 2 - t / 2, 0, 0)]);
  const hi = new THREE.Mesh(frame, ring);
  hi.visible = false;
  group.add(hi);

  return { kind, group, cells, rows, cols, W, D, oz, canvas, scale, tex, hi, cur: NaN };
}

// paints one plate's text into its tile and redraws the atlas (called on build and whenever K changes)
function paint(d) {
  const ctx = d.canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, d.canvas.width, d.canvas.height);
  ctx.setTransform(d.scale, 0, 0, d.scale, 0, 0); // tiles are drawn in TILE pixels, the atlas may be smaller
  for (const cell of d.cells) {
    if (!cell.tile) continue;
    const x = cell.tile.c * TILE.w, y = cell.tile.r * TILE.h;
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(x, y, TILE.w, TILE.h);
    ctx.fillStyle = cell.def.color !== undefined ? hex(cell.def.color) : '#aeb6bf'; // hand tools have no colour: steel
    ctx.fillRect(x, y, 40, TILE.h);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 54px Inter, system-ui, sans-serif';
    ctx.fillText(titleOf(d.kind, cell.key).toUpperCase(), x + 60, y + 58);
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 60px Inter, system-ui, sans-serif';
    ctx.fillText(sizeText(d.kind, cell.def), x + 60, y + 118);
  }
  d.tex.needsUpdate = true;
}

export function createToolBox({ scene, camera, controls, renderer, view, onPick, isCurrent }) {
  const dom = renderer.domElement;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(BOX.y + .4));
  const spot = new THREE.SpotLight(0xfff1dc, 0, 0, .6, .8, 1.6);  // lights the trays only while open (intensity 0 when closed)
  spot.position.set(BOX.x, BOX.y + 24, BOX.zNear + 25);
  spot.target.position.set(BOX.x, BOX.y, BOX.zNear + 17);
  scene.add(spot, spot.target);

  let trays = null, overlay = null, active = null, saved = null;
  let scroll = 0, panX = 0, zoom = 1, paintedK = null, pinch0 = 0, zoom0 = 1;
  const ptrs = new Map();
  let down = null;

  const tanV = () => Math.tan(camera.fov * Math.PI / 360);
  const aspect = () => Math.max(.2, view.clientWidth / Math.max(1, view.clientHeight)); // the view's, not the canvas: it resizes a frame later
  const dist = () => (FIT_W / 2) / (tanV() * aspect()) * zoom;
  // share of the canvas the list and buttons lie over, at the bottom: the tray is framed in what is left above
  const covered = () => Math.min(.7, overlay.root.offsetHeight / Math.max(1, dom.clientHeight));
  const cmPerPx = () => 2 * dist() * tanV() / Math.max(1, dom.clientHeight);
  const spread = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };

  // the camera looks down into the active tray; scroll and pan are clamped to the tray
  function applyCamera() {
    const d = trays[active], dz = dist(), cover = covered(), halfV = dz * tanV() * (1 - cover), halfH = dz * tanV() * aspect();
    const limX = Math.max(0, d.W / 2 - halfH), limZ = Math.max(0, d.D / 2 - halfV);
    scroll = Math.max(-limZ, Math.min(limZ, scroll));
    panX = Math.max(-limX, Math.min(limX, panX));
    const t = new THREE.Vector3(BOX.x + panX, BOX.y + .4, d.oz + scroll + dz * tanV() * cover);
    camera.position.copy(t).addScaledVector(DIR, dz);
    camera.lookAt(t);
    controls.target.copy(t);
  }

  // which compartment a tap landed on: a ray onto the tray's plane, then the compartment's rectangle
  function pick(x, y) {
    const r = dom.getBoundingClientRect();
    ndc.set((x - r.left) / r.width * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (!ray.ray.intersectPlane(floor, hit)) return;
    const d = trays[active], lx = hit.x - BOX.x, lz = hit.z - d.oz;
    const cell = d.cells.find(c => lx >= c.x0 && lx < c.x0 + CELL_W && lz >= c.z0 && lz < c.z0 + CELL_D);
    if (cell) onPick(active, cell.key, cell.id);
  }

  dom.addEventListener('pointerdown', e => {
    if (!active) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) down = { id: e.pointerId, t: performance.now(), moved: 0, x: e.clientX, y: e.clientY };
    else if (down) down.moved = Infinity; // a second finger: a pinch, not a tap
    if (ptrs.size === 2) { pinch0 = spread(); zoom0 = zoom; }
  });
  dom.addEventListener('pointermove', e => {
    const p = ptrs.get(e.pointerId);
    if (!active || !p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size >= 2) {
      const s = spread();
      if (pinch0 > 0 && s > 0) zoom = Math.max(MIN_ZOOM, Math.min(1, zoom0 * pinch0 / s));
      if (down) down.moved = Infinity;
      return;
    }
    if (down?.id === e.pointerId) down.moved += Math.abs(dx) + Math.abs(dy);
    const k = cmPerPx();
    panX -= dx * k; scroll -= dy * k;
  });
  const end = e => {
    if (!ptrs.delete(e.pointerId)) return;
    if (!active || !down || down.id !== e.pointerId) return;
    if (ptrs.size === 0) {
      const tap = e.type === 'pointerup' && down.moved < 8 && performance.now() - down.t < 700;
      if (tap) pick(e.clientX, e.clientY);
      down = null;
    }
  };
  dom.addEventListener('pointerup', end);
  dom.addEventListener('pointercancel', end);
  dom.addEventListener('wheel', e => { if (!active) return; e.preventDefault(); scroll += e.deltaY * cmPerPx(); }, { passive: false });
  document.addEventListener('keydown', e => { if (active && e.key === 'Escape') close(); });

  function showKind(kind) {
    for (const k of KINDS) {
      overlay.lists[k].hidden = k !== kind;
      overlay.tabs[k].setAttribute('aria-selected', String(k === kind));
    }
  }

  // the DOM list: a row per tool, a button per size (the same as tapping the compartment)
  function buildOverlay() {
    const root = el('div', 'tb');
    root.hidden = true;
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', 'Tool box');
    const top = el('div', 'tb-top');
    const tabs = el('div', 'tb-tabs');
    tabs.setAttribute('role', 'tablist');
    const tabBtn = {};
    for (const kind of KINDS) {
      const b = el('button', 'tb-tab', TITLE[kind]);
      b.setAttribute('role', 'tab');
      b.onclick = () => open(kind);
      tabs.append(b);
      tabBtn[kind] = b;
    }
    const nav = el('div', 'tb-nav');
    const mk = (label, fn) => { const b = el('button', '', label); b.onclick = fn; return b; };
    nav.append(mk('Row up', () => { scroll -= CELL_D; }), mk('Row down', () => { scroll += CELL_D; }),
      mk('Zoom in', () => { zoom = Math.max(MIN_ZOOM, zoom * .8); }), mk('Zoom out', () => { zoom = Math.min(1, zoom / .8); }),
      mk('Close', close));
    top.append(tabs, nav);
    root.append(top, el('p', 'tb-hint', 'Tap a compartment to fit that tool and size. Drag or scroll to move between rows.'));
    const lists = {};
    for (const kind of KINDS) {
      const list = el('div', 'tb-list');
      list.setAttribute('role', 'list');
      list.setAttribute('aria-label', `${TITLE[kind]} tools`);
      list.hidden = true;
      for (const key of Object.keys(TOOLS[kind])) {
        const row = el('div', 'tb-row');
        row.setAttribute('role', 'listitem');
        row.append(el('span', 'tb-name', titleOf(kind, key)));
        const sizes = el('div', 'tb-sizes');
        for (const cell of trays[kind].cells.filter(c => c.key === key)) {
          const b = el('button', 'tb-size');
          b.setAttribute('aria-pressed', 'false');
          b.onclick = () => onPick(kind, key, cell.id);
          cell.btn = b;
          sizes.append(b);
        }
        row.append(sizes);
        list.append(row);
      }
      root.append(list);
      lists[kind] = list;
    }
    view.append(root);
    return { root, tabs: tabBtn, lists };
  }

  // labels: the printed widths follow the bar's K, so this runs on build and whenever K changes
  function refresh(d) {
    paint(d);
    for (const cell of d.cells) {
      if (!cell.btn) continue;
      const s = sizeText(d.kind, cell.def);
      cell.btn.textContent = s;
      cell.btn.setAttribute('aria-label', `${titleOf(d.kind, cell.key)} ${s}`);
    }
  }

  function build() {
    trays = { lathe: buildTray('lathe', renderer), hand: buildTray('hand', renderer) };
    for (const k of KINDS) scene.add(trays[k].group);
    overlay = buildOverlay();
    for (const k of KINDS) refresh(trays[k]);
    paintedK = K;
  }

  function open(kind = 'lathe') {
    if (!KINDS.includes(kind)) return;
    if (!trays) build();
    if (!active) {
      saved = { pos: camera.position.clone(), quat: camera.quaternion.clone(), target: controls.target.clone(),
        enabled: controls.enabled, touch: dom.style.touchAction };
      controls.enabled = false;
      dom.style.touchAction = 'none';
      spot.intensity = SPOT;
      document.body.classList.add('boxing'); // the view takes the whole screen below the top bar
      zoom = aspect() < 1 ? .55 : 1;          // portrait: close enough to read the plates, drag sideways for more
    }
    if (active !== kind) { scroll = -1e3; panX = -1e3; } // clamped to the first row and column
    active = kind;
    for (const k of KINDS) trays[k].group.visible = k === kind;
    trays[kind].cur = NaN; // re-highlight on the next update
    overlay.root.hidden = false;
    showKind(kind);
    applyCamera();
  }

  function close() {
    if (!active) return;
    active = null;
    down = null;
    ptrs.clear();
    for (const k of KINDS) trays[k].group.visible = false;
    overlay.root.hidden = true;
    spot.intensity = 0;
    document.body.classList.remove('boxing');
    camera.position.copy(saved.pos);
    camera.quaternion.copy(saved.quat);
    controls.target.copy(saved.target);
    controls.enabled = saved.enabled;
    dom.style.touchAction = saved.touch;
    saved = null;
    controls.update();
  }

  // every frame: labels after a K change, the camera while open, and the highlight of the chosen compartment
  function update() {
    if (!trays) return;
    if (K !== paintedK) { paintedK = K; for (const k of KINDS) refresh(trays[k]); }
    if (!active) return;
    applyCamera();
    const d = trays[active];
    let cur = -1;
    d.cells.forEach((c, i) => { if (cur < 0 && isCurrent(active, c.key, c.id)) cur = i; });
    if (cur === d.cur) return;
    d.cur = cur;
    d.cells.forEach((c, i) => c.btn?.setAttribute('aria-pressed', String(i === cur)));
    d.hi.visible = cur >= 0;
    if (cur >= 0) { const c = d.cells[cur]; d.hi.position.set(c.x0 + CELL_W / 2, .03, c.z0 + CELL_D / 2); }
  }

  return {
    open, close, update,
    get active() { return active; },
  };
}
