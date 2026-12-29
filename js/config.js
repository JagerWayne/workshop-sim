// Machine constants. Level content lives in data/levels.json.
// The data files load first: this top-level await holds every module that imports config.js until they are checked.
import { loadData } from './data.js';
await loadData();

// Lathe stock. Free mode changes it with setStock(); the level data and ?test always use 8 cm x 1.5 cm.
// DZ stays 0.1 mm, so SLICES grows with the length. K = view and geometry scale: the machine is drawn at its
// native size and the stock at 1/K, so a 25 cm bar still sits in the same picture (see lathe.js).
export let LEN = 8, SLICES = 800, BAR_R = 1.5, K = 1;
export const DZ = .01, MIN_R = .25;
export function setStock(len, r) {
  LEN = len; BAR_R = r;
  SLICES = Math.round(len / DZ);
  K = Math.max(1, r / 1.5);
}
// Free stock up to 100 mm long and 100 mm across (cm here) runs on the desk lathe; everything else, and every order, on the bench lathe.
export const deskFits = (len, r) => len <= 10 + 1e-9 && r <= 5 + 1e-9;
export const machineFor = ({ free, len, r }) => (free && deskFits(len, r) ? 'desk' : 'bench');
// Long stock gets a tailstock centre in its free end: over 50 cm on the bench lathe, over 5 cm on the desk lathe.
export const tailSupport = s => s.len > (machineFor(s) === 'desk' ? 5 : 50) + 1e-9;
export const CENTRE_R = .45;   // quill radius in view units; the 45 degree point starts at the stock end
export const SIZE = 6, RES = 64, TOP = 1.5, SAFE = 2.5, FLOOR = .15;   // mill stock
export const CELL = SIZE / (RES - 1);

// Lengths are in cm (1 unit = 10 mm). rpm = the speed picked with the tool, maxRpm = the fastest it is allowed. width = cutting edge, reach = tip to holder, block = holder width.
export const LATHE_TOOLS = {
  rough:  { name: 'ROUGH',  width: .68, maxDoc: .45, reach: .3,  block: .5, rpm: 800, maxRpm: 1200, color: 0xf59e0b, desc: 'CNMG-432 carbide' },
  finish: { name: 'FINISH', width: .28, maxDoc: .22, reach: .3,  block: .26, rpm: 1200, maxRpm: 1600, color: 0x38bdf8, desc: 'VNMG-331 carbide' },
  groove: { name: 'GROOVE', width: .20, maxDoc: .35, reach: 1.6, block: .5, rpm: 400, maxRpm: 600, color: 0x10b981, desc: 'MGMN-200 parting blade' },
  flat:   { name: 'FLAT',   width: .90, maxDoc: .15, reach: .3,  block: .5, rpm: 900, maxRpm: 1400, color: 0xf87171, desc: 'Square-nose finishing flat' },
  angled: { name: 'ANGLED', width: .60, maxDoc: .3,  reach: .4,  block: .5, rpm: 700, maxRpm: 1000, color: 0xa3e635, desc: '45 degree pointed tool',
            edge: [[-.03, 0], [.03, 0], [.3, .27], [.3, .4], [-.3, .4], [-.3, .27]] },
  round:  { name: 'ROUND',  width: .60, maxDoc: .25, reach: .4,  block: .5, rpm: 1000, maxRpm: 1500, color: 0xfde047, desc: 'R3 button insert',
            edge: [...Array.from({ length: 13 }, (_, i) => { const a = (i - 6) * Math.PI / 12; return [.3 * Math.sin(a), .3 - .3 * Math.cos(a)]; }), [.3, .4], [-.3, .4]] },
  thread: { name: 'THREAD', width: .12, maxDoc: .1,  reach: .9,  block: .5, rpm: 300, maxRpm: 500, color: 0xe879f9, desc: '60 degree threading insert', kind: 'thread' },
  knurl:  { name: 'KNURL',  width: .80, maxDoc: .03, reach: .6,  block: .5, rpm: 200, maxRpm: 400, color: 0xcbd5e1, desc: 'Diamond knurling wheel', kind: 'knurl' },
};
export const POST = 2.45, ANGLE_MAX = 45;               // tip to holder swivel axis; holder angle limit, degrees
export const CHUCK_Z = -.2, CHUCK_R = 2.5;             // jaw tips; CHUCK_R is the collision envelope (jaws at full reach)
export const CHUCK_OFF_R = 1.95;                       // the offset and contact limit keep the old chuck radius
export const CHUCK_BODY_R = 2.2, CHUCK_JAW_R = .6;     // chuck body radius; jaw radial length (chuck.js draws them)
export const KNURL_PRESS = .03, KNURL_RPM = 400, THREAD_RPM = 500, THREAD_DEPTH = .6134; // x pitch
export const PITCHES = [1, 1.25, 1.5, 2, 2.5, 3], FEEDS = [.05, .1, .2, .4];             // mm, mm/rev
export const mm = (v, d = 2) => (v * 10).toFixed(d);
export const MILL_TOOLS = {
  T1: { r: .225, maxDoc: .5, color: 0x38bdf8 },
  T2: { r: .375, maxDoc: .7, color: 0xf59e0b },
  T3: { r: .575, maxDoc: .8, color: 0x10b981 },
};
export const CRASH_PENALTY = .15, MAX_PENALTY = .6; // share of the payout
export const HEAT_BAND = .05;                       // per-point error shown as "in tolerance"
