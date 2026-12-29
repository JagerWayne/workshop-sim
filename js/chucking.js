// Chucking scene: the new stock is fitted into the chuck with the Allen key before it can be cut.
// Pure maths (exported, no DOM) and the scene: close camera, key, dial indicator, hand turning and the control panel.
// The chuck model is chuck.js; the engine's clamp state and offset are lathe.js (showClamp, setChuck, finishChuck).
import * as THREE from 'three';
import { mesh, metal } from './scene.js';
import { BAR_R, K, CHUCK_Z } from './config.js';
import { DATA } from './data.js';

const CH = DATA.machines.chucking; // data/machines.json (chucking): the key, the screws and the centring
export const G = CH.G;            // cm of stock travel per full turn of a jaw screw (4-jaw: opposite jaws add up)
export const TAP = CH.tap;        // one key tap: 7.5 degrees of screw, so centring can be reached to about 0.01 mm
export const TIGHT = CH.tight;    // a jaw at or past this screw position holds the stock
export const RESID3 = CH.resid3;  // a self-centring 3-jaw chuck, fully tight, leaves this share of the runout
export const SNAP = CH.snap;      // cm: an offset below 0.05 mm is centred on Done
const DIAL_X = -2.9, DIAL_TOP = 2.9, DIAL_FOOT = -3.2, DIAL_Z = -2.2; // dial stand in lathe group units (view)

// the bar axis [y, z] (cm from the spindle axis) for the clamp state; e0 is the random starting runout
export const axis4 = (e0, a) => [e0[0] - G * (a[0] - a[2]), e0[1] - G * (a[1] - a[3])];
export const axis3 = (e0, s) => e0.map(v => v * (1 - s + RESID3 * s));
// the clamp that centres the stock exactly (Skip): opposite jaws differ by the runout
export const centredClamp = (n, e0) => n === 3 ? [1, 1, 1] : [.75 + e0[0] / G / 2, .75 + e0[1] / G / 2, .75 - e0[0] / G / 2, .75 - e0[1] / G / 2];
export const tightAll = a => a.every(v => v >= TIGHT - 1e-9);
// random starting runout: both axes non-zero, 0.08 to 0.2 mm, so both pairs need adjusting
export function randomRunout(rnd = Math.random) {
  const ang = .35 + rnd() * .85 + Math.floor(rnd() * 4) * Math.PI / 2, mag = .008 + rnd() * .012;
  return [mag * Math.cos(ang), mag * Math.sin(ang)];
}
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp01 = v => Math.max(0, Math.min(1, v));

export function createChucking({ lathe, camera, controls, view, toast, rebuild, done }) {
  const $ = s => document.querySelector(s);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const st = { active: false, n: 3, e0: [0, 0], a: [0, 0, 0], vis: [0, 0, 0, 0], sel: 0, rot: 0, visRot: 0,
    dialOn: false, saved: null, cam: null, drag: null };

  /* ---------- Allen key: an L key, its short leg is the socket's turning axis (socket local +Y) ---------- */
  const key = new THREE.Group();
  const keyMat = metal(0xfacc15, { roughness: .4 });
  const shaft = mesh(new THREE.CylinderGeometry(.05, .05, .34, 6).translate(0, .17, 0), keyMat, key);
  const arm = mesh(new THREE.CylinderGeometry(.05, .05, .72, 6).rotateZ(Math.PI / 2).translate(.36, .34, 0), keyMat, key);
  const tip = mesh(new THREE.SphereGeometry(.055, 8, 6).translate(.72, .34, 0), keyMat, key);
  shaft.castShadow = arm.castShadow = tip.castShadow = true;
  const attachKey = k => { const s = lathe.chuck.sockets[st.n === 3 ? 0 : k]; key.removeFromParent(); s?.add(key); };

  /* ---------- dial indicator: magnetic foot on the bench, column, arm over the stock, head with plunger ---------- */
  const dial = new THREE.Group();
  lathe.group.add(dial);
  const add = (geo, mat, x, y, z) => { const m = mesh(geo, mat, dial); m.position.set(x, y, z); return m; };
  // the bench slab the dial foot stands on, now the machine body is out of the way
  add(new THREE.BoxGeometry(3.2, .3, 3.0), metal(0x3b2f24, { roughness: .8 }), DIAL_X, DIAL_FOOT - .15, DIAL_Z + .3);
  const steel = metal(0xd4d9e0), black = metal(0x1f2933);
  const ghost = metal(0x7dd3fc, { transparent: true, opacity: .5, depthWrite: false }); // see-through, so the jaws show
  let ghosted = null;
  const KEEP = c => c === lathe.chuckGroup || c === lathe.stockScale || c === lathe.carriage || c === dial;
  add(new THREE.BoxGeometry(1.1, .16, .9), black, DIAL_X, DIAL_FOOT + .08, DIAL_Z);
  add(new THREE.CylinderGeometry(.07, .07, DIAL_TOP - DIAL_FOOT, 12), steel, DIAL_X, (DIAL_TOP + DIAL_FOOT) / 2, DIAL_Z);
  add(new THREE.BoxGeometry(.12, .12, -DIAL_Z), steel, DIAL_X, DIAL_TOP, DIAL_Z / 2);
  const head = add(new THREE.CylinderGeometry(.42, .42, .28, 32).rotateX(Math.PI / 2), black, DIAL_X, DIAL_TOP + .05, .02);
  const faceCanvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
  const g2 = faceCanvas.getContext('2d');
  g2.fillStyle = '#f8fafc'; g2.beginPath(); g2.arc(128, 128, 126, 0, 7); g2.fill();
  g2.strokeStyle = '#0f172a'; g2.fillStyle = '#0f172a'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.font = 'bold 22px sans-serif';
  for (let i = 0; i < 100; i++) {
    const a = i / 100 * Math.PI * 2, long = i % 10 === 0;
    g2.lineWidth = long ? 3 : 1;
    g2.beginPath(); g2.moveTo(128 + Math.sin(a) * (long ? 96 : 110), 128 - Math.cos(a) * (long ? 96 : 110)); g2.lineTo(128 + Math.sin(a) * 120, 128 - Math.cos(a) * 120); g2.stroke();
  }
  g2.fillText('0', 128, 46);
  const faceTex = new THREE.CanvasTexture(faceCanvas); faceTex.colorSpace = THREE.SRGBColorSpace;
  const face = add(new THREE.CircleGeometry(.4, 40), new THREE.MeshStandardMaterial({ map: faceTex, roughness: .5 }), DIAL_X, DIAL_TOP + .05, .165);
  face.castShadow = false;
  const needle = new THREE.Group(); needle.position.set(DIAL_X, DIAL_TOP + .05, .18); dial.add(needle);
  mesh(new THREE.BoxGeometry(.035, .34, .015).translate(0, .15, 0), metal(0xdc2626), needle).castShadow = false;
  const plunger = new THREE.Group(); dial.add(plunger); // tip moves with the stock top, 0 to 1 unit long
  mesh(new THREE.CylinderGeometry(.03, .03, 1, 8).translate(0, .5, 0), steel, plunger).castShadow = false;
  plunger.position.set(DIAL_X, 0, 0);
  dial.visible = false;
  void head;

  /* ---------- the stock's top, world up, after the chuck has turned by `rot` ---------- */
  const worldUp = (ax, rot) => ax[0] * Math.cos(rot) - ax[1] * Math.sin(rot); // cm
  // one dial reading: mm, the stock's top point against the spindle centre
  const readMm = (ax, rot) => worldUp(ax, rot) * 10;
  const offsetMm = ax => Math.hypot(...ax) * 10;
  const runoutMm = ax => 2 * offsetMm(ax);

  /* ---------- camera: a close view of the chuck and the stock end, restored on exit ---------- */
  function closeView() {
    // end-on from the tailstock side, a little above and in front: the whole chuck face shows, jaws and sockets included
    const aspect = view.clientWidth / Math.max(1, view.clientHeight), d = Math.min(20, Math.max(5.5, 2.9 / (.414 * Math.min(aspect, 1.2))));
    const t = new THREE.Vector3(lathe.group.position.x + CHUCK_Z, 0, 0);
    const dir = new THREE.Vector3(.8, .35, .45).normalize();
    return { target: t, pos: t.clone().addScaledVector(dir, d) };
  }
  function moveCamera(to) {
    if (reduce.matches) { camera.position.copy(to.pos); controls.target.copy(to.target); return; }
    st.cam = { from: { pos: camera.position.clone(), target: controls.target.clone() }, to, t: 0 };
  }

  /* ---------- state and controls ---------- */
  const derive = a => st.n === 3 ? axis3(st.e0, a[0]) : axis4(st.e0, a);
  const logicalAxis = () => derive(st.a);
  function refresh() {
    if (!st.active) return;
    const ax = logicalAxis(), tight = tightAll(st.a.slice(0, st.n));
    for (const b of document.querySelectorAll('#ch-type button')) { const on = b.dataset.n === String(st.n); b.setAttribute('aria-pressed', on); b.classList.toggle('on', on); }
    const jawRow = $('#ch-jaws');
    jawRow.hidden = st.n === 3;
    $('#ch-key3').hidden = st.n !== 3;
    if (st.n === 4) [...jawRow.querySelectorAll('button')].forEach((b, k) => {
      b.setAttribute('aria-pressed', k === st.sel); b.classList.toggle('on', k === st.sel);
      b.textContent = `${k + 1} ${st.a[k] >= TIGHT - 1e-9 ? 'tight' : 'loose'}`;
    });
    const k = st.n === 3 ? 0 : st.sel;
    $('#ch-tight').textContent = st.n === 3 ? `Key: ${st.a[0] >= TIGHT - 1e-9 ? 'tight' : 'loose'}` : `Jaw ${st.sel + 1}: ${st.a[k] >= TIGHT - 1e-9 ? 'tight' : 'loose'}`;
    $('#ch-mm').textContent = `${readMm(ax, st.rot).toFixed(2)} mm`;
    $('#ch-off').textContent = `Offset ${offsetMm(ax).toFixed(2)} mm · runout ${runoutMm(ax).toFixed(2)} mm`;
    $('#ch-dial').setAttribute('aria-pressed', st.dialOn); $('#ch-dial').classList.toggle('on', st.dialOn);
    $('#ch-dial').textContent = st.dialOn ? 'Dial on' : 'Dial off';
    $('#ch-turn').value = ((st.rot * 180 / Math.PI) % 360 + 360) % 360;
    $('#ch-done').disabled = !tight;
    $('#ch-hint').textContent = tight ? 'All tight. Done to cut, or keep turning.' : 'Tighten every jaw, then centre the stock.';
    if (st.n === 3) key.rotation.y = 0;
  }
  function select(k) {
    st.sel = k;
    attachKey(k);
    const target = Math.PI / 2 - 2 * Math.PI * k / st.n; // socket k to the front (+Z)
    st.rot += wrap(target - st.rot);
    refresh();
  }
  function setType(n) {
    if (n === st.n) return;
    if (n === 3 && lathe.section) return toast('A 3-jaw chuck cannot hold square or rectangular stock.');
    st.n = n; lathe.setChuck(n);
    st.a = Array(n).fill(0); st.vis = [0, 0, 0, 0]; st.sel = 0;
    select(0);
  }
  function turn(dir) { // one key tap
    if (st.n === 3) { const s = clamp01(st.a[0] + dir * TAP); st.a = [s, s, s]; }
    else st.a[st.sel] = clamp01(st.a[st.sel] + dir * TAP);
    refresh();
  }
  // Tighten and Loosen repeat while held
  const holdable = (btn, dir) => {
    let t = null, rep = null;
    const stop = () => { clearTimeout(t); clearInterval(rep); t = rep = null; };
    btn.addEventListener('pointerdown', e => { if (e.button) return; turn(dir); t = setTimeout(() => { rep = setInterval(() => turn(dir), 110); }, 350); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, stop);
    btn.addEventListener('click', e => { if (!e.detail) turn(dir); }); // Enter or Space on a focused button
  };

  /* ---------- hand turning: drag on the chuck or stock, or the turn control ---------- */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function hitChuck(ev) {
    const r = view.getBoundingClientRect();
    ndc.set((ev.clientX - r.left) / r.width * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects([lathe.chuck.group, lathe.stockMesh, lathe.stub], true)[0];
    if (!hit) return null;
    const p = lathe.chuckGroup.worldToLocal(hit.point.clone());
    const n = st.n, a = Math.atan2(p.z, p.y);
    return { k: ((Math.round(a / (2 * Math.PI / n)) % n) + n) % n };
  }
  view.addEventListener('pointerdown', ev => {
    if (!st.active || ev.button) return;
    const h = hitChuck(ev);
    if (!h) return; // not the chuck: the view orbits as usual
    ev.stopPropagation();
    st.drag = { x: ev.clientX, rot0: st.rot, moved: 0, k: h.k };
  }, { capture: true });
  addEventListener('pointermove', ev => {
    if (!st.drag) return;
    const dx = ev.clientX - st.drag.x;
    st.drag.moved = Math.max(st.drag.moved, Math.abs(dx));
    st.rot = st.drag.rot0 + dx * .012;
    refresh();
  });
  addEventListener('pointerup', () => {
    if (!st.drag) return;
    if (st.drag.moved < 6 && st.n === 4) select(st.drag.k); // a tap on a jaw picks it
    st.drag = null;
  });

  /* ---------- start, update, finish ---------- */
  function start() {
    st.active = true;
    lathe.reset(); // a fresh round bar; the chucked offset of the old stock is forgotten
    lathe.chuckAxis = null;
    lathe.center = false; // the tailstock centre stays out of the way until Done
    st.e0 = randomRunout();
    st.n = lathe.jawN; st.a = Array(st.n).fill(0); st.vis = [0, 0, 0, 0]; st.sel = 0;
    st.rot = st.visRot = Math.PI / 2;
    lathe.clamp = null;
    rebuild();
    lathe.rpm = 0;
    for (const c of lathe.group.children) c.visible = KEEP(c); // bed, headstock and tailstock out of the way
    ghosted = { stock: lathe.stockMesh.material, stub: lathe.stub.material };
    lathe.stockMesh.material = lathe.stub.material = ghost;
    lathe.showClamp(...derive(st.a).slice(0, 2), st.a.slice(0, st.n));
    attachKey(0);
    st.saved = { pos: camera.position.clone(), target: controls.target.clone() };
    moveCamera(closeView());
    dial.visible = st.dialOn;
    $('#lathe-panel').hidden = true; $('#actions').hidden = true; $('#chuck-panel').hidden = false;
    refresh();
    toast('Chuck the stock: turn each jaw screw with the key, then Done.');
    $('#ch-tighten').focus({ preventScroll: true }); // the first action of the step
  }
  function update(dt) {
    if (!st.active) return;
    lathe.rpm = 0;
    const k = reduce.matches ? 1 : Math.min(1, dt * 12);
    for (let i = 0; i < st.n; i++) st.vis[i] += (st.a[i] - st.vis[i]) * k;
    st.visRot += (st.rot - st.visRot) * k;
    if (st.cam) { // camera move, eased
      st.cam.t = Math.min(1, st.cam.t + dt / .6);
      const e = st.cam.t * st.cam.t * (3 - 2 * st.cam.t), { from, to } = st.cam;
      camera.position.lerpVectors(from.pos, to.pos, e); controls.target.lerpVectors(from.target, to.target, e);
      if (st.cam.t >= 1) st.cam = null;
    }
    lathe.spinTo(st.visRot);
    const vis = st.vis.slice(0, st.n);
    const ax = st.n === 3 ? axis3(st.e0, vis[0]) : axis4(st.e0, vis);
    lathe.showClamp(ax[0], ax[1], st.n === 3 ? [vis[0], vis[0], vis[0]] : vis);
    const kk = st.n === 3 ? 0 : st.sel;
    key.rotation.y = -2 * Math.PI * st.vis[kk]; // a full range of the screw is one turn of the key
    // the plunger rides on the stock's top and the needle shows the reading (one revolution per mm)
    const tipY = (lathe.sectionR(-st.visRot) + worldUp(ax, st.visRot)) / K; // the stock's top, in lathe group units
    plunger.position.y = tipY;
    plunger.scale.y = DIAL_TOP - tipY;
    needle.rotation.z = -2 * Math.PI * readMm(ax, st.visRot);
    refresh();
  }
  function finish(skip) {
    if (!skip && !tightAll(st.a.slice(0, st.n))) return;
    const clampOut = skip ? centredClamp(st.n, st.e0) : st.n === 3 ? [st.a[0], st.a[0], st.a[0]] : st.a.slice();
    const axis = skip ? [0, 0] : derive(st.a);
    const snapped = skip || Math.hypot(...axis) < SNAP;
    st.active = false;
    dial.visible = false;
    for (const c of lathe.group.children) c.visible = true;
    lathe.stockMesh.material = ghosted.stock; lathe.stub.material = ghosted.stub;
    key.removeFromParent();
    $('#chuck-panel').hidden = true; $('#lathe-panel').hidden = false; $('#actions').hidden = false;
    // jump back: update() stops running once chucking ends, so an eased move would never play
    st.cam = null;
    if (st.saved) { camera.position.copy(st.saved.pos); controls.target.copy(st.saved.target); }
    done({ n: st.n, clamp: clampOut, axis: snapped ? null : axis, offset: snapped ? 0 : offsetMm(axis) });
    $('#tab-panel').focus({ preventScroll: true }); // done() opens the control screen: focus its tab, which is visible there
  }

  // controls
  $('#ch-type').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setType(Number(b.dataset.n)); });
  $('#ch-jaws').addEventListener('click', e => { const b = e.target.closest('button'); if (b) select(Number([...b.parentElement.children].indexOf(b))); });
  holdable($('#ch-tighten'), 1);
  holdable($('#ch-loosen'), -1);
  $('#ch-rot-down').onclick = () => { st.rot -= Math.PI / 12; refresh(); };
  $('#ch-rot-up').onclick = () => { st.rot += Math.PI / 12; refresh(); };
  $('#ch-turn').oninput = e => { st.rot += wrap(Number(e.target.value) * Math.PI / 180 - st.rot); refresh(); };
  $('#ch-dial').onclick = () => { st.dialOn = !st.dialOn; dial.visible = st.dialOn && st.active; refresh(); };
  $('#ch-skip').onclick = () => finish(true);
  $('#ch-done').onclick = () => finish(false);

  return {
    start, update, finish,
    get active() { return st.active; },
  };
}
