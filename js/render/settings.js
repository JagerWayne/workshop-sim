// Graphics presets, the saved choice, and the automatic quality governor.
// The budget is 60 fps (16.7 ms). The governor steps DOWN one preset when the median frame time over a
// window misses the budget for a sustained period. It never steps up on its own, so it cannot oscillate.
// Storage uses its own key; the game save (workshop-sim:v1) is never touched.

// dpr caps the drawing resolution. shadow is the key-light map size. scenery 0..2 hides background props.
export const PRESETS = {
  low:    { dpr: 1,   shadow: 1024, scenery: 0, hdr: false, ssao: false, reflection: false, volumetrics: false, bloom: false, tonemap: false, rim: false },
  medium: { dpr: 1.5, shadow: 1024, scenery: 1, hdr: true,  ssao: true,  reflection: false, volumetrics: false, bloom: true,  tonemap: true,  rim: true },
  high:   { dpr: 2,   shadow: 2048, scenery: 2, hdr: true,  ssao: true,  reflection: true,  volumetrics: true,  bloom: true,  tonemap: true,  rim: true },
};
export const LEVELS = ['low', 'medium', 'high'];
export const EFFECTS = ['ssao', 'reflection', 'volumetrics', 'bloom'];

const KEY = 'precision-shop:graphics:v1';
export const isPhone = () => matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);

export function loadGraphics() {
  const fallback = { level: isPhone() ? 'low' : 'high', auto: true, fps: true, overrides: {} };
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && LEVELS.includes(s.level)) return { ...fallback, ...s, overrides: { ...s.overrides } };
  } catch { /* first visit or storage blocked: use the defaults */ }
  return fallback;
}
export function saveGraphics(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode: the choice lasts this visit only */ }
}

// effective settings for a level, with the player's per-effect toggles on top
export const effective = (level, overrides = {}) => ({ ...PRESETS[level], ...overrides });

// Median of the last `window` frames. Samples from hidden tabs and real stalls (> 1.5 s, e.g. a dialog) are dropped;
// a slow device at 1-5 fps is NOT a stall and must still step down,
// and nothing counts for `grace` ms after a change, because the first frames compile shaders.
export function createGovernor({ budgetMs = 16.7, slack = 1.05, window = 60, sustainMs = 2000, grace = 3000 } = {}) {
  const samples = [];
  let overBudgetSince = -1, quietUntil = grace, now = 0;
  const median = () => { const s = [...samples].sort((a, b) => a - b); return s[s.length >> 1]; };
  return {
    // returns true when the caller should step down one level
    frame(dtMs, visible = true) {
      now += dtMs;
      if (!visible || dtMs > 1500) { samples.length = 0; overBudgetSince = -1; return false; }
      samples.push(dtMs);
      if (samples.length > window) samples.shift();
      if (now < quietUntil || samples.length < window) return false;
      if (median() > budgetMs * slack) {
        if (overBudgetSince < 0) overBudgetSince = now;
        if (now - overBudgetSince >= sustainMs) { overBudgetSince = -1; return true; }
      } else overBudgetSince = -1;
      return false;
    },
    // a level change clears the window and starts a grace period
    reset() { samples.length = 0; overBudgetSince = -1; quietUntil = now + grace; },
    get median() { return samples.length ? median() : 0; },
  };
}

// Asserts for the governor, run in ?test. Throws if the rules above stop holding.
export function governorSelfCheck() {
  const g = createGovernor({ window: 10, sustainMs: 200, grace: 0 });
  let stepped = false;
  for (let i = 0; i < 40 && !stepped; i++) stepped = g.frame(33) || stepped; // 33 ms: over budget
  if (!stepped) throw new Error('governor: sustained slow frames did not step down');
  const h = createGovernor({ window: 10, sustainMs: 200, grace: 0 });
  for (let i = 0; i < 200; i++) if (h.frame(16)) throw new Error('governor: stepped down at 60 fps');
  const k = createGovernor({ window: 10, sustainMs: 200, grace: 0 });
  for (let i = 0; i < 200; i++) if (k.frame(i % 10 === 0 ? 33 : 15)) throw new Error('governor: occasional spikes stepped down');
  return true;
}
