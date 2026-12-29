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
          },
          opt: ['profile', 'ops', 'features', 'mustFail'],
        },
      },
    },
    opt: ['machines'],
  },
};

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
