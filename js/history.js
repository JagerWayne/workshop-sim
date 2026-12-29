// Undo history for the lathe: a bounded stack of engine snapshots (LatheEngine.snapshot). Pure: no DOM, no engine.
// The step count and the memory cap keep a long bar's history small (a 1 m bar has 10000 slices).

export const HISTORY_STEPS = 20;   // steps kept
export const HISTORY_BYTES = 48e6; // memory kept across all steps

// bytes a snapshot holds: typed arrays count their bytes, a number or a flag counts 8
export function bytesOf(v) {
  if (v === null || v === undefined) return 0;
  if (ArrayBuffer.isView(v)) return v.byteLength;
  if (Array.isArray(v)) { let n = 0; for (const x of v) n += bytesOf(x); return n; }
  if (typeof v === 'object') { let n = 0; for (const k in v) n += bytesOf(v[k]); return n; }
  return typeof v === 'string' ? 2 * v.length : 8;
}

// true when two snapshots hold the same values (typed arrays and lists element by element)
export function sameSnapshot(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return Number.isNaN(a) && Number.isNaN(b);
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
    if (!ArrayBuffer.isView(a) || !ArrayBuffer.isView(b) || a.constructor !== b.constructor || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => sameSnapshot(x, b[i]));
  }
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => k in b && sameSnapshot(a[k], b[k]));
}

// Newest step pops first. Old steps fall off the far end when the count or the memory is over its cap.
export function createHistory({ limit = HISTORY_STEPS, bytes = HISTORY_BYTES } = {}) {
  let steps = [], total = 0;
  return {
    get size() { return steps.length; },
    get bytes() { return total; },
    push(snap) {
      const size = bytesOf(snap);
      steps.push({ snap, size }); total += size;
      while (steps.length > limit || (total > bytes && steps.length > 1)) total -= steps.shift().size;
    },
    pop() {
      const step = steps.pop();
      if (!step) return null;
      total -= step.size;
      return step.snap;
    },
    clear() { steps = []; total = 0; },
  };
}

// Asserts for js/selftest.js: returns the list of failures (empty when all pass)
export function historySelf() {
  const fails = [];
  const ok = (c, m) => c || fails.push(m);
  const h = createHistory({ limit: 3, bytes: 1e9 });
  for (let i = 0; i < 5; i++) h.push({ i });
  ok(h.size === 3, `step limit kept ${h.size} steps, not 3`);
  ok(h.pop().i === 4 && h.pop().i === 3 && h.size === 1, 'pop does not return the newest step first');
  const big = createHistory({ limit: 20, bytes: 1000 });
  big.push({ a: new Float64Array(100) }); big.push({ a: new Float64Array(100) }); // 800 bytes each
  ok(big.size === 1, `memory cap kept ${big.size} steps of 800 bytes in 1000`);
  big.clear();
  ok(big.size === 0 && big.bytes === 0 && big.pop() === null, 'clear did not empty the history');
  ok(sameSnapshot({ r: new Float32Array([1, 2]), n: [1, 2], s: 'x', z: null }, { r: new Float32Array([1, 2]), n: [1, 2], s: 'x', z: null }), 'equal snapshots differ');
  ok(!sameSnapshot({ r: new Float32Array([1, 2]) }, { r: new Float32Array([1, 3]) }), 'a changed typed array reads as the same');
  ok(!sameSnapshot({ n: [1, 2] }, { n: [1, 2, 3] }) && !sameSnapshot({ a: 1 }, { a: 1, b: 2 }), 'a length change reads as the same');
  ok(sameSnapshot({ n: [1, 2] }, { n: [1, 2] }), 'equal lists read as different');
  return fails;
}
