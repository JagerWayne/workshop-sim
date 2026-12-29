import { CRASH_PENALTY, MAX_PENALTY, HEAT_BAND } from './config.js';
import { DATA } from './data.js';

// Pass is on mean absolute error. Crashes and presets only change the pay.
export function evaluate(level, actual, target, { crashes = 0, assisted = false, missing = [] } = {}) {
  let sum = 0;
  for (let i = 0; i < actual.length; i++) sum += Math.abs(actual[i] - target[i]);
  const avgErr = sum / actual.length, pass = avgErr <= level.tolerance && !missing.length;
  const scale = level.machine === 'lathe' ? 1 : DATA.game.scoring.millScale;
  const accuracy = Math.max(0, Math.min(100, Math.round((1 - avgErr / scale) * 100)));
  const keep = 1 - Math.min(MAX_PENALTY, crashes * CRASH_PENALTY);
  return { avgErr, pass, missing, accuracy, crashes, assisted, payout: pass && !assisted ? Math.round(level.payout * accuracy / 100 * keep) : 0 };
}

// Heatmap colour for one point: green in band, amber = material left, red = cut too deep.
export const heatColor = (actual, target, tolerance = HEAT_BAND) => Math.abs(actual - target) <= Math.min(HEAT_BAND, tolerance) ? 0x22c55e : actual > target ? 0xf59e0b : 0xef4444;
