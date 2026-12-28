// Machine constants. Level content lives in data/levels.json.
export const LEN = 8, SLICES = 800, BAR_R = 1.5, MIN_R = .25;           // lathe stock
export const SIZE = 6, RES = 64, TOP = 1.5, SAFE = 2.5, FLOOR = .15;   // mill stock
export const CELL = SIZE / (RES - 1);

// Lengths are in cm (1 unit = 10 mm). width = cutting edge, reach = tip to holder, block = holder width.
export const LATHE_TOOLS = {
  rough:  { name: 'ROUGH',  width: .68, maxDoc: .45, reach: .3,  block: .5, color: 0xf59e0b, desc: 'CNMG-432 carbide' },
  finish: { name: 'FINISH', width: .28, maxDoc: .22, reach: .3,  block: .26, color: 0x38bdf8, desc: 'VNMG-331 carbide' },
  groove: { name: 'GROOVE', width: .20, maxDoc: .35, reach: 1.3, block: .5, color: 0x10b981, desc: 'MGMN-200 parting blade' },
  thread: { name: 'THREAD', width: .12, maxDoc: .1,  reach: .9,  block: .5, color: 0xe879f9, desc: '60 degree threading insert', kind: 'thread' },
  knurl:  { name: 'KNURL',  width: .80, maxDoc: .03, reach: .6,  block: .5, color: 0xcbd5e1, desc: 'Diamond knurling wheel', kind: 'knurl' },
};
export const CHUCK_Z = -.2, CHUCK_R = 1.95;            // jaw faces and jaw outer radius
export const KNURL_PRESS = .03, KNURL_RPM = 600, THREAD_RPM = 500, THREAD_DEPTH = .6134; // x pitch
export const PITCHES = [1, 1.25, 1.5, 2, 2.5, 3], FEEDS = [.05, .1, .2, .4];             // mm, mm/rev
export const mm = (v, d = 2) => (v * 10).toFixed(d);
export const MILL_TOOLS = {
  T1: { r: .225, maxDoc: .5, color: 0x38bdf8 },
  T2: { r: .375, maxDoc: .7, color: 0xf59e0b },
  T3: { r: .575, maxDoc: .8, color: 0x10b981 },
};
export const CRASH_PENALTY = .15, MAX_PENALTY = .6; // share of the payout
export const HEAT_BAND = .05;                       // per-point error shown as "in tolerance"
