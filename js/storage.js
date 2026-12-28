const KEY = 'workshop-sim:v1';
const defaults = () => ({ score: 0, cash: 0, paid: [] });
const isNum = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

// Returns defaults when storage is missing, blocked, corrupt, or malformed.
export function loadProgress() {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw == null) return defaults();
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object') return defaults();
    if (!isNum(d.score) || !isNum(d.cash)) return defaults();
    if (!Array.isArray(d.paid) || !d.paid.every((x) => typeof x === 'string')) return defaults();
    return { score: d.score, cash: d.cash, paid: [...d.paid] };
  } catch {
    return defaults();
  }
}

// Never throws: storage errors and bad input are swallowed.
export function saveProgress(progress) {
  try {
    const { score, cash, paid } = progress;
    globalThis.localStorage?.setItem(KEY, JSON.stringify({ score, cash, paid }));
  } catch {
    // ignore
  }
}
