# Guide for AI agents

This is a browser game (Precision Shop 3D): vanilla ES modules and Three.js, no build step. Open `index.html` through any static server (for example `python -m http.server`) and load the page.

## Changing a setting

Most changes are edits to JSON in `data/`, not to code.

1. Find the field in [`data/README.md`](data/README.md). It gives the file, the unit, the allowed range and an example. Use the same unit as the file (lengths are cm, angles degrees unless the field says radians, speeds rpm).
2. Edit the value in the JSON file. Keep the file valid JSON. Keep ids and keys as they are (see "Do not change" below).
3. Check it:
   - `node scripts/check-data-docs.mjs` must print `OK`.
   - Open `index.html?test`. The page title must be `SELF-TEST PASS`. It is `SELF-TEST FAIL` if the game's own checks break.
   - Open `index.html` without `?test`. The game must start with no red error box. A bad value stops the game with a message such as `data/levels.json: levels[0].tolerance must be above 0, got -0.08`, which names the file, the field and the value. Fix the named field.
4. Tell the user which file and field you changed, the old and new values, and what you checked.

`?test` always starts with an order on Low graphics and empty progress. It does not save progress.

## Adding a field

1. Add it to the schema in `js/schema.js` (`SPECS`) with its type and range. Add a cross-file rule to `RULES` if it must agree with another file.
2. Add it to the data file with a value. Use a `"$name"` key for a comment if it helps the next reader.
3. Document it in `data/README.md` in that file's section, as a code span such as `` `levels[].payout` ``. The check fails until it is there.
4. In code, read it through `DATA` from `js/data.js`, for example `DATA.game.penalties.crash`. Do not `fetch` the file again. Copy an object before changing it: use `plain(DATA.x)` (it removes the `$` comment keys) or `structuredClone`.
5. Run the checks in "Changing a setting".

Adding a new lathe tool, hand tool, mill cutter, order or graphics level only needs a new entry in the JSON, as long as it follows the fields already in the file. A new graphics level needs a matching preset with every field. Never rename an existing key or id.

## Do not change

- **Saved ids.** Players' browsers store the paid order ids (`levels.json` `id`), the graphics level and effect ids (`graphics.json`), and the hand tool and free-mode values (`ui.json` `freeMode`, `tools.json` `hand.<tool>.key`). Renaming one breaks saved progress. Change labels, not ids.
- **Storage keys:** `workshop-sim:v1`, `precision-shop:graphics:v1` and `precision-shop:realism:v1`, in code.
- **Values that stay in code, on purpose:** `DZ` (slice size), `RES` (mill height map), `THREAD_DEPTH`, `WALL_MIN`, the chuck jaw and body geometry, and the collision and shader code. Changing one of these alone breaks the game. These are listed in `data/README.md`.
- **Do not commit** `.claude/` or `exports/`.

## Where the code is

- `js/data.js`: loads and checks every file in `data/`. `js/schema.js`: the schema and the cross-file rules. An error is shown on screen and the game stops.
- `js/main.js`: wiring only. `js/app/`: the features, one module each. `js/app/app.js` holds the shared state (`app.s`). A module reads and writes shared values through `app` (for example `app.s.free` or `app.loadOrder()`), never through a copied variable, because a copy goes stale.
- `js/lathe.js`, `js/mill.js`, `js/machine.js`, `js/chucking.js`, `js/finish.js`, `js/wood.js`: the simulations and the 3D parts. Geometry, collision and maths stay in code.
- `js/render/`: the graphics pipeline. `js/render/settings.js` reads the quality presets from `data/graphics.json`.
- `js/selftest.js`: the `?test` checks. Add a check here when you change a rule (for example, that a bad value is rejected and names its file and field).

## Checks before you report a change

- The data documentation check passes: `node scripts/check-data-docs.mjs`.
- `?test` shows `SELF-TEST PASS` and the page starts without the error box.
- If you changed a value's effect (not only its text), say which screen you looked at and what you saw. If you did not look, say so.
