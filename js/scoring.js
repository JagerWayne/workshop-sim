import { CRASH_PENALTY, MAX_PENALTY, HEAT_BAND } from './config.js';
import { DATA } from './data.js';
import { boreError } from './holes.js';

// Pass is on mean absolute error. Crashes and presets only change the pay.
// bore and targetBore (lathe only) are the inside radii per slice: the mean error over the holes is held to the same
// tolerance, and a part with no hole on either side is scored exactly as before.
export function evaluate(level, actual, target, { crashes = 0, assisted = false, missing = [], bore = null, targetBore = null } = {}) {
  let sum = 0;
  for (let i = 0; i < actual.length; i++) sum += Math.abs(actual[i] - target[i]);
  const avgErr = sum / actual.length, be = bore && targetBore ? boreError(bore, targetBore) : { err: 0, n: 0 };
  const pass = avgErr <= level.tolerance && be.err <= level.tolerance && !missing.length;
  const scale = level.machine === 'lathe' ? 1 : DATA.game.scoring.millScale;
  const accuracy = Math.max(0, Math.min(100, Math.round((1 - Math.max(avgErr, be.err) / scale) * 100)));
  const keep = 1 - Math.min(MAX_PENALTY, crashes * CRASH_PENALTY);
  return { avgErr, boreErr: be.err, pass, missing, accuracy, crashes, assisted, payout: pass && !assisted ? Math.round(level.payout * accuracy / 100 * keep) : 0 };
}

// Heatmap colour for one point: green in band, amber = material left, red = cut too deep.
export const heatColor = (actual, target, tolerance = HEAT_BAND) => Math.abs(actual - target) <= Math.min(HEAT_BAND, tolerance) ? 0x22c55e : actual > target ? 0xf59e0b : 0xef4444;
