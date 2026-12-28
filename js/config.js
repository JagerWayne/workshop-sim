// Machine constants. Level content lives in data/levels.json.
export const LEN = 8, SLICES = 800, BAR_R = 1.5, MIN_R = .25;           // lathe stock
export const SIZE = 6, RES = 64, TOP = 1.5, SAFE = 2.5, FLOOR = .15;   // mill stock
export const CELL = SIZE / (RES - 1);

export const LATHE_TOOLS = {
  rough:  { name: 'ROUGHING',  width: .68, maxDoc: .45, color: 0xf59e0b, desc: 'CNMG-432 Carbide' },
  finish: { name: 'FINISHING', width: .28, maxDoc: .22, color: 0x38bdf8, desc: 'VNMG-331 Carbide' },
  groove: { name: 'GROOVING',  width: .20, maxDoc: .35, color: 0x10b981, desc: 'MGMN-200 Parting' },
};
export const MILL_TOOLS = {
  T1: { r: .225, maxDoc: .5, color: 0x38bdf8 },
  T2: { r: .375, maxDoc: .7, color: 0xf59e0b },
  T3: { r: .575, maxDoc: .8, color: 0x10b981 },
};
export const CRASH_PENALTY = .15, MAX_PENALTY = .6; // share of the payout
export const HEAT_BAND = .05;                       // per-point error shown as "in tolerance"
