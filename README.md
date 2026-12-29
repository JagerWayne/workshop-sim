# Precision Shop 3D

A browser CNC simulator with one lathe and one mill. Turn or mill the stock to match the order's blueprint, then submit the part for a score.

**Live:** https://jagerwayne.github.io/workshop-sim/

## Run locally

```
python -m http.server
```

Open http://localhost:8000/. Modules and `fetch` do not work from `file://`, so serve the folder. Internet is needed: Three.js 0.188.0 loads from the jsDelivr CDN and fonts from Google Fonts.

## Controls

The mill is switched off for now (`"machines": { "mill": false }` in `data/levels.json`); its code and orders are kept and still self-tested.

**Units:** sizes are shown in mm, with cm beside them. Stock is Ø30 × 80 mm; Z is measured from the chuck end.

**Cut tab**
- Tools: ROUGH, FINISH, GROOVE, THREAD, KNURL (each shows its max depth of cut). The tool stops against metal it cannot cut, and against the chuck; that counts as a crash.
- Scroll wheels by default: Z, cross slide (shown as diameter Ø) and compound, with zero buttons. The **Arrows** button shows the jog pad and arrow keys / WASD instead. Steps: Hold, 0.1, 1, 10 mm.
- **Power feed:** pick mm/rev, **Set stop here**, move to the start, **Start feed**.
- **Threading:** turn the diameter, set the stop at the chuck end of the thread, move to the start, choose THREAD and a pitch, then **Start thread cycle** (five passes, 100–500 RPM).
- **Knurling:** up to 600 RPM, press no more than 0.3 mm and traverse.
- **Coolant:** dry heavy cutting builds heat; overheating is a crash.

**Screen:** the top-down view follows the tool (🔍 zoom, ▣ show/hide, tap to enlarge); 💡 switches the work lamp.

**Tool holder:** turn it up to ±45° on the protractor (thread and knurl tools stay square). Tools: rough, finish, groove, flat, angled, round, thread, knurl. Chips pile up until Reset Stock.

**Export:** ↓ GLB / ↓ OBJ save the part you machined (GLB in metres, OBJ in millimetres; threads and knurl teeth are real geometry).

**Panel tab:** a six-line, 24-character dot-matrix control screen with a direction pad, OK, Back and a drag or scroll wheel for values. HOW TO walks through the current order step by step, ticks finished steps and presets the tool with OK.

**Speeds:** each tool picks its own RPM and limits how fast it can go; RPM moves in steps of 10. LOAD lights on the Panel tab show strain on the tool.

**Measure tab** (spindle stopped, tool retracted): vernier caliper (outside Ø, groove depth, length), micrometer, steel rule and thread pitch gauge.

## Orders: `data/levels.json`

`levels` is an array of orders. Every field is described in [`data/README.md`](data/README.md). Common fields:
- `id`: unique string; paid orders are remembered by it.
- `name`, `machine` (`"lathe"` or `"mill"`), `tolerance` (mm, > 0), `payout` (> 0).

**Lathe** may add `features`: `{ "type": "knurl", "z0", "z1" }` or `{ "type": "thread", "z0", "z1", "pitch" }` (pitch in mm), which must be made to pass. It adds `profile`: segments `{ "z0", "z1", "r0", "r1" }` that run from z = 0 to z = 8 with no gaps or overlaps. Lengths and radii in this file are in cm (0.25–1.5 radius), linear from r0 to r1. `"curve": "round"` gives a quarter-circle shoulder. Optional `mustFail` lists z ranges that must fail if left uncut.

**Mill** adds `ops`: `{ "tool", "z", "path" }` items.
- `tool`: T1, T2 or T3.
- `z`: cut floor height, 0.15 up to below 1.5 (stock top). The depth 1.5 − z must not exceed the tool's max: T1 0.5, T2 0.7, T3 0.8.
- `path`: at least two `{ "x", "y" }` points within ±3 mm. A point with `"r"` and `"cw"` cuts an arc from the previous point (`true` = G02, `false` = G03).

Lathe example:

```json
{ "id": "lathe-step", "name": "Step Demo", "machine": "lathe", "tolerance": 0.08, "payout": 200, "profile": [{ "z0": 0, "z1": 4, "r0": 1.5, "r1": 1.5 }, { "z0": 4, "z1": 8, "r0": 1.0, "r1": 1.0 }], "mustFail": [[4, 8]] }
```

Mill example:

```json
{ "id": "mill-slot", "name": "Slot Demo", "machine": "mill", "tolerance": 0.02, "payout": 300, "ops": [{ "tool": "T3", "z": 0.9, "path": [{ "x": -1, "y": 0 }, { "x": 1, "y": 0 }] }] }
```

**Adding a level:** append an object to `levels`, keep the file valid JSON, then open the page with `?test`. Bad data stops the game with "Could not load the levels". The self-test also checks that untouched stock fails, that each mill op is needed, that a floor 0.1 mm shallower fails, and that the preset passes with no crashes.

## Scoring

- Part and target are compared point by point: 800 radius slices (0.01 mm) along the bar (lathe) or a 64 × 64 height grid (mill). `avgErr` is the mean absolute error in mm.
- **Pass:** `avgErr` ≤ tolerance. A fail pays nothing.
- **Accuracy:** `(1 − avgErr / scale) × 100`, rounded and clamped to 0–100. Scale is 1 for lathe, 0.8 for mill.
- **Crash penalty:** 15% of pay per crash, up to 60%. Crashes never fail a part. Lathe: contact at ≤ 50 RPM, or a cut deeper than the tool's max. Mill: cutting with the spindle off, a G00 rapid through stock, or a cut deeper than the tool's max.
- **Payout:** `round(payout × accuracy / 100 × (1 − penalty))`.
- **Preset:** a pass with the preset shows "PASS with preset" and pays nothing. The flag lasts until Clear or a change of order.
- **Paid once:** an order pays on its first pass; later passes add nothing.
- **Progress:** saved in this browser's localStorage (`workshop-sim:v1`: score, cash, paid ids) on each payment. Clearing site data resets it. If storage is blocked, the game still runs but nothing is kept.
- **Part in progress:** the part on the lathe (an order or free stock, with its cut) is saved in IndexedDB (`precision-shop-parts`) after actions and when the page is hidden, and the start card offers "Continue part". It is cleared on Reset Stock, a new order or stock, and when the order is paid. Imported 3D models and square bars are not kept. Undo (Cut tab, hand panel, menu, Ctrl+Z) steps back one action at a time (20 steps); it never changes cash, paid orders or the crash count.

## Self-test: `?test`

Open http://localhost:8000/?test. `js/selftest.js` checks arc direction and rejects an impossible arc. For every order it checks that untouched and deliberately unfinished parts fail, turns each lathe order with the groove tool, and replays each mill preset in step and run modes (it must pass, with no crashes, and pay nothing). Results go to the console and the page title (`SELF-TEST PASS` / `SELF-TEST FAIL`). Test mode starts with empty progress and does not save it.

## Settings and data: `data/`

Every tunable setting lives in the nine JSON files in `data/`: game rules, orders, machines, tools, materials, stock, graphics, the 3D set and the UI colours. Read [`data/README.md`](data/README.md) for what each field means, its unit and its range. [`AGENTS.md`](AGENTS.md) explains how to change a value and check it. Bad data stops the game with a message that names the file and the field.

Check every field is documented: `node scripts/check-data-docs.mjs`.

## File layout

- `index.html`: markup and Three.js import map. `css/style.css`: styles.
- `data/`: all settings (see above). `js/data.js` loads and checks them; `js/schema.js` holds the schema and the cross-file rules.
- `js/main.js`: wiring only. It loads the orders, creates the shared state and the machines, and installs the feature modules.
- `js/app/`: the features behind `main.js`: `app.js` (shared state), `world.js` (machines and 3D set), `cutpanel.js` (tool, speed, feed, measure, control screen), `gcode.js` (mill program), `orders.js` (orders, submit, blueprint), `freestock.js` (free stock and chucking), `hand.js` (hand tools), `export.js` (save part), `menu.js` (menu buttons), `graphics.js` (quality), `input.js` (jog and keys), `loop.js` (frame loop), `dom.js` (small DOM helpers).
- `js/scene.js`: Three.js scene and camera. `js/levels.js`: builds presets and targets. `js/config.js`: machine constants, read from `data/`.
- `js/lathe.js`: lathe simulation. `js/mill.js`: mill simulation and G-code runner. `js/paths.js`: arcs and heightmap cutting.
- `js/scoring.js`: pass, accuracy, payout, heat colours. `js/storage.js`: saved progress.
- `js/chips.js`: swarf. `models/`: GLB exports of the lathe (rough tool and bar), with and without the workshop, at the game's scale.
- `js/measure.js`: measuring tools; `js/gauges.js`: their 3D models.
- `js/machine.js`: lathe body and work lamp. `js/workshop.js`: background. `js/topview.js`: top-down screen.
- `js/blueprint.js`: blueprint drawing. `js/audio.js`: sound. `js/selftest.js`: `?test` checks.
- `js/render/`: graphics pipeline and quality settings (`settings.js`, which reads the presets from `data/graphics.json`).
- `scripts/check-data-docs.mjs`: checks that every field in `data/` is documented.
