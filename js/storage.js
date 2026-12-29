const KEY = 'workshop-sim:v1';
const REALISM_KEY = 'precision-shop:realism:v1'; // a setting, not progress: off unless the player turned it on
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

// The Realism switch (chatter, tool wear, feed finish). Never throws; a blocked store means off.
export function loadRealism() {
  try { return globalThis.localStorage?.getItem(REALISM_KEY) === '1'; } catch { return false; }
}
export function saveRealism(on) {
  try { globalThis.localStorage?.setItem(REALISM_KEY, on ? '1' : '0'); } catch { /* ignore */ }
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
