# data/ — the game's settings, written down

Every value the game can be tuned with lives in one of these JSON files. Change a number here and the game uses it the next time the page loads. You do not need to edit any `.js` file for these changes.

Read this file first. It describes every field: what it means, its unit, the allowed range, and an example. [AGENTS.md](../AGENTS.md) explains how to make a change safely and how to check it.

## How the data is loaded and checked

1. `js/data.js` fetches all nine files at start-up and parses them. A file that is not valid JSON is refused.
2. `js/schema.js` checks each file against a schema: the type, the range, the allowed words (`enum`), and the shape of every list and object. Unknown fields are refused, so a typo is caught rather than ignored. Keys that start with `$` are comments and are skipped.
3. Cross-file rules run after that. For example, the default jog step must be one of the jog steps, and each graphics preset must cover every level.
4. If anything is wrong, the game does not start. The screen shows `Could not load the game data.` followed by the file, the field and the value, for example `data/levels.json: levels[0].tolerance must be above 0, got -0.08`. The page title changes to `SELF-TEST FAIL`.

Comments: any key that starts with `$` is a comment (for example `"$about"`). The loader ignores it. Use it to explain a block to the next reader.

Units: lengths are in **cm** (1 cm = 10 mm). Angles are in degrees unless marked radians. Speeds are in rpm. Colours are `#rrggbb` strings. Shares are numbers from 0 to 1.

Dynamic keys: some objects are keyed by a name (a tool, a cutter, a graphics level). Those are written once here with a placeholder, such as `<tool>`. The checker treats every key the same way.

Do-not-rename ids: the saved progress in the player's browser refers to some ids. Renaming them breaks saved progress. The ids are: the order `id` values in `levels.json` (saved as "paid"), the graphics level and effect ids (`low`, `medium`, `high`, `ssao`, `reflection`, `volumetrics`, `bloom`), and the `key` values of the hand tools and the free-mode choice values. You may change their labels freely.

Values that stay in code, on purpose: changing one of these alone would break the game, so they are not in JSON. They are `DZ` (the slice size, `js/config.js`), `RES` (the mill height map resolution), `THREAD_DEPTH` (the tooth depth of a thread), `WALL_MIN` (the thinnest wall the hand tools allow), the chuck jaw and body geometry that the chuck draws, and the geometry, collision and shader code. The same is true of the storage keys (`workshop-sim:v1`, `precision-shop:graphics:v1` and `precision-shop:realism:v1`).

---

## `game.json`

Start state, control defaults, and the rules for pay and penalties.

| Field | Unit / type | Allowed | Meaning |
|---|---|---|---|
| `start.empty` | boolean | true or false | `true`: the page opens on the bare chuck with no stock. `false`: it opens on the first order. The `?test` page ignores this and always starts with an order. |
| `start.mesh` | boolean | true or false | Whether the wireframe of the target shape is shown when the page opens. |
| `defaults.jogStep` | cm | 0 or more; must be in `controls.jogSteps` | The jog step selected when the page opens. `0` means Hold. |
| `defaults.feed` | mm per revolution | more than 0; must be in `machines.json` `lathe.feeds.list` | The power-feed rate selected when the page opens. |
| `defaults.pitch` | mm | more than 0; must be in `machines.json` `lathe.pitches.list` | The thread pitch selected when the page opens. |
| `controls.jogSteps` | list of cm, at least one | each 0 or more | The jog step choices, in the order the chips show them. `0` = Hold (move while the button is held). The chips show each step in mm. |
| `penalties.crash` | share, 0 to 1 | 0 to 1 | The share of the payout taken away for each crash on the lathe. |
| `penalties.maxCrash` | share, 0 to 1 | 0 to 1 | The most that crash penalties can take in total. |
| `scoring.millScale` | cm | more than 0 | Mill accuracy is 100% at zero average error and 0% at this average error. The lathe uses 1 cm, so the mill's `0.8` is harsher. Lower it to make the mill harsher still. |
| `freeTolerance` | cm | more than 0 | The tolerance of free-mode stock, which is not an order. `0.05` = 0.5 mm. |
| `heatBand` | cm | more than 0 | Per-point error that the heat map still shows as "in tolerance". `0.05` = 0.5 mm. |

Example:

```json
{
  "start": { "empty": true, "mesh": false },
  "defaults": { "jogStep": 0.1, "feed": 0.1, "pitch": 2 },
  "controls": { "jogSteps": [0, 0.001, 0.01, 0.1, 1, 10] },
  "penalties": { "crash": 0.15, "maxCrash": 0.6 },
  "scoring": { "millScale": 0.8 },
  "freeTolerance": 0.05,
  "heatBand": 0.05
}
```

---

## `levels.json`

The orders the player can pick, and which machines are switched on.

| Field | Unit / type | Allowed | Meaning |
|---|---|---|---|
| `machines.lathe` | boolean | true or false | `false` hides every lathe order. |
| `machines.mill` | boolean | true or false | `false` hides every mill order. |
| `levels` | list of orders, at least one | each order is an object | The orders, in the order the Next button shows them. |
| `levels[].id` | text, unique | letters, digits and dashes | The order's id. The paid list is saved under it, so **do not rename** an id that players may have paid for. |
| `levels[].name` | text | any | The name shown on the order. |
| `levels[].machine` | word | `lathe` or `mill` | Which machine the order is cut on. |
| `levels[].tolerance` | cm | more than 0 | How far the part may be off, on average, to pass. `0.08` = 0.8 mm. |
| `levels[].payout` | dollars | more than 0 | The pay for a passed order. |
| `levels[].profile` | list of segments (lathe only) | at least one; they must run end to end | The target shape, from one end of the bar to the other. Segments must not gap or overlap, and the last must end at the bar length. |
| `levels[].profile[].z0` | cm | any number | Where the segment starts, measured from the chuck end of the bar. |
| `levels[].profile[].z1` | cm | more than `z0` (checked by the loader) | Where the segment ends. |
| `levels[].profile[].r0` | cm | more than 0 | Radius at `z0`. |
| `levels[].profile[].r1` | cm | more than 0 | Radius at `z1`. Equal to `r0` for a straight cylinder; different for a taper. |
| `levels[].profile[].curve` | word, optional | `round` only | `round`: the segment is a curve from `r0` to `r1` (a rounded shoulder) instead of a straight taper. Leave it out for a straight line. |
| `levels[].ops` | list of mill operations (mill only) | at least one | The cuts that make the mill target. Each operation is one tool path. |
| `levels[].ops[].tool` | word | a cutter name, such as `T1`, `T2`, `T3` (see `tools.json` `mill`) | The cutter used for this operation. |
| `levels[].ops[].z` | cm | any number | The cutting height of this pass. |
| `levels[].ops[].path` | list of points | at least 2 | The path the cutter follows, at height `z`. |
| `levels[].ops[].path[].x` | cm | any number | Point position across the stock. |
| `levels[].ops[].path[].y` | cm | any number | Point position across the stock. |
| `levels[].ops[].path[].r` | cm, optional | more than 0 | Makes the move to this point an arc of this radius. Leave it out for a straight move. |
| `levels[].ops[].path[].cw` | boolean, optional | true or false | Direction of the arc: `true` = clockwise (G02), `false` or left out = counter-clockwise (G03). Only used with `r`. |
| `levels[].features` | list (lathe only), optional | each feature is an object | Features the part must have, such as knurling or a thread. A part without them fails. |
| `levels[].features[].type` | word | `knurl` or `thread` | The kind of feature. |
| `levels[].features[].z0` | cm | 0 or more | Where the feature starts along the bar. |
| `levels[].features[].z1` | cm | any number | Where the feature ends. |
| `levels[].features[].pitch` | mm, optional | more than 0 | The thread pitch the feature needs. Leave it out for a knurl. |
| `levels[].mustFail` | list of `[z0, z1]` pairs, optional (lathe) | each pair has two numbers (cm) | Each pair is a stretch of the bar that the self-test expects to be cut. A bar left uncut in that stretch must fail the order. It stops an order from passing with an uncut bar. |
| `levels[].bore` | object, optional (lathe) | `z0` and `r` as below | A hole the part must have: the inside of the bar, from `bore.z0` to the free end, at radius `bore.r`. The mean error over the hole must be within `tolerance` too, so a part without the hole fails. The wall left, `profile` radius minus `bore.r`, must be at least 0.1 cm (checked by the loader). Drilled and bored with the drill and the boring bar. |
| `levels[].bore.z0` | cm | 0 or more, less than the bar length | Where the hole starts, measured from the chuck end. |
| `levels[].bore.r` | cm | more than 0 | Radius of the finished hole. `0.65` = 13 mm across. |

Example (a lathe order and a mill order):

```json
{
  "machines": { "lathe": true, "mill": true },
  "levels": [
    {
      "id": "lathe-shaft", "name": "Stepped Drive Shaft", "machine": "lathe",
      "tolerance": 0.08, "payout": 250,
      "profile": [
        { "z0": 0, "z1": 2.5, "r0": 1.5, "r1": 1.5 },
        { "z0": 2.5, "z1": 5.5, "r0": 1.1, "r1": 1.1 },
        { "z0": 5.5, "z1": 8, "r0": 0.8, "r1": 0.8 }
      ],
      "mustFail": [[5.5, 8]]
    },
    {
      "id": "mill-pocket", "name": "Square Pocket", "machine": "mill",
      "tolerance": 0.02, "payout": 300,
      "ops": [
        { "tool": "T3", "z": 0.9, "path": [{ "x": -1, "y": -1 }, { "x": 1, "y": -1 }] }
      ]
    }
  ]
}
```

---

## `machines.json`

Machine geometry and rules for the bench lathe, the mill and the chucking.

| Field | Unit / type | Allowed | Meaning |
|---|---|---|---|
| `lathe.post` | cm | more than 0 | Distance from the tool tip to the holder's swivel axis. |
| `lathe.angleMax` | degrees | more than 0, up to 90 | The holder angle limit, either way from square. |
| `lathe.centreR` | cm | more than 0 | Radius of the tailstock centre (the quill). |
| `lathe.chuck.z` | cm | any number | Position of the jaw tips along the bar axis. |
| `lathe.chuck.r` | cm | more than 0 | Collision envelope of the chuck: the jaws at full reach. |
| `lathe.chuck.offR` | cm | more than 0 | The offset and contact limit of the chuck. |
| `lathe.chuck.bodyR` | cm | more than 0 | Radius of the chuck body. |
| `lathe.chuck.jawR` | cm | more than 0 | Radial length of each jaw (the chuck draws them with this). |
| `lathe.knurl.press` | cm | more than 0 | How far the knurling wheel bites in per pass. |
| `lathe.knurl.rpm` | rpm | more than 0 | Spindle speed while knurling. |
| `lathe.knurl.designs` | list of objects | 1 to 4 entries | The knurl looks the wheel can cut, in the order the Knurl chips show them. Must include `diamond` (the look the game started with). |
| `lathe.knurl.designs[].id` | word | `diamond`, `straight`, `left` or `right` | The look. `straight` runs the teeth along the bar; `left` and `right` are the two diagonals. Keep the ids: saved knurls store them in code. |
| `lathe.knurl.designs[].label` | text | any | The name shown on the Knurl chip. |
| `lathe.knurl.pitches` | list of mm | 1 to 16 entries, each more than 0 | The tooth pitches the wheel can cut. Must include `2` (the default pitch, the look and export size the game started with). |
| `lathe.thread.rpm` | rpm | more than 0 | Spindle speed while threading. The tooth depth is fixed in code. |
| `lathe.feeds.list` | list of mm per revolution | at least one, each more than 0 | The power-feed rates, in the order the Feed chips show them. `game.json` `defaults.feed` must be one of these. |
| `lathe.pitches.list` | list of mm | at least one, each more than 0 | The thread pitches for the Thread pitch chips. `game.json` `defaults.pitch` must be one of these. |
| `lathe.steady.width` | cm (native) | more than 0 | The steady rest's band along the bar. Drawn and checked with K, like the other machine lengths. |
| `lathe.steady.reach` | cm (native) | more than 0 | How far the steady's fingers come in from the bar surface. The fingers stop the tool: a tool cannot pass through them. |
| `lathe.steady.minLen` | cm (stock) | more than 0 | The shortest stock a steady rest fits. Free stock only; orders are never steadied. |
| `lathe.steady.fromChuck` | cm (native) | 0 or more | The steady's centre stays at least this far from the chuck face, so it never sits in the jaws. |
| `lathe.steady.fromEnd` | cm (native) | 0 or more | The steady's centre stays at least this far from the free end, clear of the tailstock centre. |
| `mill.size` | cm | more than 0 | Side length of the square mill stock. |
| `mill.top` | cm | more than 0 | Height of the stock top. |
| `mill.safe` | cm | more than 0 | Clearance height for fast moves. The G-code builder's Z starts here. |
| `mill.floor` | cm | 0 or more | The lowest point a cut may reach. |
| `chucking.G` | cm | more than 0 | Stock travel per full turn of a jaw screw. |
| `chucking.tap` | turns | more than 0, up to 1 | One tap of the chuck key, in turns of the screw. `0.020833…` is 7.5 degrees. |
| `chucking.tight` | screw position, 0 to 1 | more than 0 | A jaw at or past this screw position holds the stock. |
| `chucking.resid3` | share, 0 to 1 | 0 to 1 | Runout left by a tight 3-jaw chuck, as a share of the offset. |
| `chucking.snap` | cm | 0 or more | An offset below this is centred when you press Done. |

Example:

```json
{
  "lathe": {
    "post": 2.45, "angleMax": 45, "centreR": 0.45,
    "chuck": { "z": -0.2, "r": 2.5, "offR": 1.95, "bodyR": 2.2, "jawR": 0.6 },
    "knurl": { "press": 0.03, "rpm": 400 },
    "thread": { "rpm": 500 },
    "feeds": { "list": [0.05, 0.1, 0.2] },
    "pitches": { "list": [1, 1.5, 2] }
  },
  "mill": { "size": 6, "top": 1.5, "safe": 2.5, "floor": 0.15 },
  "chucking": { "G": 0.1, "tap": 0.020833333333333332, "tight": 0.5, "resid3": 0.04, "snap": 0.005 }
}
```

---

## `materials.json`

How the stock behaves: the turning materials (steel, wood, aluminium, brass), wood turning and the hand-sanding process.

| Field | Unit / type | Allowed | Meaning |
|---|---|---|---|
| `wood.rpm` | rpm | more than 0 | Top spindle speed for wood. |
| `wood.load` | multiplier | more than 0 | How hard the tool is loaded when cutting wood. `1` = steel. |
| `wood.heat` | multiplier | more than 0 | How much the cut heats the tool when cutting wood. `1` = steel. |
| `wood.tone` | word | `ash`, `oak` or `walnut` | The grain look (picked in `js/wood.js`). |
| `wood.seed` | whole number | any | Seed for the grain pattern. Change it to get a different grain. |
| `stock.<material>.label` | text | any | The name of the material in the Free stock dialog and the export toast. Ids: `steel`, `wood`, `aluminium`, `brass`; they are saved in progress, so do not rename them. |
| `stock.<material>.color` | colour | `#rrggbb` | The colour of the stock in the 3D view, in the GLB export (STL, OBJ and 3MF keep their default grey), and the stripe on its chip. Wood is drawn with its grain. |
| `stock.<material>.hand` | word | `steel` or `wood` | The rate and limit row of `tools.json` the hand tools use on this material. Aluminium and brass use the steel row. |
| `stock.<material>.sparks` | true or false | true or false | Whether cutting throws sparks. |
| `stock.<material>.load` | multiplier | more than 0 | How hard the tool is loaded cutting this material. Steel is 1 and is left out. Not for `wood`: wood uses `wood.load`. |
| `stock.<material>.heat` | multiplier | more than 0 | How much the cut heats the tool. Steel is 1 and is left out. Not for `wood`: wood uses `wood.heat`. |
| `stock.<material>.rpm` | rpm | more than 0, optional | The top spindle speed for this material. Left out = no limit. Not for `wood`: wood uses `wood.rpm`. |
| `stock.<material>.vMax` | m/min | more than 0, optional | The top surface speed (spindle speed scaled to the bar). Left out = no limit. |
| `stock.<material>.vPref` | m/min | more than 0 | Realism: the surface speed at which the tool wears at its normal rate. Faster cutting wears it faster. |
| `stock.<material>.bueBelow` | m/min | 0 or more | Realism: below this surface speed a built-up edge drags on the finish, on aluminium and steel. `0` = never. |
| `stock.<material>.abrasion` | share (steel = 1) | more than 0 | Realism: tool wear per cubic centimetre removed. |
| `stock.<material>.damp` | share (steel = 1) | more than 0 | Realism: resistance to chatter. A bigger number needs a longer, thinner bar to ring. |
| `sanding.grits` | list of whole numbers | at least one, each more than 0 | The sanding papers in order, coarsest first and finest last. |
| `sanding.floor` | list of shares, 0 to 1 | at least one; one entry per grit | `floor[i]` is the roughest surface `grits[i]` leaves (0 = polished, 1 = raw). It must fall as the grit gets finer. |
| `sanding.stock` | share, 0 to 1 | 0 to 1 | Roughness of new bar. |
| `sanding.cut` | cm per second | more than 0 | Material removed per second at 80 grit. Finer grits cut less. |
| `sanding.rate` | share per second | more than 0 | Share of the roughness gap closed per second. |
| `finish.oil.label` | text | any | The name of oil on the hand tool's Finish row. |
| `finish.oil.darken` | share (1 = no change) | more than 0, up to 1 | How much oil darkens bare wood. Only on free wood stock. |
| `finish.oil.roughness` | share, 0 to 1 | 0 to 1 | The surface roughness oil leaves: 0 = glossy, 1 = raw. |
| `finish.wax.label` | text | any | The name of wax on the hand tool's Finish row. |
| `finish.wax.darken` | share (1 = no change) | more than 0, up to 1 | How much wax darkens bare wood. |
| `finish.wax.roughness` | share, 0 to 1 | 0 to 1 | The surface roughness wax leaves. |

Example:

```json
{
  "wood": { "rpm": 1000, "load": 0.35, "heat": 0.15, "tone": "oak", "seed": 7 },
  "sanding": { "grits": [80, 120, 180, 240, 400, 1200], "floor": [0.8, 0.62, 0.42, 0.28, 0.16, 0.08], "stock": 0.9, "cut": 0.0002, "rate": 0.2 }
}
```

---

## `stock.json`

The bar in the chuck, and the limits on free stock.

| Field | Unit / type | Allowed | Meaning |
|---|---|---|---|
| `default.len` | cm | more than 0 | Length of the bar at start, after leaving free mode, and for every order. |
| `default.radius` | cm | more than 0 | Radius of the bar at start, after leaving free mode, and for every order. |
| `minRadius` | cm | more than 0 | The smallest radius a stock or part may have. |
| `limits.maxLen` | cm | more than 0 | Longest free stock the Free stock dialog and imports accept. |
| `limits.maxDia` | cm | more than 0 | Largest diameter free stock and imports accept. |
| `limits.maxFileBytes` | bytes, whole number | more than 0 | Largest 3D model file that will be imported. |
| `desk.maxLen` | cm | more than 0 | Longest free stock that fits the small desk lathe. |
| `desk.maxRadius` | cm | more than 0 | Largest radius that fits the desk lathe. |
| `tailSupport.bench` | cm | 0 or more | Stock longer than this gets a tailstock centre on the bench lathe. |
| `tailSupport.desk` | cm | 0 or more | Stock longer than this gets a tailstock centre on the desk lathe. |
| `bowl.len` | cm | more than 0, up to `bowl.maxLen` | Length of the faceplate bowl blank (the Bowl blank shape in Free stock). |
| `bowl.radius` | cm | more than 0; twice it must be within `limits.maxDia` | Radius of the bowl blank. `12` = a 24 cm bowl. |
| `bowl.maxLen` | cm | more than 0, 10 or less | The longest bowl blank. It stays a short bar, so the hand tools and drill work on it. |
| `bowl.floor` | cm | more than 0, less than `bowl.len` | Solid bottom left at the faceplate end. The bore may not go into it, from any tool. |

Both `desk` limits must hold for the desk lathe to be used. Otherwise the bench lathe is used.

Example:

```json
{
  "default": { "len": 8, "radius": 1.5 },
  "minRadius": 0.25,
  "limits": { "maxLen": 100, "maxDia": 25, "maxFileBytes": 40000000 },
  "desk": { "maxLen": 10, "maxRadius": 5 },
  "tailSupport": { "bench": 50, "desk": 5 }
}
```

---

## `tools.json`

Every cutting tool: the lathe tools in the Tool sheet, the mill cutters, and the hand tools. Each tool's key is its id and must stay the same.

### Lathe tools: `lathe.<tool>`

The keys are `rough`, `finish`, `groove`, `flat`, `angled`, `round`, `thread`, `knurl`, `drill`, `boring` and `vee`. The Tool sheet lists them in file order.

| Field | Unit / type | Allowed | Meaning |
|---|---|---|---|
| `lathe.<tool>.name` | text | any | The name on the chip and the control screen. |
| `lathe.<tool>.desc` | text | any | The description shown as the tool's tooltip. |
| `lathe.<tool>.color` | colour | `#rrggbb` | The tool's colour in the 3D view. |
| `lathe.<tool>.width` | cm | more than 0 | Width of the cutting edge across the bar. |
| `lathe.<tool>.maxDoc` | cm | more than 0 | Deepest cut per pass (maximum depth of cut). |
| `lathe.<tool>.reach` | cm | more than 0 | Distance from the tip to the holder. |
| `lathe.<tool>.block` | cm | more than 0 | Width of the holder block. |
| `lathe.<tool>.rpm` | rpm | more than 0 | Speed the tool picks when selected. |
| `lathe.<tool>.maxRpm` | rpm | more than 0 | The fastest speed the tool is allowed. |
| `lathe.<tool>.edge` | list of `[across, along]` points, optional | at least 3 points, each 2 numbers (cm) | An outline of the cutting edge, a convex polygon measured from the tip. Use it in place of the plain rectangle of `width` and `reach`. Used by `angled` and `vee`. |
| `lathe.<tool>.noseRadius` | cm, optional | more than 0 | Builds a round-nose outline of this radius from the tip; `reach` sets its height. Replaces `edge`. Used by `round`. |
| `lathe.<tool>.size` | id of the size the tool starts with | one of `sizes[].id` | `"6.8"` |
| `lathe.<tool>.sizes[].id` | the size's name, its cutting width in mm (`R3` = nose radius) | string | `"9"` |
| `lathe.<tool>.sizes[].width` | cutting width at this size, cm (left out: the tool's own) | > 0 | `0.9` |
| `lathe.<tool>.sizes[].maxDoc` | deepest cut at this size, cm | > 0 | `0.55` |
| `lathe.<tool>.sizes[].noseRadius` | nose radius at this size, cm | > 0 | `0.5` |
| `lathe.<tool>.sizes[].reach` | tip to holder at this size, cm | > 0 | `0.6` |
| `lathe.<tool>.kind` | word, optional | `thread`, `knurl`, `drill` or `boring` | Marks the special tools. `thread` and `knurl` run a cycle. `drill`: a twist drill on the axis, fed from the free end; `width` is its diameter, `reach` the flute length (the deepest it can go). `boring`: a boring bar in the tool post, reached in through the free end; `block` is the bar diameter (the hole must be at least half of it), and `width` and `reach` are the square insert. The drill and boring bar need a round, centred part and back the tailstock centre off. |

### Mill cutters: `mill.<cutter>`

The keys are `T1`, `T2` and `T3`, the names the G-code uses.

| Field | Unit / type | Allowed | Meaning |
|---|---|---|---|
| `mill.<cutter>.r` | cm | more than 0 | Cutter radius. |
| `mill.<cutter>.maxDoc` | cm | more than 0 | Deepest cut per pass. |
| `mill.<cutter>.color` | colour | `#rrggbb` | The cutter's colour in the 3D view. |

### Hand tools: `hand.<tool>`

The hand tools in the Hand tools pad. The keys are `gouge`, `skew`, `parting`, `scraper`, `drill`, `hollow`, `inscrape` and `marker`. `marker` is the blue marker: it draws on the bar and never cuts. On an order (not free stock) it is the only hand tool the pad allows.

| Field | Unit / type | Allowed | Meaning |
|---|---|---|---|
| `hand.<tool>.key` | word | must match the object's key | The tool's id. Keep it the same as the key. |
| `hand.<tool>.label` | text | any | The name on the pad. |
| `hand.<tool>.hint` | text | any | The one-line help under the tool. |
| `hand.<tool>.side` | word | `out`, `in`, `drill` or `mark` | `out` cuts the outside, `in` cuts the bore, `drill` goes on the axis from the free end, `mark` draws on the outside with the marker (no cut, no load, no heat, no score). |
| `hand.<tool>.color` | colour | `#rrggbb` | Only for `mark`: the ink's colour, on the bar and on the marker's 3D pen. Required for `mark`. |
| `hand.<tool>.tip.w` | cm | more than 0 | Half the tip width along the bar (for `drill`: the radius). For the marker, half the pen's tip width (1, 3 and 5 mm are `0.05`, `0.15` and `0.25`). |
| `hand.<tool>.tip.shape` | word | `round`, `bevel` or `flat` | The shape of the tip. |
| `hand.<tool>.shank` | cm, optional | more than 0 | Reach of the bore, only for tools that go inside (`in`). |
| `hand.<tool>.rate.wood` | cm per second | more than 0 | Radial cut speed in wood, while spinning. Required for every cutting tool; not used by `mark`. |
| `hand.<tool>.rate.steel` | cm per second | more than 0 | Radial cut speed in steel, while spinning. Required for every cutting tool; not used by `mark`. |
| `hand.<tool>.limit.wood` | cm | more than 0 | Deepest pass in wood before a catch. Required for every cutting tool; not used by `mark`. |
| `hand.<tool>.size` | id of the size the tool starts with | one of `sizes[].id` | `"5"` |
| `hand.<tool>.sizes[].id` | the size's name, its width or drill diameter in mm | string | `"10"` |
| `hand.<tool>.sizes[].w` | half width of the tip at this size (drill: radius), cm | > 0 | `0.5` |
| `hand.<tool>.sizes[].limit.wood` | deepest pass in wood at this size, cm | > 0 | `0.09` |
| `hand.<tool>.sizes[].limit.steel` | deepest pass in steel at this size, cm | > 0 | `0.022` |
| `hand.<tool>.limit.steel` | cm | more than 0 | Deepest pass in steel before a catch. Required for every cutting tool; not used by `mark`. |

### Hand tool models: `handModel`

The 3D look of the hand tools (`js/handmodels.js`). Colours are the materials; the lengths are the handle and the shank of the outside tools and the drill, in cm. The model draws them at the bar's scale, so a tool keeps its size against the bar.

| Field | Unit / type | Allowed | Meaning |
|---|---|---|---|
| `handModel.wood` | colour | `#rrggbb` | The handle's colour. |
| `handModel.brass` | colour | `#rrggbb` | The ferrule's colour (the brass collar at the handle). |
| `handModel.steel` | colour | `#rrggbb` | The blade's and the shank's colour. |
| `handModel.rest` | colour | `#rrggbb` | The tool rest's colour. |
| `handModel.paper` | colour | `#rrggbb` | The sandpaper's colour. |
| `handModel.handleLength` | cm | more than 0 | Length of the handle (and of the drill's handle). |
| `handModel.shankLength` | cm | more than 0 | Length of the steel shank from the blade to the ferrule. |

Example (one lathe tool, one cutter, one hand tool):

```json
{
  "lathe": {
    "round": {
      "name": "ROUND", "desc": "R3 button insert", "color": "#fde047",
      "width": 0.6, "maxDoc": 0.25, "reach": 0.4, "block": 0.5, "rpm": 1000, "maxRpm": 1500,
      "noseRadius": 0.3
    }
  },
  "mill": { "T1": { "r": 0.225, "maxDoc": 0.5, "color": "#38bdf8" } },
  "hand": {
    "gouge": {
      "key": "gouge", "label": "Gouge", "side": "out", "tip": { "w": 0.25, "shape": "round" },
      "rate": { "wood": 0.5, "steel": 0.08 }, "limit": { "wood": 0.12, "steel": 0.03 },
      "hint": "Roughing: rounds the bar down."
    }
  }
}
```

---

## `graphics.json`

Graphics quality presets. The player picks a level in the menu; the level's preset sets the settings below.

| Field | Unit / type | Allowed | Meaning |
|---|---|---|---|
| `levels` | list of ids | at least one; the same ids as `presets` | The quality levels, lowest first. **Do not rename** them: saved choices refer to them. |
| `effects` | list of ids | at least one | The switchable effects: `ssao`, `reflection`, `volumetrics`, `bloom`. **Do not rename** them: saved choices refer to them. |
| `presets.<level>.dpr` | ratio | more than 0, up to 4 | The highest drawing resolution, in device pixels per CSS pixel. |
| `presets.<level>.shadow` | pixels, whole number | more than 0 | Shadow map size for the key light. |
| `presets.<level>.scenery` | level, whole number | 0 to 2 | How much background scenery is shown. `0` hides it. |
| `presets.<level>.hdr` | boolean | true or false | Use the HDR rendering path. |
| `presets.<level>.ssao` | boolean | true or false | Ambient occlusion (soft contact shadows). |
| `presets.<level>.reflection` | boolean | true or false | The mirror in the bench top. |
| `presets.<level>.volumetrics` | boolean | true or false | Light shafts. The work lamp no longer uses them, so this stays off in code. |
| `presets.<level>.bloom` | boolean | true or false | Glow around bright lights. |
| `presets.<level>.tonemap` | boolean | true or false | Tone mapping for the HDR image. |
| `presets.<level>.rim` | boolean | true or false | The cool rim light. |

Every level in `levels` needs a preset with the same name, and every preset must have all the fields above. Effect values must be booleans.

Example:

```json
{
  "levels": ["low", "medium", "high"],
  "effects": ["ssao", "reflection", "volumetrics", "bloom"],
  "presets": {
    "low": { "dpr": 1, "shadow": 1024, "scenery": 0, "hdr": false, "ssao": false, "reflection": false, "volumetrics": false, "bloom": false, "tonemap": false, "rim": false },
    "medium": { "dpr": 1.5, "shadow": 1024, "scenery": 1, "hdr": true, "ssao": true, "reflection": false, "volumetrics": false, "bloom": true, "tonemap": true, "rim": true }
  }
}
```

(The `high` preset is in the file.)

---

## `scene.json`

The 3D set: background, camera limits, lights, the bench the lathe stands on, the bench mirror and the swarf. Positions are in scene units (cm). Meshes and shapes stay in code.

| Field | Unit / type | Allowed | Meaning |
|---|---|---|---|
| `background` | colour | `#rrggbb` | Background colour of the 3D view. |
| `camera.fov` | degrees | more than 0, up to 179 | Vertical field of view. |
| `camera.near` | cm | more than 0 | Near clip plane. |
| `camera.far` | cm | more than 0 | Far clip plane. |
| `camera.damping` | share, 0 to 1 | 0 to 1 | Orbit smoothing. Smaller is slower. |
| `camera.minDistance` | cm | more than 0 | Closest the camera can orbit. |
| `camera.maxDistance` | cm | more than 0 | Farthest the camera can orbit. |
| `camera.minPolar` | radians | any number | Lowest orbit angle from straight up. |
| `camera.maxPolar` | radians | any number | Highest orbit angle from straight up. |
| `camera.minAzimuth` | radians | any number | Smallest side-to-side orbit angle. |
| `camera.maxAzimuth` | radians | any number | Largest side-to-side orbit angle. |
| `ambient.colour` | colour | `#rrggbb` | Colour of the ambient light. |
| `ambient.intensity` | number | 0 or more | Strength of the ambient light. |
| `key.colour` | colour | `#rrggbb` | Colour of the main light. |
| `key.intensity` | number | 0 or more | Strength of the main light. |
| `key.position` | `[x, y, z]` in cm | three numbers | Where the main light sits. |
| `rim.colour` | colour | `#rrggbb` | Colour of the rim light. |
| `rim.intensity` | number | 0 or more | Strength of the rim light. |
| `rim.position` | `[x, y, z]` in cm | three numbers | Where the rim light sits. |
| `environmentIntensity` | number | 0 or more | Strength of the environment reflections. |
| `lamp.colour` | colour | `#rrggbb` | Colour of the work lamp. |
| `lamp.position` | `[x, y, z]` in cm | three numbers | Starting position of the work lamp. When a machine is built, the code moves the lamp over the bed. |
| `lamp.intensity.bench` | number | more than 0 | Lamp strength with the bench lathe. |
| `lamp.intensity.desk` | number | more than 0 | Lamp strength with the desk lathe (it hangs lower, so it is dimmer). |
| `lamp.distance` | cm | more than 0 | How far the lamp reaches. |
| `lamp.decay` | number | 0 or more | How fast the light falls off with distance. |
| `lamp.angle` | radians | more than 0, up to 1.57 | Half-angle of the lamp's cone. |
| `lamp.penumbra` | share, 0 to 1 | 0 to 1 | Softness of the cone's edge. |
| `bench.x0` | cm | any number | Left edge of the bench top. |
| `bench.x1` | cm | any number | Right edge of the bench top. |
| `bench.z0` | cm | any number | Back edge of the bench top. |
| `bench.z1` | cm | any number | Front edge of the bench top. |
| `bench.top` | cm (height) | any number | Height of the bench top. |
| `bench.floor` | cm (height) | any number | Height of the floor. |
| `bench.tray.z0` | cm | any number | Start of the chip tray's z range. |
| `bench.tray.z1` | cm | any number | End of the chip tray's z range. |
| `bench.tray.y` | cm (height) | any number | Height of the chip tray. |
| `deskBench.x0` | cm | any number | Left edge of the desk bench. |
| `deskBench.lengthPad` | cm | any number | Length added past the stock on the desk bench. The bench's right edge is the stock length plus this. |
| `deskBench.z0` | cm | any number | Back edge of the desk bench. |
| `deskBench.z1` | cm | any number | Front edge of the desk bench. |
| `deskBench.top` | cm (height) | any number | Height of the desk bench top. |
| `deskBench.floor` | cm (height) | any number | Height of the floor under the desk bench. |
| `reflection.center` | `[x, z]` in cm | two numbers | Centre of the mirror in the bench top. |
| `reflection.size` | `[x, z]` in cm | two numbers, more than 0 | Size of the mirror. |
| `reflection.strength` | share, 0 to 1 | 0 to 1 | How strong the mirror's reflection is. |
| `chips.count` | whole number | more than 0 | How many chip pieces are kept; the oldest are reused past this. |

Example:

```json
{
  "background": "#0b1020",
  "camera": { "fov": 45, "near": 0.1, "far": 200, "damping": 0.07, "minDistance": 5, "maxDistance": 26, "minPolar": 0.15, "maxPolar": 1.5, "minAzimuth": -1.2, "maxAzimuth": 1.2 },
  "lamp": { "colour": "#ffe2b0", "intensity": { "bench": 45, "desk": 22 }, "distance": 20, "decay": 1.6, "angle": 0.95, "penumbra": 0.7 },
  "chips": { "count": 400 }
}
```

(The other fields are in the file.)

---

## `ui.json`

Colours and small UI settings. Every `theme` colour is also the fallback value in `css/style.css` `:root`; `scripts/check-data-docs.mjs` fails if the two differ, in either direction. Colours that are part of the physical look (the keys, the wheel, the indicator lights, the bezel) stay in the stylesheet.

| Field | Unit / type | Allowed | Meaning |
|---|---|---|---|
| `theme.bg` | colour | `#rrggbb` | Page background (CSS variable `--bg`). |
| `theme.panel` | colour | `#rrggbb` | Side panel background (`--panel`). |
| `theme.line` | colour | `#rrggbb` | Dividing lines (`--line`). |
| `theme.btn` | colour | `#rrggbb` | Button background (`--btn`). |
| `theme.btnLine` | colour | `#rrggbb` | Button border (`--btn-line`). |
| `theme.ink` | colour | `#rrggbb` | Main text colour (`--ink`). |
| `theme.dim` | colour | `#rrggbb` | Secondary text colour (`--dim`). |
| `theme.acc` | colour | `#rrggbb` | Accent colour (`--acc`). |
| `theme.ok` | colour | `#rrggbb` | Success colour (`--ok`). |
| `theme.well` | colour | `#rrggbb` | Inset panels: segment wells, the setting sheet, the axis and step wells (`--well`). |
| `theme.dialog` | colour | `#rrggbb` | Dialog background (`--dialog`). |
| `theme.field` | colour | `#rrggbb` | Number input background in Free stock (`--field`). |
| `theme.fieldLine` | colour | `#rrggbb` | Number input border in Free stock (`--field-line`). |
| `theme.chipOn` | colour | `#rrggbb` | Background of an open setting chip (`--chip-on`). |
| `theme.deep` | colour | `#rrggbb` | Darkest panel: the measuring scale and the top-view readout (`--deep`). |
| `theme.frame` | colour | `#rrggbb` | Border of the control screen (`--frame`). |
| `theme.scaleInk` | colour | `#rrggbb` | Labels on the measuring scale (`--scale-ink`). |
| `theme.onAcc` | colour | `#rrggbb` | Text on the accent colour (`--on-acc`). |
| `theme.warn` | colour | `#rrggbb` | Warnings: thin walls and blocked moves (`--warn`). |
| `theme.danger` | colour | `#rrggbb` | Danger outline and catch markers (`--danger`). |
| `theme.dangerBg` | colour | `#rrggbb` | Background of a danger button (`--danger-bg`). |
| `theme.dangerInk` | colour | `#rrggbb` | Text on a danger button (`--danger-ink`). |
| `theme.fatal` | colour | `#rrggbb` | Start-up error box background (`--fatal`). |
| `theme.canvas` | colour | `#rrggbb` | Background of the hand-tool pad and its preview (`--canvas`). |
| `theme.cut` | colour | `#rrggbb` | Cut surface of the hand-tool pad (`--cut`). |
| `theme.t` | CSS time | for example `.18s` | Transition time (`--t`). |
| `theme.ease` | CSS timing function | for example `cubic-bezier(.2,0,0,1)` | Motion curve for transitions (`--ease`). |
| `theme.uiH` | CSS length | for example `48px` | Height of the UI bars (`--ui-h`). |
| `theme.jog` | CSS length | for example `48px` | Size of the jog pad buttons (`--jog`). |
| `toast.ms` | milliseconds | more than 0 | How long an info or ok message stays on screen. |
| `toast.warnMs` | milliseconds | more than 0 | How long a warn message stays on screen. |
| `toast.errorMs` | milliseconds | more than 0 | How long an error message stays on screen. |
| `sheetTitles.tool` | text | any | Title of the Tool sheet. |
| `sheetTitles.angle` | text | any | Title of the holder-angle sheet. |
| `sheetTitles.rpm` | text | any | Title of the spindle-speed sheet. |
| `sheetTitles.feed` | text | any | Title of the feed and threading sheet. |
| `blueprint.min` | zoom | more than 0 | Smallest blueprint zoom. |
| `blueprint.max` | zoom | more than 0 | Largest blueprint zoom. |
| `blueprint.start` | zoom | more than 0 | Zoom when the blueprint opens on a wide screen. |
| `blueprint.fit` | zoom | more than 0 | Zoom of the Fit button. |
| `blueprint.phoneStart` | zoom | more than 0 | Zoom when it opens on a phone-sized screen. |
| `blueprint.phoneMaxWidth` | CSS pixels | more than 0 | Screens this wide or narrower count as phones. |
| `blueprint.step` | factor | more than 1 | Zoom factor per + or − press. |
| `lcd.ink` | colour | `#rrggbb` | Colour of lit dots on the control screen. |
| `lcd.off` | colour | `#rrggbb` | Colour of unlit dots. |
| `lcd.bg` | colour | `#rrggbb` | Control screen background. |
| `lcd.dotPx` | CSS pixels | more than 0 | Size of one LCD dot (rounded down to whole device pixels). |
| `freeMode.shapes` | list of `[value, label]` pairs | at least one | Shape choices in the Free stock dialog, in order. `bowl` is the faceplate bowl blank: its size comes from `stock.json` `bowl`, and the code uses its value, so keep it. |
| `freeMode.axes` | list of `[value, label]` pairs | at least one | Options in the Axis row of the Free stock dialog for a drawn shape. |
| `freeMode.modelAxes` | list of `[value, label]` pairs | at least one | Options in the Axis row of the Free stock dialog for an imported model. |
| `freeMode.materials` | list of `[value, label]` pairs | at least one; each value must be a `stock` row in `materials.json` | Material choices, in the Free stock dialog (`steel`, `wood`, `aluminium`, `brass`). Each shows its colour from `materials.json`. |

The values in `freeMode` are used by the code. Do not rename them; change only the labels.

Example:

```json
{
  "theme": { "bg": "#0b1020", "panel": "#111a30", "line": "#24314f", "btn": "#1c2945", "btnLine": "#324468", "ink": "#e2e8f0", "dim": "#94a3b8", "acc": "#38bdf8", "ok": "#4ade80", "warn": "#fbbf24", "danger": "#ef4444", "dangerBg": "#7f1d1d", "dangerInk": "#fee2e2", "onAcc": "#04121f", "well": "#0a1224", "dialog": "#0f2a4a", "field": "#1b2942", "fieldLine": "#334a6e", "chipOn": "#16294a", "deep": "#050a14", "frame": "#1f2937", "scaleInk": "#cbd5e1", "fatal": "#450a0a", "canvas": "#070c18", "cut": "#7c8aa0", "t": ".18s", "ease": "cubic-bezier(.2,0,0,1)", "uiH": "48px", "jog": "48px" },
  "toast": { "ms": 3200, "warnMs": 4500, "errorMs": 6000 },
  "lcd": { "ink": "#7dfc9a", "off": "#0f2a1a", "bg": "#061309", "dotPx": 2 },
  "freeMode": { "materials": [["steel", "Steel"], ["wood", "Wood"]] }
}
```
