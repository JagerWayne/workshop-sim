// Realism for the bench lathe: materials, surface finish, chatter and tool wear.
// Pure: no DOM, no Three.js, no data.js import, so node can run selfCheck(stock, wood) with data/materials.json.
// Units match lathe.js: cm, rpm, feed in mm per rev, surface speed in m/min. The chatter, wear and finish effects are
// neutral while realism is off (the default, see setRealism). Material numbers (load, heat, rpm, vMax) always apply.
// Steel and wood carry today's numbers, so they cut the same with realism on or off.

let on = false;
export const setRealism = v => { on = !!v; };
export const realismOn = () => on;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Material rows, built by setMaterials from data/materials.json. Every number is finite: an absent limit is Infinity.
// load, heat: multipliers on the strain and heat a cut adds (steel = 1). abrasion: wear per cm3 removed (steel = 1).
// rpm, vMax: top spindle speed and top surface speed (m/min). vPref: surface speed the tool wears at, faster wears faster.
// bueBelow: below this surface speed (m/min) a built-up edge drags onto the finish (0 = never). damp: chatter resistance (steel = 1).
// hand: which rate and limit row of tools.json the hand tools use ('steel' or 'wood'). sparks: throws sparks when cut.
let MATERIALS = null;
export function setMaterials(stock, wood) {
  MATERIALS = {};
  for (const [id, r] of Object.entries(stock)) {
    if (id.startsWith('$')) continue; // a comment key, not a material
    const w = id === 'wood'; // load, heat and rpm of wood live in the wood block, so they are not copied here
    MATERIALS[id] = {
      label: r.label, color: r.color, hand: r.hand, sparks: r.sparks,
      load: w ? wood.load : (r.load ?? 1), heat: w ? wood.heat : (r.heat ?? 1), rpm: w ? wood.rpm : (r.rpm ?? Infinity),
      vMax: r.vMax ?? Infinity, vPref: r.vPref, bueBelow: r.bueBelow, abrasion: r.abrasion, damp: r.damp,
    };
  }
}
export const materialIds = () => Object.keys(MATERIALS ?? {});
export const isMaterial = id => typeof id === 'string' && !!MATERIALS?.[id];
export const materialFor = name => { if (!MATERIALS) throw new Error('realism: setMaterials(stock, wood) first'); return MATERIALS[name] ?? MATERIALS.steel; };
// The material of a saved or snapshot stock. Records from before materials existed carry only the wood flag.
export const materialOf = e => (typeof e?.material === 'string' ? e.material : e?.wood ? 'wood' : 'steel');

// surface speed, m/min: pi x diameter (cm) x rpm, in metres
export function surfaceSpeed(diameter, rpm) {
  if (!(diameter > 0) || !(rpm > 0)) return 0;
  return Math.PI * diameter * rpm / 100;
}

// spindle cap: the tool's top rpm, the material's rpm, and its top surface speed at this bar radius, scaled for big bars.
// Steel and wood give today's numbers (their vMax is infinite).
export function rpmCap(mat, toolMaxRpm, barR) {
  const m = typeof mat === 'string' ? materialFor(mat) : mat;
  const top = Math.min(toolMaxRpm, m.rpm, m.vMax * 100 / (2 * Math.PI * barR));
  return Math.max(100, Math.round(top * Math.min(1, 1.5 / barR)));
}

// Roughness on finish.js's 0..1 scale. base = today's mark (.1 + .85 x depth share), returned unchanged when off.
// feed in mm/rev (0 for a hand move: no feed mark); noseRadius in cm (0 = sharp insert); diameter in cm; wear 0..1; chatter 0..1.
// Feed marks: peak height f^2 / (8 R). Built-up edge: aluminium and steel below bueBelow m/min.
const NOSE_SHARP = .03; // cm: nose radius used for a sharp insert
const RT_FULL = .004;   // cm: peak feed-mark height that reads as fully rough
export function surfaceRoughness({ feed = 0, noseRadius = 0, rpm = 0, diameter = 0, material = 'steel', wear = 0, chatter = 0, base = 0 } = {}) {
  if (!on || !(rpm > 0)) return clamp(base, 0, 1);
  const mat = materialFor(material), v = surfaceSpeed(diameter, rpm);
  const f = Math.max(0, feed) / 10, R = noseRadius > 0 ? noseRadius : NOSE_SHARP;
  const feedTerm = .5 * clamp(f * f / (8 * R) / RT_FULL, 0, 1);
  const wearTerm = .25 * clamp(wear, 0, 1);
  const chatterTerm = .5 * clamp(chatter, 0, 1);
  const bueTerm = mat.bueBelow > 0 && v < mat.bueBelow ? .5 * (1 - v / mat.bueBelow) : 0;
  return clamp(base + feedTerm + wearTerm + chatterTerm + bueTerm, 0, 1);
}

// Chatter amplitude, 0..1. length = cut's distance from the chuck face (cm); diameter = nominal bar diameter (cm), not the local radius;
// width = cutting edge width (cm); supported = tailstock centre or steady rest holds the bar.
// Zero below the onset (CHATTER_LD x material damp, doubled when supported), so sensible cuts and every existing order stay quiet.
// rpm only scales the amplitude a little, it does not set the onset.
const CHATTER_LD = 9;
export function chatter({ length = 0, diameter = 0, width = .5, rpm = 0, material = 'steel', supported = false } = {}) {
  if (!on || !(diameter > 0) || !(rpm > 0)) return 0;
  const mat = materialFor(material), ld = Math.max(0, length) / diameter;
  const onset = CHATTER_LD * mat.damp * (supported ? 2 : 1);
  if (ld <= onset) return 0;
  const over = clamp((ld - onset) / onset, 0, 1);
  const thin = 1.5 - .5 * clamp(width / .5, 0, 1); // narrow edges ring more
  const speed = .75 + .25 * clamp(rpm / 1200, 0, 1);
  return clamp(over * thin * speed * (supported ? .5 : 1), 0, 1);
}

// Tool wear: wear[tool] accumulates with the volume removed (cm3), scaled by abrasion, heat and speed.
// wear is a plain object, one number per tool key. Read it with wearOf (0..1). Store the object on the engine.
const WEAR_CM3 = 400;  // cm3 of steel one tool cuts before it is fully worn
const WEAR_LOAD = .6;  // extra strain on the tool at full wear
export const newWear = () => ({});
export function wearOf(wear, tool) { return clamp(wear?.[tool] ?? 0, 0, 1); }
// Linear in volume, so many small cuts add up the same as one big cut. A no-op while realism is off.
export function addWear(wear, tool, cm3, { material = 'steel', rpm = 0, diameter = 0 } = {}) {
  if (!on || !(cm3 > 0)) return wear;
  const mat = materialFor(material), speed = Math.max(1, surfaceSpeed(diameter, rpm) / mat.vPref);
  wear[tool] = (wear[tool] ?? 0) + cm3 * mat.abrasion * (.5 + .5 * mat.heat) * speed / WEAR_CM3;
  return wear;
}
// Load multiplier on the strain a cut adds: 1 with a sharp tool (or while off), rising to 1 + WEAR_LOAD when fully worn.
export function loadFactor(wear, tool) { return on ? 1 + WEAR_LOAD * wearOf(wear, tool) : 1; }
// Resets a tool to sharp (call when the tool is sharpened or replaced).
export function sharpen(wear, tool) { if (wear) wear[tool] = 0; return wear; }

// Self-test: returns { ok, failures, diag } like carve() in handtools.js. stock and wood are data/materials.json's
// "stock" and "wood". Restores the realism flag and the material table when done.
export function selfCheck(stock, wood) {
  const bad = [], ok = (c, m) => { if (!c) bad.push(m); };
  const was = on, had = MATERIALS;
  const diag = { D: 3 };
  try {
    setMaterials(stock, wood);
    const S = MATERIALS.steel, W = MATERIALS.wood, A = MATERIALS.aluminium, B = MATERIALS.brass;
    for (const flag of [false, true]) {
      setRealism(flag);
      ok(S.load === 1 && S.heat === 1 && S.sparks && S.hand === 'steel' && S.rpm === Infinity && S.vMax === Infinity, `steel row changed (on=${flag})`);
      ok(W.load === wood.load && W.heat === wood.heat && !W.sparks && W.hand === 'wood' && W.rpm === wood.rpm, `wood row changed (on=${flag})`);
      for (const barR of [.25, .5, 1, 1.5, 2.5, 5, 12.5]) for (const mx of [400, 600, 800, 1200, 1600]) {
        const oldS = Math.max(100, Math.round(Math.min(mx, Infinity) * Math.min(1, 1.5 / barR)));
        const oldW = Math.max(100, Math.round(Math.min(mx, wood.rpm) * Math.min(1, 1.5 / barR)));
        ok(rpmCap(S, mx, barR) === oldS, `steel rpmCap ${mx} at r ${barR}`);
        ok(rpmCap(W, mx, barR) === oldW, `wood rpmCap ${mx} at r ${barR}`);
      }
    }

    // off: every new effect is neutral
    setRealism(false);
    ok(surfaceRoughness({ feed: .3, noseRadius: 0, rpm: 100, diameter: 3, material: 'aluminium', wear: 1, chatter: 1, base: .42 }) === .42, 'roughness not neutral while off');
    ok(chatter({ length: 60, diameter: .5, rpm: 800 }) === 0, 'chatter not zero while off');
    const wOff = newWear();
    addWear(wOff, 'rough', 500, { material: 'steel', rpm: 800, diameter: 3 });
    ok(wearOf(wOff, 'rough') === 0 && loadFactor(wOff, 'rough') === 1, 'wear accumulated while off');

    // on: roughness
    setRealism(true);
    const base = { feed: .1, noseRadius: 0, rpm: 800, diameter: 3, material: 'steel', base: .2 };
    const r0 = surfaceRoughness(base);
    ok(r0 >= .2 && r0 <= 1, 'roughness below its base');
    for (const m of ['steel', 'wood', 'aluminium', 'brass']) {
      for (const feed of [0, .05, .1, .3, 1]) for (const R of [0, .3]) for (const rpm of [0, 100, 800, 1600]) for (const w of [0, .5, 1]) for (const c of [0, .5, 1]) {
        const v = surfaceRoughness({ feed, noseRadius: R, rpm, diameter: 3, material: m, wear: w, chatter: c, base: .5 });
        ok(Number.isFinite(v) && v >= 0 && v <= 1, `roughness ${v} out of 0..1 for ${m}`);
      }
    }
    ok(surfaceRoughness({ ...base, feed: .2 }) > r0, 'roughness should rise with feed');
    ok(surfaceRoughness({ ...base, noseRadius: .3 }) < r0, 'a round nose should leave a finer surface');
    ok(surfaceRoughness({ ...base, wear: .8 }) > r0, 'a worn tool should leave a rougher surface');
    ok(surfaceRoughness({ ...base, chatter: .8 }) > r0, 'chatter should roughen the surface');
    ok(surfaceRoughness({ ...base, material: 'aluminium', rpm: 100 }) > surfaceRoughness({ ...base, material: 'aluminium', rpm: 1200 }), 'aluminium should drag a built-up edge at low speed');
    ok(surfaceRoughness({ ...base, material: 'steel', rpm: 100 }) > surfaceRoughness({ ...base, material: 'steel', rpm: 800 }), 'steel should drag a built-up edge at very low speed');
    ok(surfaceRoughness({ ...base, material: 'brass', rpm: 100 }) === surfaceRoughness({ ...base, material: 'brass', rpm: 1200 }), 'brass should not drag a built-up edge');
    ok(surfaceRoughness({ ...base, material: 'wood', rpm: 100 }) === surfaceRoughness({ ...base, material: 'wood', rpm: 800 }), 'wood should not drag a built-up edge');

    // chatter: zero across the bench lathe's real range on a sensible cut, positive when long and thin, lower when supported
    let worst = 0;
    for (const width of [.12, .2, .28, .5, .6, .68, .9, 1.2]) for (const rpm of [100, 300, 800, 1600]) for (let z = 0; z <= 8; z += .5) for (const material of ['steel', 'aluminium', 'brass', 'wood']) for (const supported of [false, true]) {
      worst = Math.max(worst, chatter({ length: z, diameter: 2 * 1.5, width, rpm, material, supported }));
    }
    ok(worst === 0, `chatter ${worst} on a sensible default-bar cut`);
    const thinU = chatter({ length: 20, diameter: .5, rpm: 800, material: 'steel' });
    const thinS = chatter({ length: 20, diameter: .5, rpm: 800, material: 'steel', supported: true });
    ok(thinU > 0 && thinS > 0 && thinS < thinU, `long thin bar: unsupported ${thinU}, supported ${thinS}`);
    diag.chatter = [thinU, thinS];

    // wear: split-invariant, grows with volume, resets on sharpen
    const one = newWear(), ten = newWear();
    addWear(one, 'rough', 10, { material: 'steel', rpm: 800, diameter: 3 });
    for (let k = 0; k < 10; k++) addWear(ten, 'rough', 1, { material: 'steel', rpm: 800, diameter: 3 });
    ok(wearOf(one, 'rough') > 0 && Math.abs(wearOf(one, 'rough') - wearOf(ten, 'rough')) < 1e-12, 'wear is not split-invariant');
    ok(loadFactor(one, 'rough') > 1 && loadFactor(one, 'finish') === 1, 'worn tool should load more, other tools not');
    const hard = newWear(); addWear(hard, 'rough', 10, { material: 'steel', rpm: 1600, diameter: 3 });
    ok(wearOf(hard, 'rough') > wearOf(one, 'rough'), 'faster cutting should wear the tool more');
    const brassWear = newWear(); addWear(brassWear, 'rough', 10, { material: 'brass', rpm: 800, diameter: 3 });
    ok(wearOf(brassWear, 'rough') > 0 && wearOf(brassWear, 'rough') < wearOf(one, 'rough') && B.abrasion < S.abrasion && A.abrasion < S.abrasion, 'brass and aluminium are softer than steel: they should wear the tool less');
    sharpen(one, 'rough');
    ok(wearOf(one, 'rough') === 0 && loadFactor(one, 'rough') === 1, 'sharpen did not reset wear');
    diag.wear = wearOf(ten, 'rough');

    // stock records: the wood flag of an older save means wood
    ok(materialOf({ wood: true }) === 'wood' && materialOf({ wood: false }) === 'steel' && materialOf({ material: 'brass' }) === 'brass', 'materialOf');
  } finally {
    setRealism(was);
    MATERIALS = had;
  }
  return { ok: bad.length === 0, failures: bad, diag };
}
