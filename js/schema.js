// Checks the data/*.json files against the specs below. A bad value throws DataError naming the file and the field,
// e.g. "data/levels.json: levels[1].tolerance must be a number above 0, got -1". Keys starting with "$" are comments
// and are ignored; any other key the spec does not list is an error, so a misspelt field name cannot pass silently.
//
// Spec kinds: num {min,max,int,gt}, bool, str, color ("#rrggbb"), enum {values}, arr {of,min,max},
// obj {keys, opt} (keys not listed in opt are required), map {of} (any keys, each value checked).

export class DataError extends Error {
  constructor(message) { super(message); this.name = 'DataError'; }
}

const show = v => JSON.stringify(v) ?? String(v);
const join = (path, k) => (path ? `${path}.${k}` : k);

function fail(file, path, msg, v) {
  const where = path || 'the file';
  throw new DataError(`data/${file}.json: ${where} ${msg}${v === undefined ? '' : `, got ${show(v)}`}`);
}

export function checkValue(spec, v, file, path = '') {
  switch (spec.t) {
    case 'num': {
      if (typeof v !== 'number' || !Number.isFinite(v)) fail(file, path, 'must be a number', v);
      if (spec.int && !Number.isInteger(v)) fail(file, path, 'must be a whole number', v);
      if (spec.gt !== undefined && !(v > spec.gt)) fail(file, path, `must be above ${spec.gt}`, v);
      if (spec.min !== undefined && v < spec.min) fail(file, path, `must be ${spec.min} or more`, v);
      if (spec.max !== undefined && v > spec.max) fail(file, path, `must be ${spec.max} or less`, v);
      return;
    }
    case 'bool':
      if (typeof v !== 'boolean') fail(file, path, 'must be true or false', v);
      return;
    case 'str':
      if (typeof v !== 'string' || (!spec.empty && !v.trim())) fail(file, path, 'must be text', v);
      return;
    case 'color':
      if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) fail(file, path, 'must be a colour like "#1a2b3c"', v);
      return;
    case 'enum':
      if (!spec.values.includes(v)) fail(file, path, `must be one of ${spec.values.map(x => `"${x}"`).join(', ')}`, v);
      return;
    case 'arr':
      if (!Array.isArray(v)) fail(file, path, 'must be a list', v);
      if (spec.min !== undefined && v.length < spec.min) fail(file, path, `needs ${spec.min} or more items`, v);
      if (spec.max !== undefined && v.length > spec.max) fail(file, path, `allows ${spec.max} items at most`, v.length);
      v.forEach((item, i) => checkValue(spec.of, item, file, `${path}[${i}]`));
      return;
    case 'obj': {
      if (!v || typeof v !== 'object' || Array.isArray(v)) fail(file, path, 'must be an object { }', v);
      for (const k of Object.keys(v)) {
        if (!k.startsWith('$') && !(k in spec.keys)) fail(file, join(path, k), 'is not a field this file knows (check the spelling)');
      }
      for (const [k, sub] of Object.entries(spec.keys)) {
        if (v[k] === undefined) {
          if (spec.opt?.includes(k)) continue;
          fail(file, join(path, k), 'is missing');
        }
        checkValue(sub, v[k], file, join(path, k));
      }
      return;
    }
    case 'map':
      if (!v || typeof v !== 'object' || Array.isArray(v)) fail(file, path, 'must be an object { }', v);
      for (const [k, item] of Object.entries(v)) {
        if (!k.startsWith('$')) checkValue(spec.of, item, file, join(path, k));
      }
      return;
    default:
      throw new Error(`schema: unknown spec kind ${spec.t}`);
  }
}

const num = o => ({ t: 'num', ...o });
const PAIRS = { t: 'arr', min: 1, of: { t: 'arr', min: 2, max: 2, of: { t: 'str' } } };
const pt = { t: 'obj', keys: { x: num({}), y: num({}), r: num({ gt: 0 }), cw: { t: 'bool' } }, opt: ['r', 'cw'] };

// One spec per data file. data/levels.json is the level list; its semantic rules (reach, depth, arcs) are in levels.js.
export const SPECS = {
  levels: {
    t: 'obj',
    keys: {
      machines: { t: 'map', of: { t: 'bool' } },
      levels: {
        t: 'arr', min: 1, of: {
          t: 'obj',
          keys: {
            id: { t: 'str' }, name: { t: 'str' },
            machine: { t: 'enum', values: ['lathe', 'mill'] },
            tolerance: num({ gt: 0 }), payout: num({ gt: 0 }),
            profile: { t: 'arr', of: { t: 'obj', keys: { z0: num({}), z1: num({}), r0: num({ gt: 0 }), r1: num({ gt: 0 }), curve: { t: 'enum', values: ['round'] } }, opt: ['curve'] } },
            ops: { t: 'arr', of: { t: 'obj', keys: { tool: { t: 'str' }, z: num({}), path: { t: 'arr', min: 2, of: pt } } } },
            features: { t: 'arr', of: { t: 'obj', keys: { type: { t: 'enum', values: ['knurl', 'thread'] }, z0: num({ min: 0 }), z1: num({}), pitch: num({ gt: 0 }) }, opt: ['pitch'] } },
            mustFail: { t: 'arr', of: { t: 'arr', min: 2, max: 2, of: num({}) } },
            bore: { t: 'obj', keys: { z0: num({ min: 0 }), r: num({ gt: 0 }) } },
          },
          opt: ['profile', 'ops', 'features', 'mustFail', 'bore'],
        },
      },
    },
    opt: ['machines'],
  },
  game: {
    t: 'obj',
    keys: {
      start: { t: 'obj', keys: { empty: { t: 'bool' }, mesh: { t: 'bool' } } },
      defaults: { t: 'obj', keys: { jogStep: num({ min: 0 }), feed: num({ gt: 0 }), pitch: num({ gt: 0 }) } },
      controls: { t: 'obj', keys: { jogSteps: { t: 'arr', min: 1, of: num({ min: 0 }) } } },
      penalties: { t: 'obj', keys: { crash: num({ min: 0, max: 1 }), maxCrash: num({ min: 0, max: 1 }) } },
      scoring: { t: 'obj', keys: { millScale: num({ gt: 0 }) } },
      freeTolerance: num({ gt: 0 }),
      heatBand: num({ gt: 0 }),
    },
  },
  tools: {
    t: 'obj',
    keys: {
      lathe: {
        t: 'map', of: {
          t: 'obj',
          keys: {
            name: { t: 'str' }, desc: { t: 'str' }, color: { t: 'color' },
            width: num({ gt: 0 }), maxDoc: num({ gt: 0 }), reach: num({ gt: 0 }), block: num({ gt: 0 }),
            rpm: num({ gt: 0 }), maxRpm: num({ gt: 0 }),
            edge: { t: 'arr', min: 3, of: { t: 'arr', min: 2, max: 2, of: num({}) } },
            noseRadius: num({ gt: 0 }),
            kind: { t: 'enum', values: ['thread', 'knurl', 'drill', 'boring'] },
            size: { t: 'str' },
            sizes: { t: 'arr', min: 1, of: { t: 'obj', keys: { id: { t: 'str' }, width: num({ gt: 0 }), maxDoc: num({ gt: 0 }), reach: num({ gt: 0 }), noseRadius: num({ gt: 0 }) }, opt: ['width', 'maxDoc', 'reach', 'noseRadius'] } },
          },
          opt: ['edge', 'noseRadius', 'kind', 'size', 'sizes'],
        },
      },
      mill: { t: 'map', of: { t: 'obj', keys: { r: num({ gt: 0 }), maxDoc: num({ gt: 0 }), color: { t: 'color' } } } },
      hand: {
        t: 'map', of: {
          t: 'obj',
          keys: {
            key: { t: 'str' }, label: { t: 'str' }, hint: { t: 'str' },
            side: { t: 'enum', values: ['out', 'in', 'drill', 'mark'] },
            tip: { t: 'obj', keys: { w: num({ gt: 0 }), shape: { t: 'enum', values: ['round', 'bevel', 'flat'] } } },
            shank: num({ gt: 0 }),
            rate: { t: 'obj', keys: { wood: num({ gt: 0 }), steel: num({ gt: 0 }) } }, // not for side 'mark' (it cuts nothing)
            limit: { t: 'obj', keys: { wood: num({ gt: 0 }), steel: num({ gt: 0 }) } },
            color: { t: 'color' }, // only for side 'mark': the ink
            size: { t: 'str' },
            sizes: { t: 'arr', min: 1, of: { t: 'obj', keys: { id: { t: 'str' }, w: num({ gt: 0 }), limit: { t: 'obj', keys: { wood: num({ gt: 0 }), steel: num({ gt: 0 }) } } }, opt: ['w', 'limit'] } },
          },
          opt: ['shank', 'size', 'sizes', 'rate', 'limit', 'color'],
        },
      },
      handModel: {
        t: 'obj',
        keys: {
          wood: { t: 'color' }, brass: { t: 'color' }, steel: { t: 'color' }, rest: { t: 'color' }, paper: { t: 'color' },
          handleLength: num({ gt: 0 }), shankLength: num({ gt: 0 }),
        },
      },
    },
  },
  materials: {
    t: 'obj',
    keys: {
      wood: { t: 'obj', keys: { rpm: num({ gt: 0 }), load: num({ gt: 0 }), heat: num({ gt: 0 }), tone: { t: 'enum', values: ['ash', 'oak', 'walnut'] }, seed: num({ int: true }) } },
      // one row per free-stock material; the keys are the material ids (steel, wood, aluminium, brass)
      stock: {
        t: 'map',
        of: {
          t: 'obj',
          keys: {
            label: { t: 'str' }, color: { t: 'color' }, hand: { t: 'enum', values: ['steel', 'wood'] }, sparks: { t: 'bool' },
            vPref: num({ gt: 0 }), bueBelow: num({ min: 0 }), abrasion: num({ gt: 0 }), damp: num({ gt: 0 }),
            load: num({ gt: 0 }), heat: num({ gt: 0 }), rpm: num({ gt: 0 }), vMax: num({ gt: 0 }),
          },
          opt: ['load', 'heat', 'rpm', 'vMax'],
        },
      },
      sanding: {
        t: 'obj',
        keys: {
          grits: { t: 'arr', min: 1, of: num({ int: true, gt: 0 }) },
          floor: { t: 'arr', min: 1, of: num({ min: 0, max: 1 }) },
          stock: num({ min: 0, max: 1 }), cut: num({ gt: 0 }), rate: num({ gt: 0 }),
        },
      },
      // oil and wax on wood (the hand tool's Finish row): darken and roughness are shares
      finish: {
        t: 'obj',
        keys: {
          oil: { t: 'obj', keys: { label: { t: 'str' }, darken: num({ gt: 0, max: 1 }), roughness: num({ min: 0, max: 1 }) } },
          wax: { t: 'obj', keys: { label: { t: 'str' }, darken: num({ gt: 0, max: 1 }), roughness: num({ min: 0, max: 1 }) } },
        },
      },
    },
  },
  stock: {
    t: 'obj',
    keys: {
      default: { t: 'obj', keys: { len: num({ gt: 0 }), radius: num({ gt: 0 }) } },
      minRadius: num({ gt: 0 }),
      limits: { t: 'obj', keys: { maxLen: num({ gt: 0 }), maxDia: num({ gt: 0 }), maxFileBytes: num({ gt: 0, int: true }) } },
      desk: { t: 'obj', keys: { maxLen: num({ gt: 0 }), maxRadius: num({ gt: 0 }) } },
      tailSupport: { t: 'obj', keys: { bench: num({ min: 0 }), desk: num({ min: 0 }) } },
      bowl: { t: 'obj', keys: { len: num({ gt: 0 }), radius: num({ gt: 0 }), maxLen: num({ gt: 0 }), floor: num({ gt: 0 }) } },
    },
  },
  machines: {
    t: 'obj',
    keys: {
      lathe: {
        t: 'obj',
        keys: {
          post: num({ gt: 0 }),
          angleMax: num({ gt: 0, max: 90 }),
          centreR: num({ gt: 0 }),
          chuck: { t: 'obj', keys: { z: num({}), r: num({ gt: 0 }), offR: num({ gt: 0 }), bodyR: num({ gt: 0 }), jawR: num({ gt: 0 }) } },
          knurl: { t: 'obj', keys: { press: num({ gt: 0 }), rpm: num({ gt: 0 }), designs: { t: 'arr', min: 1, max: 4, of: { t: 'obj', keys: { id: { t: 'enum', values: ['diamond', 'straight', 'left', 'right'] }, label: { t: 'str' } } } }, pitches: { t: 'arr', min: 1, max: 16, of: num({ gt: 0 }) } } },
          thread: { t: 'obj', keys: { rpm: num({ gt: 0 }) } },
          feeds: { t: 'obj', keys: { list: { t: 'arr', min: 1, of: num({ gt: 0 }) } } },
          pitches: { t: 'obj', keys: { list: { t: 'arr', min: 1, of: num({ gt: 0 }) } } },
          steady: { t: 'obj', keys: { width: num({ gt: 0 }), reach: num({ gt: 0 }), minLen: num({ gt: 0 }), fromChuck: num({ min: 0 }), fromEnd: num({ min: 0 }) } },
        },
      },
      mill: { t: 'obj', keys: { size: num({ gt: 0 }), top: num({ gt: 0 }), safe: num({ gt: 0 }), floor: num({ min: 0 }) } },
      chucking: { t: 'obj', keys: { G: num({ gt: 0 }), tap: num({ gt: 0, max: 1 }), tight: num({ gt: 0 }), resid3: num({ min: 0, max: 1 }), snap: num({ min: 0 }) } },
    },
  },
  graphics: {
    t: 'obj',
    keys: {
      levels: { t: 'arr', min: 1, of: { t: 'str' } },
      effects: { t: 'arr', min: 1, of: { t: 'str' } },
      presets: {
        t: 'map',
        of: {
          t: 'obj',
          keys: {
            dpr: num({ gt: 0, max: 4 }), shadow: num({ int: true, gt: 0 }), scenery: num({ int: true, min: 0, max: 2 }),
            hdr: { t: 'bool' }, ssao: { t: 'bool' }, reflection: { t: 'bool' }, volumetrics: { t: 'bool' },
            bloom: { t: 'bool' }, tonemap: { t: 'bool' }, rim: { t: 'bool' },
          },
        },
      },
    },
  },
  scene: {
    t: 'obj',
    keys: {
      background: { t: 'color' },
      camera: { t: 'obj', keys: { fov: num({ gt: 0, max: 179 }), near: num({ gt: 0 }), far: num({ gt: 0 }), damping: num({ min: 0, max: 1 }), minDistance: num({ gt: 0 }), maxDistance: num({ gt: 0 }), minPolar: num({}), maxPolar: num({}), minAzimuth: num({}), maxAzimuth: num({}) } },
      ambient: { t: 'obj', keys: { colour: { t: 'color' }, intensity: num({ min: 0 }) } },
      key: { t: 'obj', keys: { colour: { t: 'color' }, intensity: num({ min: 0 }), position: { t: 'arr', min: 3, max: 3, of: num({}) } } },
      rim: { t: 'obj', keys: { colour: { t: 'color' }, intensity: num({ min: 0 }), position: { t: 'arr', min: 3, max: 3, of: num({}) } } },
      environmentIntensity: num({ min: 0 }),
      lamp: { t: 'obj', keys: { colour: { t: 'color' }, position: { t: 'arr', min: 3, max: 3, of: num({}) }, intensity: { t: 'obj', keys: { bench: num({ gt: 0 }), desk: num({ gt: 0 }) } }, distance: num({ gt: 0 }), decay: num({ min: 0 }), angle: num({ gt: 0, max: 1.57 }), penumbra: num({ min: 0, max: 1 }) } },
      bench: { t: 'obj', keys: { x0: num({}), x1: num({}), z0: num({}), z1: num({}), top: num({}), floor: num({}), tray: { t: 'obj', keys: { z0: num({}), z1: num({}), y: num({}) } } } },
      deskBench: { t: 'obj', keys: { x0: num({}), lengthPad: num({}), z0: num({}), z1: num({}), top: num({}), floor: num({}) } },
      reflection: { t: 'obj', keys: { center: { t: 'arr', min: 2, max: 2, of: num({}) }, size: { t: 'arr', min: 2, max: 2, of: num({ gt: 0 }) }, strength: num({ min: 0, max: 1 }) } },
      chips: { t: 'obj', keys: { count: num({ int: true, gt: 0 }) } },
    },
  },
  ui: {
    t: 'obj',
    keys: {
      theme: { t: 'obj', keys: { bg: { t: 'color' }, panel: { t: 'color' }, line: { t: 'color' }, btn: { t: 'color' }, btnLine: { t: 'color' }, well: { t: 'color' }, dialog: { t: 'color' }, field: { t: 'color' }, fieldLine: { t: 'color' }, chipOn: { t: 'color' }, deep: { t: 'color' }, frame: { t: 'color' }, ink: { t: 'color' }, dim: { t: 'color' }, scaleInk: { t: 'color' }, acc: { t: 'color' }, onAcc: { t: 'color' }, ok: { t: 'color' }, warn: { t: 'color' }, danger: { t: 'color' }, dangerBg: { t: 'color' }, dangerInk: { t: 'color' }, fatal: { t: 'color' }, canvas: { t: 'color' }, cut: { t: 'color' }, t: { t: 'str' }, ease: { t: 'str' }, uiH: { t: 'str' }, jog: { t: 'str' } } },
      toast: { t: 'obj', keys: { ms: num({ gt: 0 }), warnMs: num({ gt: 0 }), errorMs: num({ gt: 0 }) } },
      sheetTitles: { t: 'obj', keys: { tool: { t: 'str' }, angle: { t: 'str' }, rpm: { t: 'str' }, feed: { t: 'str' } } },
      blueprint: { t: 'obj', keys: { min: num({ gt: 0 }), max: num({ gt: 0 }), start: num({ gt: 0 }), fit: num({ gt: 0 }), phoneStart: num({ gt: 0 }), phoneMaxWidth: num({ gt: 0 }), step: num({ gt: 1 }) } },
      lcd: { t: 'obj', keys: { ink: { t: 'color' }, off: { t: 'color' }, bg: { t: 'color' }, dotPx: num({ gt: 0 }) } },
      freeMode: { t: 'obj', keys: { shapes: PAIRS, axes: PAIRS, modelAxes: PAIRS, materials: PAIRS } },
    },
  },
};

// Rules that look at more than one file (run by checkAll after every file passes its spec).
// Each throws DataError naming the file and field, like the spec checks.
export const RULES = [
  all => {
    const { jogStep } = all.game.defaults, { jogSteps } = all.game.controls;
    if (!jogSteps.includes(jogStep)) throw new DataError(`data/game.json: defaults.jogStep must be one of controls.jogSteps ${show(jogSteps)}, got ${show(jogStep)}`);
  },
  all => {
    const { feed } = all.game.defaults, { list } = all.machines.lathe.feeds;
    if (!list.includes(feed)) throw new DataError(`data/game.json: defaults.feed must be one of data/machines.json lathe.feeds.list ${show(list)}, got ${show(feed)}`);
  },
  all => {
    const { pitch } = all.game.defaults, { list } = all.machines.lathe.pitches;
    if (!list.includes(pitch)) throw new DataError(`data/game.json: defaults.pitch must be one of data/machines.json lathe.pitches.list ${show(list)}, got ${show(pitch)}`);
  },
  all => {
    const { grits, floor } = all.materials.sanding;
    if (grits.length !== floor.length) throw new DataError(`data/materials.json: sanding.floor needs one value per grit (${grits.length}), got ${floor.length}`);
    grits.forEach((g, i) => { if (i && g <= grits[i - 1]) throw new DataError(`data/materials.json: sanding.grits must rise (finest last), got ${show(grits)}`); });
    floor.forEach((f, i) => { if (i && f > floor[i - 1]) throw new DataError(`data/materials.json: sanding.floor must not rise: each finer grit leaves a smoother surface, got ${show(floor)}`); });
  },
  all => {
    // a cutting hand tool needs its rate and limit; the blue marker (side mark) cuts nothing and needs its colour instead
    for (const [key, t] of Object.entries(all.tools.hand)) {
      if (key.startsWith('$')) continue;
      if (t.side === 'mark' ? !t.color : !(t.rate && t.limit)) throw new DataError(`data/tools.json: hand.${key} ${t.side === 'mark' ? 'is a marker and needs a color' : 'is a cutting tool and needs rate and limit'}`);
    }
  },
  all => {
    const { stock } = all.materials;
    if (!stock.steel || !stock.wood) throw new DataError('data/materials.json: stock must have a steel and a wood row');
    for (const k of ['load', 'heat', 'rpm']) if (stock.wood[k] !== undefined) throw new DataError(`data/materials.json: stock.wood.${k} is set in the wood block (wood.${k}), not here`);
  },
  all => {
    for (const [value] of all.ui.freeMode.materials) {
      if (!all.materials.stock[value]) throw new DataError(`data/ui.json: freeMode.materials has "${value}", which is not a row in data/materials.json stock`);
    }
  },
  all => {
    const s = all.stock;
    if (s.default.radius < s.minRadius) throw new DataError(`data/stock.json: default.radius must be minRadius (${s.minRadius}) or more, got ${show(s.default.radius)}`);
  },
  all => {
    const { levels, presets, effects } = all.graphics, names = Object.keys(presets).filter(k => !k.startsWith('$'));
    if (JSON.stringify([...names].sort()) !== JSON.stringify([...levels].sort())) throw new DataError(`data/graphics.json: presets must have one entry per level ${show(levels)}, got ${show(names)}`);
    for (const e of effects) for (const n of names) if (typeof presets[n][e] !== 'boolean') throw new DataError(`data/graphics.json: presets.${n}.${e} must be true or false (every effect needs a switch in every preset)`);
  },
  all => {
    const b = all.stock.bowl;
    if (b.maxLen > 10) throw new DataError(`data/stock.json: bowl.maxLen must be 10 cm or less (a short bar), got ${show(b.maxLen)}`);
    if (b.len > b.maxLen) throw new DataError(`data/stock.json: bowl.len must be bowl.maxLen (${b.maxLen}) or less, got ${show(b.len)}`);
    if (b.floor >= b.len) throw new DataError(`data/stock.json: bowl.floor must be shorter than bowl.len (${b.len}), got ${show(b.floor)}`);
    if (2 * b.radius > all.stock.limits.maxDia) throw new DataError(`data/stock.json: bowl.radius is wider than limits.maxDia (${all.stock.limits.maxDia}) allows, got ${show(b.radius)}`);
  },
  all => {
    const m = all.machines.mill;
    if (m.floor >= m.top) throw new DataError(`data/machines.json: mill.floor must be below mill.top (${m.top}), got ${show(m.floor)}`);
  },
];
export function checkAll(all) {
  for (const rule of RULES) rule(all);
  return all;
}

// Checks one parsed data file. Throws DataError on the first bad value.
export function checkFile(name, data) {
  const spec = SPECS[name];
  if (!spec) throw new DataError(`data/${name}.json: no spec for this file`);
  checkValue(spec, data, name);
  return data;
}

export function parseJSON(text, name) {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new DataError(`data/${name}.json: not valid JSON (${e.message})`);
  }
}
