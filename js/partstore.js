// The saved part: the part on the lathe (an order or free stock) as one record in IndexedDB, so it can be continued
// after the page is closed. Separate from the progress save (storage.js, localStorage). validatePart is pure and is
// checked by partSelf() in js/selftest.js; the storage calls never throw (a blocked store just means nothing is kept).
// Older records (before stock materials and tool wear) keep working: they carry the wood flag, and no material or wear.
const DB = 'precision-shop-parts', STORE = 'parts', KEY = 'current', DB_VERSION = 1, RECORD = 1;
const ARRAYS = ['radii', 'bore', 'pitch', 'threadDepth', 'knurl', 'finOuter', 'finInner'];
const isArr = (v, n) => ArrayBuffer.isView(v) && v.length === n;
const finite = v => typeof v === 'number' && Number.isFinite(v);

// '' when the record fits this game's data and its stock, else the reason it cannot be restored.
// materials: the stock material ids of data/materials.json
export function validatePart(rec, { dz, orderIds, materials }) {
  if (!rec || typeof rec !== 'object' || rec.v !== RECORD) return 'not a record of this version';
  if (rec.kind === 'order') {
    if (!Number.isInteger(rec.index) || rec.index < 0 || rec.index >= orderIds.length || orderIds[rec.index] !== rec.orderId) return 'its order is not in levels.json';
  } else if (rec.kind === 'free') {
    if (!rec.free || typeof rec.free.name !== 'string' || !Array.isArray(rec.free.profile)) return 'free stock is incomplete';
  } else return 'unknown part kind';
  if (!finite(rec.crashes) || rec.crashes < 0 || typeof rec.assisted !== 'boolean') return 'crash count or preset flag missing';
  const e = rec.engine;
  if (!e || typeof e !== 'object') return 'no engine state';
  if (!finite(e.len) || !finite(e.r) || e.len <= 0 || e.r <= 0) return 'stock size missing';
  const n = Math.round(e.len / dz);
  for (const k of ARRAYS) if (!isArr(e[k], n)) return `${k} is not ${n} slices`;
  if (e.finMark !== undefined && !isArr(e.finMark, n)) return `marker ink is not ${n} slices`; // optional: a part saved before the marker has none
  if (e.bar !== null && !(Array.isArray(e.bar) && e.bar.length === n)) return `bar grid is not ${n} slices`;
  // optional, like marker ink: oil and wax (0 bare, 1 oil, 2 wax), a steady rest on the stock, and a bowl faceplate
  if (e.finCoat !== undefined && !(e.finCoat instanceof Uint8Array && e.finCoat.length === n && e.finCoat.every(v => v <= 2))) return `oil and wax are not ${n} slices`;
  if (e.steady !== undefined && e.steady !== null && !(finite(e.steady) && e.steady >= 0 && e.steady <= e.len)) return 'steady rest is not on the stock';
  if (e.faceplate !== undefined && (typeof e.faceplate !== 'boolean' || (e.faceplate && (rec.kind !== 'free' || (e.material ?? (e.wood ? 'wood' : 'steel')) !== 'wood')))) return 'bowl faceplate needs free wood stock';
  if (!finite(e.toolZ) || !finite(e.toolX) || !finite(e.angle) || !finite(e.heat) || !finite(e.offsetCm)) return 'tool position missing';
  const material = e.material !== undefined ? e.material : e.wood ? 'wood' : 'steel'; // an older record has only the wood flag
  if (typeof e.tool !== 'string' || !materials.includes(material) || e.free !== (rec.kind === 'free')) return 'stock type missing';
  if (e.wear !== undefined && (e.wear === null || typeof e.wear !== 'object' || Object.values(e.wear).some(v => !finite(v)))) return 'tool wear missing';
  if (!Array.isArray(e.offDir) || e.offDir.length !== 2 || !Array.isArray(e.axis) || e.axis.length !== 2) return 'offset state missing';
  if (!(e.jawN === 3 || e.jawN === 4) || (e.clamp !== null && !(Array.isArray(e.clamp) && e.clamp.length === e.jawN))) return 'chuck state missing';
  if (e.chuckAxis !== null && !(Array.isArray(e.chuckAxis) && e.chuckAxis.length === 2)) return 'chuck axis missing';
  if (!e.sizes || typeof e.sizes !== 'object' || !e.off || typeof e.off !== 'object') return 'tool sizes missing';
  for (const k of ['center', 'parted', 'shaped', 'touched', 'indexed']) if (typeof e[k] !== 'boolean') return `${k} missing`;
  return '';
}

// Asserts for js/selftest.js: a good record passes, each bad one is refused. Returns the failures.
export function partSelf({ dz, orderIds, materials }) {
  const fails = [];
  const ok = (c, m) => c || fails.push(m);
  const opts = { dz, orderIds, materials };
  const n = 1000;
  const good = {
    v: RECORD, kind: 'order', orderId: orderIds[0], index: 0, assisted: false, crashes: 1, free: null,
    engine: {
      len: n * dz, r: 1.5, material: 'steel', wear: { rough: .25 }, free: false, tool: 'rough', angle: 0, toolZ: 1, toolX: 1, sizes: { lathe: {}, hand: {} },
      radii: new Float32Array(n), bore: new Float32Array(n), pitch: new Float32Array(n), threadDepth: new Float32Array(n),
      knurl: new Uint8Array(n), finOuter: new Float32Array(n), finInner: new Float32Array(n), bar: null, drill: null,
      offsetCm: 0, off: { e: 0, dir: 0 }, offDir: [-1, 0], axis: [0, 0], indexed: false, indexRad: 0, clamp: null,
      chuckAxis: null, jawN: 3, center: true, parted: false, shaped: false, touched: false, heat: 0,
    },
  };
  ok(validatePart(good, opts) === '', `good part refused: ${validatePart(good, opts)}`);
  const bad = [
    [r => { r.v = 2; }, 'another record version'],
    [r => { r.index = orderIds.length; }, 'an order index past the list'],
    [r => { r.orderId = 'gone'; }, 'a changed order id'],
    [r => { r.kind = 'mill'; }, 'an unknown kind'],
    [r => { r.engine.radii = new Float32Array(n - 1); }, 'a short radius list'],
    [r => { r.engine.radii = Array(n).fill(1.5); }, 'a plain array in place of typed radii'],
    [r => { r.engine.offDir = [1]; }, 'a short offset direction'],
    [r => { r.engine.jawN = 5; }, 'a five-jaw chuck'],
    [r => { r.engine.toolX = NaN; }, 'a NaN tool position'],
    [r => { r.crashes = -1; }, 'a negative crash count'],
    [r => { r.engine.free = true; }, 'a free flag that does not match the kind'],
    [r => { r.engine.material = 'nylon'; }, 'a stock material that is not in materials.json'],
    [r => { r.engine.wear = { rough: NaN }; }, 'a NaN tool wear'],
    [r => { r.engine.wear = null; }, 'tool wear that is not an object'],
    [r => { r.engine.finMark = new Uint8Array(n - 1); }, 'a short marker ink list'],
    [r => { r.engine.finCoat = new Uint8Array(n - 1); }, 'a short oil and wax list'],
    [r => { r.engine.finCoat = new Uint8Array(n).fill(3); }, 'an unknown oil or wax value'],
    [r => { r.engine.steady = NaN; }, 'a steady rest at no place'],
    [r => { r.engine.steady = n * dz * 2; }, 'a steady rest past the end of the stock'],
    [r => { r.engine.faceplate = true; }, 'a faceplate on steel stock'],
  ];
  for (const [edit, what] of bad) {
    const r = structuredClone(good);
    edit(r);
    ok(validatePart(r, opts) !== '', `${what} was accepted`);
  }
  // a record saved before materials and wear existed: the wood flag still says what it is cut from
  const old = structuredClone(good);
  delete old.engine.material; delete old.engine.wear; old.engine.wood = true;
  ok(validatePart(old, opts) === '', `older wood part refused: ${validatePart(old, opts)}`);
  // a record saved before the blue marker existed has no marker ink
  ok(validatePart(good, opts) === '' && good.engine.finMark === undefined, 'a part without marker ink refused');
  const free = structuredClone(good);
  free.kind = 'free'; free.orderId = 'free'; free.index = -1; free.free = { name: 'Bar', profile: [] }; free.engine.free = true;
  ok(validatePart(free, opts) === '', `free part refused: ${validatePart(free, opts)}`);
  // oil and wax, a steady rest and a bowl faceplate on free wood: all optional, all checked when present
  const coated = structuredClone(free);
  coated.engine.material = 'wood'; coated.engine.finCoat = new Uint8Array(n); coated.engine.finCoat.fill(2, 0, 50);
  coated.engine.steady = 4; coated.engine.faceplate = true;
  ok(validatePart(coated, opts) === '', `coated bowl part refused: ${validatePart(coated, opts)}`);
  return fails;
}

// IndexedDB: one record under one key. Old or damaged records are discarded, never thrown.
function open() {
  return new Promise((ok, no) => {
    const req = globalThis.indexedDB?.open(DB, DB_VERSION);
    if (!req) return no(new Error('no IndexedDB'));
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
    req.onblocked = () => no(new Error('blocked'));
  });
}
async function run(mode, action) {
  const db = await open();
  try {
    return await new Promise((ok, no) => {
      const tx = db.transaction(STORE, mode);
      const req = action(tx.objectStore(STORE));
      tx.oncomplete = () => ok(req.result ?? null);
      tx.onerror = tx.onabort = () => no(tx.error);
    });
  } finally { db.close(); }
}
export async function savePart(rec) {
  try { await run('readwrite', s => s.put(rec, KEY)); return true; } catch { return false; }
}
export async function clearPart() {
  try { await run('readwrite', s => s.delete(KEY)); } catch { /* nothing to clear */ }
}
// the saved part, or null (none, not valid for this game, or storage blocked)
export async function loadPart(opts) {
  try {
    const rec = await run('readonly', s => s.get(KEY));
    if (!rec) return null;
    const why = validatePart(rec, opts);
    if (why) { console.warn(`saved part discarded: ${why}`); await clearPart(); return null; }
    return rec;
  } catch { return null; }
}
