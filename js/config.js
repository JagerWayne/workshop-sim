// Machine constants. Most values come from data/*.json (see data/README.md); this file turns them into the names the code uses.
// Level content lives in data/levels.json.
import { DATA } from './data.js'; // loads and checks the data files first (data.js awaits them)
const { game, tools, stock, machines } = DATA;

// Slice size stays in code: the engine, the exporters and the lathe model are built around 0.1 mm slices.
export const DZ = .01;
export const MIN_R = stock.minRadius;
// Lathe stock. Free mode changes it with setStock(); the level data and ?test always use the default bar (stock.json).
// DZ stays 0.1 mm, so SLICES grows with the length. K = view and geometry scale: the machine is drawn at its
// native size and the stock at 1/K, so a 25 cm bar still sits in the same picture (see lathe.js).
export let LEN = stock.default.len, SLICES = Math.round(stock.default.len / DZ), BAR_R = stock.default.radius, K = 1;
export function setStock(len, r) {
  LEN = len; BAR_R = r;
  SLICES = Math.round(len / DZ);
  K = Math.max(1, r / 1.5); // 1.5 cm: the default bar radius, so bigger bars are drawn smaller
}
// Free stock up to the desk limits (stock.json) runs on the desk lathe; everything else, and every order, on the bench lathe.
export const deskFits = (len, r) => len <= stock.desk.maxLen + 1e-9 && r <= stock.desk.maxRadius + 1e-9;
export const machineFor = ({ free, len, r }) => (free && deskFits(len, r) ? 'desk' : 'bench');
// Long stock gets a tailstock centre in its free end (stock.json tailSupport, in cm).
export const tailSupport = s => s.len > (machineFor(s) === 'desk' ? stock.tailSupport.desk : stock.tailSupport.bench) + 1e-9;
export const CENTRE_R = machines.lathe.centreR;   // quill radius in view units; the 45 degree point starts at the stock end
export const SIZE = machines.mill.size, RES = 64, TOP = machines.mill.top, SAFE = machines.mill.safe, FLOOR = machines.mill.floor;   // mill stock
export const CELL = SIZE / (RES - 1);

// Lengths are in cm (1 unit = 10 mm). rpm = the speed picked with the tool, maxRpm = the fastest it is allowed. width = cutting edge, reach = tip to holder, block = holder width.
const colour = hex => parseInt(hex.slice(1), 16);
const named = o => Object.entries(o).filter(([k]) => !k.startsWith('$')); // "$" keys are comments in the JSON
const plain = o => Object.fromEntries(named(o));
// round nose: a quarter-ish arc of radius R from the tip, then straight up to the reach
const roundNose = (R, reach) => [...Array.from({ length: 13 }, (_, i) => { const a = (i - 6) * Math.PI / 12; return [R * Math.sin(a), R - R * Math.cos(a)]; }), [R, reach], [-R, reach]];
export const LATHE_TOOLS = {};
for (const [key, raw] of named(tools.lathe)) {
  const { noseRadius, ...t } = plain(raw);
  LATHE_TOOLS[key] = { ...t, color: colour(t.color) };
  if (noseRadius !== undefined) LATHE_TOOLS[key].edge = roundNose(noseRadius, t.reach);
}
export const POST = machines.lathe.post, ANGLE_MAX = machines.lathe.angleMax; // tip to holder swivel axis; holder angle limit, degrees
export const CHUCK_Z = machines.lathe.chuck.z, CHUCK_R = machines.lathe.chuck.r; // jaw tips; CHUCK_R is the collision envelope (jaws at full reach)
export const CHUCK_OFF_R = machines.lathe.chuck.offR;                       // the offset and contact limit keep the old chuck radius
export const CHUCK_BODY_R = machines.lathe.chuck.bodyR, CHUCK_JAW_R = machines.lathe.chuck.jawR; // chuck body radius; jaw radial length (chuck.js draws them)
export const KNURL_PRESS = machines.lathe.knurl.press, KNURL_RPM = machines.lathe.knurl.rpm, THREAD_RPM = machines.lathe.thread.rpm;
export const THREAD_DEPTH = .6134; // x pitch: thread tooth depth, fixed in code (see data/README.md)
export const PITCHES = machines.lathe.pitches.list, FEEDS = machines.lathe.feeds.list; // mm, mm/rev
export const mm = (v, d = 2) => (v * 10).toFixed(d);
export const MILL_TOOLS = {};
for (const [key, t] of named(tools.mill)) MILL_TOOLS[key] = { r: t.r, maxDoc: t.maxDoc, color: colour(t.color) };
export const CRASH_PENALTY = game.penalties.crash, MAX_PENALTY = game.penalties.maxCrash; // share of the payout
export const HEAT_BAND = game.heatBand;                       // per-point error shown as "in tolerance"
