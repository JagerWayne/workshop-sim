# Precision Shop 3D

A browser CNC simulator with one lathe and one mill. Turn or mill the stock to match the order's blueprint, then submit the part for a score.

**Live:** https://jagerwayne.github.io/workshop-sim/

## Run locally

```
python -m http.server
```

Open http://localhost:8000/. Modules and `fetch` do not work from `file://`, so serve the folder. Internet is needed: Three.js 0.170.0 loads from the jsDelivr CDN and fonts from Google Fonts.

## Controls

**Lathe**
- Tool chips: ROUGHING, FINISHING, GROOVING (each shows its max depth of cut).
- RPM slider (0–2000). Touching stock at 50 RPM or below is a crash.
- Jog with the on-screen buttons, arrow keys or WASD. Step chips: Hold, 0.01, 0.1, 1 mm. Shift = fine jog. Z runs along the bar; X is shown as diameter Ø.

**Mill**
- Build a block from the command chips (G00, G01, G02, G03, M03, M05, T1–T3) and the X/Y/Z/R steppers, then **+ Add block**. G02 is clockwise, G03 anticlockwise, R is the arc radius. Click a block to delete it.
- **Load preset** fills in the order's solution; **Clear** empties the program. **Step** runs one block; **Run** / **Pause** runs the program.
- Editing the program restarts from fresh stock.

**Both**
- Top bar: **Blueprint**, **Mesh** (ghost target), **Sound**, **Next Order**.
- Footer: **Reset Stock** (clears the workpiece and its crashes), **Submit Part**.
- Camera: drag to orbit, scroll to zoom.

## Orders: `data/levels.json`

`levels` is an array of orders. Common fields:
- `id`: unique string; paid orders are remembered by it.
- `name`, `machine` (`"lathe"` or `"mill"`), `tolerance` (mm, > 0), `payout` (> 0).

**Lathe** adds `profile`: segments `{ "z0", "z1", "r0", "r1" }` that run from z = 0 to z = 8 with no gaps or overlaps. Radius is in mm, 0.25–1.5, linear from r0 to r1. `"curve": "round"` gives a quarter-circle shoulder. Optional `mustFail` lists z ranges that must fail if left uncut.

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

## Self-test: `?test`

Open http://localhost:8000/?test. `js/selftest.js` checks arc direction and rejects an impossible arc. For every order it checks that untouched and deliberately unfinished parts fail, turns each lathe order with the groove tool, and replays each mill preset in step and run modes (it must pass, with no crashes, and pay nothing). Results go to the console and the page title (`SELF-TEST PASS` / `SELF-TEST FAIL`). Test mode starts with empty progress and does not save it.

## File layout

- `index.html`: markup and Three.js import map. `css/style.css`: styles.
- `data/levels.json`: the orders.
- `js/main.js`: UI wiring, orders, submit, frame loop. `js/scene.js`: Three.js scene and camera.
- `js/levels.js`: loads and validates levels, builds presets and targets. `js/config.js`: machine constants and tools.
- `js/lathe.js`: lathe simulation. `js/mill.js`: mill simulation and G-code runner. `js/paths.js`: arcs and heightmap cutting.
- `js/scoring.js`: pass, accuracy, payout, heat colours. `js/storage.js`: saved progress.
- `js/blueprint.js`: blueprint drawing. `js/audio.js`: sound. `js/selftest.js`: `?test` checks.
