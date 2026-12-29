# Precision Shop 3D: mobile UI technical document

Describes the user interface as it runs on a phone, at commit `d346c86`. Live page: https://jagerwayne.github.io/workshop-sim/

**How the facts were obtained.** Behaviour comes from the source files named in each section. Positions and sizes were read from the running page in an emulated browser viewport at **412 × 830** (reference) and **375 × 667** (small phone), in CSS pixels. Nothing here was measured on a physical phone: touch feel, two-finger gestures, haptics and frame rate are described from the code only.

---

## 1. Platform and page setup

| Item | Value |
|---|---|
| Entry page | `index.html`, ES modules from `js/main.js`, no build step |
| 3D library | Three.js 0.188.0 from jsDelivr (import map) |
| Viewport meta | `width=device-width, initial-scale=1, viewport-fit=cover` |
| Theme colour | `#0b1020` |
| Fonts | Inter (400, 600, 700), JetBrains Mono (500, 700), from Google Fonts |
| Icons | Inline SVG paths (Lucide, ISC licence) |
| Page height | `100dvh` (falls back to `100vh`); the page itself never scrolls |
| Safe areas | `env(safe-area-inset-*)` on the body (top, left, right) and footer (bottom) |
| Saved in the browser | `workshop-sim:v1` (score, cash, paid orders), `precision-shop:graphics:v1` (graphics choices). Tool sizes, knurl design and free stock are **not** saved. |

### 1.1 Stylesheets

| File | Covers |
|---|---|
| `css/style.css` | Layout, header, controls, control screen, dialogs, toast |
| `css/measure.css` | Measuring panel |
| `css/render.css` | FPS counter, Graphics section of the menu |
| `css/chuck.css` | Chucking panel |
| `css/handtools.css` | Hand tools panel, empty-start card |
| `css/toolbox.css` | Tool box overlay |

### 1.2 Theme tokens (`data/ui.json` → CSS variables)

| Token | Value | Used for |
|---|---|---|
| `--bg` | `#0b1020` | Page background |
| `--panel` | `#111a30` | Header, bottom panel |
| `--line` | `#24314f` | Separators |
| `--btn` / `--btn-line` | `#1c2945` / `#324468` | Buttons |
| `--well` | `#0a1224` | Segmented controls, setting sheet |
| `--dialog` | `#0f2a4a` | Dialogs |
| `--field` / `--field-line` | `#1b2942` / `#334a6e` | Text inputs |
| `--chip-on` | `#16294a` | Open setting chip |
| `--deep` | `#050a14` | Readout gradient, measuring scale |
| `--frame` | `#1f2937` | LCD bezel |
| `--ink` / `--dim` | `#e2e8f0` / `#94a3b8` | Main and secondary text |
| `--acc` / `--on-acc` | `#38bdf8` / `#04121f` | Selected and primary controls |
| `--ok` / `--warn` / `--danger` | `#4ade80` / `#fbbf24` / `#ef4444` | Status colours |
| `--danger-bg` / `--danger-ink` | `#7f1d1d` / `#fee2e2` | Destructive buttons |
| `--fatal` | `#450a0a` | Start-up error box |
| `--t` / `--ease` | `.18s` / `cubic-bezier(.2,0,0,1)` | All transitions |
| `--ui-h` / `--jog` | `48px` / `48px` | Header height, jog key height |

Control screen colours: lit dot `#7dfc9a`, unlit `#0f2a1a`, background `#061309`, 2 CSS px per dot.

### 1.3 Common control rules

- Buttons: at least 48 px high by default, 8 px radius, 600 13 px Inter. Inside dense groups some are 44 px.
- Press feedback: scales to 0.97. Selected: filled with `--acc`.
- On/off items in the menu are switches (`role="switch"`, `aria-checked`) with a 38 × 22 px track.
- Hover borders only on devices with a fine pointer.
- Focus: 2 px `--acc` outline, 2 px offset.
- `prefers-reduced-motion`: all transitions and animations off.

---

## 2. Layout

### 2.1 Portrait (the main phone layout)

Three stacked rows: header, 3D view (takes the remaining height), bottom panel (content height, at most `64dvh`).

```
+----------------------------+  header, 48 px
| Order name +-tol  Score $ =|
+----------------------------+
| fps           [ top view ] |
|                            |  3D view
|          3D lathe          |
| Z 75.00   dia 40.00        |  readout and heat bar
+----------------------------+
| [Cut] [Measure] [Panel]    |  bottom panel
|  tab content               |
| [Reset Stock][Submit Part] |  footer
+----------------------------+
```

| State | View height at 412 × 830 | Panel at 412 × 830 | View height at 375 × 667 |
|---|---|---|---|
| Panel tab (default) | 368 | 414 | 205 |
| Cut tab | 328 | 454 | 192 |
| Cut tab, Tool sheet open | 286 | 496 | 192 |
| Cut tab, Angle or RPM sheet | 462 | 320 | not measured |
| Cut tab, Feed sheet | 386 | 397 | not measured |
| Measure tab | 275 | 508 | **112** |
| Hand tools | 475 | 307 | 312 |
| Chucking | 468 | 315 | not measured |
| Tool box | 782 (whole area under the header) | hidden | not measured |

Scrolling: at 375 × 667 the Cut tab's content is 27 px taller than its area and scrolls. The Panel and Hand tools panels fit without scrolling at both sizes.

### 2.2 Landscape (summary)

Two columns: view on the left, a 380 px panel on the right that scrolls; header across both. The tool box spans both columns.

### 2.3 Layering inside the 3D view

| Layer | Element | z-index |
|---|---|---|
| WebGL canvas | appended last inside `#view` | 0 |
| FPS counter, top view, readout, legend | overlays | 2 |
| Empty-start card, toast | | 3 |
| Tool box list | | 4 |
| Loading screen / start-up error | full page | 20 / 30 |

---

## 3. Start-up states

1. **Loading.** Full-screen spinner, "Loading the workshop…".
2. **Failure** (`#fatal`, `role="alert"`), one of: no WebGL; the workshop failed to start (script or CDN error); still loading after 20 s. The phone vibrates 80-40-80 ms.
3. **Bare chuck** (normal first screen). A card at the upper middle of the view (320 × 119 at 412 wide): "The bare chuck is empty. Put stock in it to start." with **Free stock** (primary, 141 × 48) and **Load first order** (141 × 48). The header reads "No stock in the chuck". The Cut, Panel, Measure areas and footer are inert and dimmed to 40 %.

`index.html?test` skips the card, loads the first order on Low graphics, runs the self-test and sets the page title to `SELF-TEST PASS` or `SELF-TEST FAIL`.

---

## 4. Header (`#top-bar`, 412 × 48)

| Element | Content in portrait |
|---|---|
| `#order` | Order name (bold, up to two lines) and tolerance, for example "±0.80 mm". "· paid" after a paid order. In free mode the stock name. |
| `.score`, `.cash` | "Score 0", "$0", monospace |
| `#menu-btn` | 48 × 48 menu button |

The "Precision Shop 3D" badge, the machine badge and the order counter are hidden in portrait.

---

## 5. 3D view and overlays

### 5.1 Camera gestures (normal mode)

| Gesture | Action |
|---|---|
| One-finger drag | Orbit |
| Two fingers | Zoom and pan |

Limits (`data/scene.json`): distance 5 to 26, polar 0.15 to 1.5 rad, azimuth ±1.2 rad, damping 0.07, field of view 45°. The camera is pushed out if it would enter the chuck or bar. Loading an order, or switching to Panel, Cut or Measure, re-aims the camera.

### 5.2 Top view (`#topbox`)

Top right, 148 × 84 at 412 wide (135 × 84 at 375), with a green crosshair on the tool tip. **Tap** to enlarge it to 150 px high and tap again to shrink. Menu → Zoom top view toggles the area shown (half-height 1.1 cm or 2.2 cm). Menu → Top view hides it. It is also hidden on the bare chuck, in hand mode and in the tool box.

### 5.3 Readout (`#readout`, bottom of the view, 44 px)

- `Z <mm>` with the same value in cm in small grey text, and `Ø <mm>`, in 18 px green monospace.
- A 6 px heat bar below (amber from 0.5, red from 0.8).
- Hidden in hand mode and in the tool box.

### 5.4 FPS counter

Top left, for example `60 fps · HIGH auto`. Toggle in the menu. Updates twice a second.

### 5.5 Legend

After Submit Part the part is shown as a heat map with a key: in tolerance (green), material left (amber), cut too deep (red).

### 5.6 Toast (`#toast`, `role="status"`)

Centred, 44 px above the bottom of the view, at most 92 % wide. Left border colour shows the kind. Info and ok messages last 3.2 s, warnings 4.5 s, errors 6 s. Tap to dismiss, press and hold to keep it. On the Panel tab the same message also fills the body of the control screen.

---

## 6. Bottom panel

A three-part segmented control (**Cut**, **Measure**, **Panel**; 396 × 54) switches the content. **Panel** opens automatically when an order or free stock is loaded.

## 7. Cut tab (`#cut-tab`)

Top to bottom at 412 × 830:

| Block | Size | Content |
|---|---|---|
| Hand tools & sanding | 396 × 44 | Opens hand mode (section 10) |
| Jog step | six keys, 62 × 48 | `Hold`, `0.01`, `0.1`, `1` (default), `10`, `100` mm |
| Jog pad | 300 × 156, keys 96 × 48 | Cross: X− (up), Z− (left), Z+ (right), X+ (down); Coolant ON/OFF top left |
| Setting chips | four, 95 × 48 | Tool, Angle, RPM, Feed |
| Footer | 412 × 61 | Reset Stock and Submit Part (194 × 48 each); a red Stop feed appears first while feeding or threading |

**Jogging.** With a step selected, one tap moves exactly that step; X is shown and stepped as diameter. With `Hold`, the tool moves while the key is held. Long-press menus are suppressed on the pad.

### 7.1 Setting sheets

Tapping a chip opens a sheet **in place of the step row and jog pad**; tapping it again or the ✕ (48 × 48) closes it. The chip gets an accent border. The sheet is at most `min(40dvh, 300px)` high and scrolls inside. While a sheet is open the Hand tools button is hidden to give it room.

**Tool sheet**
- Eight tools in a 4 × 2 grid (90 × 56), each with its maximum depth of cut: ROUGH, FINISH, GROOVE, FLAT, ANGLED, ROUND, THREAD, KNURL.
- **Size row** (44 px keys), titled "Cutting width (mm)", "Cutting width on this bar (mm)" on bars over 30 mm, or "Nose radius (mm)" for ROUND.
- **Knurl only:** design row (Diamond, Straight, Left diagonal, Right diagonal) and tooth spacing row (0.8, 1.2, 2 mm).
- **Open tool box** button (378 × 48).
- Choosing a tool or size keeps the sheet open. It is refused, with a message, if the new tool would overlap the part.

**Angle sheet:** −5° / +5° buttons and a slider, −45° to +45° in 5° steps. Thread and knurl tools are held square.

**RPM sheet:** minus and plus (52 × 48, 10 rpm) and a slider in 10 rpm steps. The top of the range follows the tool, the material and the stock diameter.

**Feed sheet:** feed chips 0.05, 0.1, 0.2, 0.4 mm/rev; **Set stop here**; **Start feed**; the stop position. With THREAD fitted it adds pitch chips 1, 1.25, 1.5, 2, 2.5, 3 mm and **Start thread cycle** (five passes).

### 7.2 Tool sizes

Widths are what the tool cuts on bars up to Ø30 mm. On larger bars the machine tools scale up by (bar diameter ÷ 30), and every label shows the scaled value. Hand tool sizes never scale. **Bold** is the starting size.

| Lathe tool | Sizes (mm) | Hand tool | Sizes (mm) |
|---|---|---|---|
| Rough | 5, **6.8**, 9 | Gouge | 3, **5**, 10 |
| Finish | 2, **2.8**, 4 | Skew | 2.5, **3.6**, 6 |
| Groove | 1.5, **2**, 3, 4 | Parting | **0.8**, 1.5, 3 |
| Flat | 6, **9**, 12 | Scraper | 5, **8**, 12 |
| Angled | 4, **6**, 9 | Drill (Ø) | 6, **8**, 12, 16 |
| Round (radius) | R1.5, **R3**, R5 | Hollowing | 3, **4**, 6 |
| Knurl | 5, **8**, 12 | Inside scraper | 5, **7**, 10 |
| Thread | chosen by pitch | Sandpaper | chosen by grit |

---

## 8. Panel tab: the control screen (`js/panel.js`)

The footer is hidden on this tab. Top to bottom at 412 × 830:

| Block | Size | Content |
|---|---|---|
| Load lights | 396 × 13 | "LOAD", eight LEDs (4 green, 2 amber, 2 red), "OVERLOAD" blinking at full load |
| LCD + wheel | 296 × 118 and 46 × 118 | Dot-matrix screen and thumbwheel |
| Hand tools & sanding | 396 × 48 | |
| Key grid | 396 × 144 | 8 columns × 3 rows |

### 8.1 Key grid

| Row | Columns 1–5 | Columns 6–8 (d-pad) |
|---|---|---|
| 1 | **Z · Ø · MENU** (cols 1–3), **TOOL** (cols 4–5) | BACK, ▲, empty |
| 2 | **0.01 · 0.1 · 1 · 10** (cols 1–4), **FEED** | ◀, OK, ▶ |
| 3 | **RPM−**, **STOP/RUN**, **RPM+**, **COOL**, **RESET** | empty, ▼, SUBMIT |

- **Z / Ø / MENU** (146 × 46): what the wheel and arrows drive. MENU is the default.
- **TOOL** (96 × 46): fits the next tool; the label shows the current one.
- **Step** (196 × 46): in mm, kept in step with the Cut tab.
- **FEED**: starts or stops the power feed or thread cycle.
- Row 3 keys are 46 × 44. The d-pad is 146 × 144.

### 8.2 LCD

24 characters × 6 lines in a 5 × 7 dot font: title, four body lines, hint line.

**Main menu:** HOW TO (GUIDE), JOG THE TOOL, SETTINGS, FEED + THREAD, SUBMIT PART, RESET STOCK, FREE STOCK.

| Screen | Body | Keys |
|---|---|---|
| Menu | Menu items, `>` marks the cursor | ▲▼ move, OK select |
| Guide | Step-by-step instructions for the loaded order, "n/N TITLE" and "OK!" when done | ◀▶ step, ▲▼ page, OK applies the step's tool or setting |
| Jog | Z, Ø, STEP | ▲▼ row, ◀▶ change |
| Settings | TOOL, ANGLE, RPM, COOLANT, OFFSET, INDEX, SIDES, FEED, PITCH | ▲▼ row, ◀▶ or OK change |
| Feed + thread | SET STOP HERE, START/STOP FEED, START/STOP THREAD; title shows the stop Z | ▲▼, OK |
| Axis Z or Ø | Live Z, Ø, STEP, RPM | arrows move the tool |

BACK returns to the menu. OFFSET moves the part off centre (0.5 mm per press); INDEX turns the stopped part 1° per press; SIDES jumps to the next of 6 or 4 flats.

### 8.3 Wheel

Drag up or down; one step per 16 px, with a 4 ms vibration per step where supported. The ridges move with the finger. Exposed as `role="slider"`; arrow keys work when focused.

---

## 9. Measure tab (`js/measure.js`)

Needs the spindle stopped and the tool retracted; otherwise the status line says which. The footer is hidden and the camera moves to a closer side view.

| Row | Size | Content |
|---|---|---|
| Stop spindle and retract | 396 × 48 | Does both |
| Tool | four, 95 × 48 | Caliper, Micrometer, Steel rule, Pitch gauge |
| Mode (caliper only) | | Ø outside, Groove depth, Length |
| Position | slider 307 × 48 plus value | 0.1 mm steps |
| Point (two-point modes) | | A, B |
| Fine adjust | | −1, −0.1, +0.1, +1 mm |
| Scale | 396 × 100 | Drawn vernier, micrometer or rule; scrolls sideways |
| Value | 396 × 48 | **Show value** reveals the reading in mm and cm |
| Status | | Warnings, "No part at this position" |

The reading is hidden until Show value is pressed. A 3D gauge is placed on the part and the top view follows it.

---

## 10. Hand tools and sanding (`js/handtools.js`, `js/app/hand.js`)

**Availability:** free stock only, up to 10 cm long, round and centred (a square bar turned fully round counts). Otherwise a message says why.

**Screen:** the tool is a 3D model on the lathe with a tool rest; the machine's tool post is hidden. The camera looks down on the whole bar, leaving room at the free end for drill and inside tools. Readout and top view are hidden. The panel is only as tall as its controls (307 px).

| Row | Size | Content |
|---|---|---|
| Top | 380 × 44 | "Hand tools", wall thickness or diameter, Run/Stop (64 wide), Done (76 wide) |
| Hint | 380 × 32 | Tool hint, "Lathe stopped", "Catch: lift, then go in shallower.", "Thin wall: under 1 mm." |
| Tools | 2 rows of 4, 91 × 44 | Gouge, Skew, Parting, Scraper, Drill, Hollow, Inside scraper, Sandpaper |
| Sizes or grits | 44 high | Sizes of the tool; with Sandpaper: 80, 120, 240, 400, 800, 1200 |
| View | three, 123 × 44 | Reset view, See inside, Tool box |

**Gestures on the 3D view**

| Gesture | Action |
|---|---|
| One-finger drag, anywhere | Moves the tool by the finger's movement (it does not jump to the finger). In-and-out movement counts a quarter. |
| Second finger | Ends the cut; two fingers zoom and turn the view |
| Lift | Ends the stroke and clears a catch |

The tool moves freely through air; once touching, it feeds no faster than it can cut. With the lathe stopped it can be placed but not pushed into the material. **See inside** removes the front half and darkens the bore; it switches on automatically for drill and inside tools and off again for outside ones. Drill before hollowing; a larger drill widens a smaller hole.

---

## 11. Chucking panel (free stock only, `js/chucking.js`)

Replaces the lathe panel and footer. The camera moves (0.6 s) to the chuck, the stock turns translucent and other machine parts are hidden.

| Row | Content |
|---|---|
| Title | "Chuck the stock" and a hint |
| Chuck type | 3-jaw self-centring / 4-jaw independent (193 × 44) |
| Jaw (4-jaw) | 1 to 4, each marked tight or loose |
| Key | Loosen / state / Tighten (134 × 44); hold to repeat |
| Turn | −15°, slider 0 to 360°, +15° |
| Dial | Dial on/off and a large mm reading; offset and runout below |
| Finish | Skip (centres exactly), Done (enabled when every jaw is tight) |

On the 3D view, drag the chuck to turn it by hand; tap a jaw to select it.

---

## 12. Tool box (`js/toolbox.js`)

Opened from the Tool sheet or the hand panel. The bottom panel, top view, readout and legend are hidden and the view fills the screen under the header.

- **Upper part:** a wooden tray on the floor in front of the bench, one row per tool and one column per size. Each compartment holds the 3D tool at that size with a plate giving name and size. The fitted tool has a cyan frame.
- **Lower part** (at most 38 % of the view; 412 × 297): tabs **Lathe** / **Hand**; **Row up**, **Row down**, **Zoom in**, **Zoom out**, **Close**; a hint; and a scrolling list of buttons with the same choices as the compartments.

| Gesture | Action |
|---|---|
| Tap a compartment (under 0.7 s, under 8 px of movement) | Fits that tool and size, closes the box |
| Drag | Scrolls rows and columns |
| Pinch | Zoom |

In portrait it opens zoomed in (about two and a half columns) at the first row and column. A hand tool picked here opens hand mode.

---

## 13. Menu (`dialog#menu`)

Modal, 378 × 806 at 412 wide; its content is 19 px taller and scrolls. Close with ✕ or Escape. Two-column buttons, 52 px high.

| Section | Items |
|---|---|
| Workshop | Chuck the stock, Next order, Free stock (any size, SVG), Reset stock |
| View | Blueprint, Zoom top view, Mesh (switch, off at start), Top view (switch) |
| Output | Export part… |
| Settings | Sound, Work lamp (switches); Graphics: Low / Medium / High, Auto quality (60 fps), FPS counter, Ambient occlusion, Bench reflection, Glow |

| Graphics preset | Low | Medium | High |
|---|---|---|---|
| Max pixel ratio | 1 | 1.5 | 2 |
| Shadow map | 1024 | 1024 | 2048 |
| Background detail | 0 | 1 | 2 |
| Ambient occlusion, glow, HDR | off | on | on |
| Bench reflection | off | off | on |

Auto quality steps down a level when the median frame misses 60 fps. Choosing a level by hand turns Auto off.

---

## 14. Other dialogs

**Free stock** (378 × 488): Round / Square / Rectangle; Length (10 to 1000 mm) and Diameter, Side, or Width + Height (5 to 250 mm, diagonal at most 250); Import SVG drawing; Import 3D model (STL, OBJ, GLB, 3MF); Steel / Wood (plus Model colours); for imports also axis and Flip; fit message; Cancel / Start (Start is disabled with a reason shown).

**Export part** (378 × 483): radio cards 3MF (default), OBJ, GLB, STL; busy and error lines; Cancel / Export.

**Blueprint** (378 wide): order name and tolerance, − / Fit / + (48 × 48), scrollable drawing opening at 1.8× on screens up to 768 px wide (range 1× to 4×), Close.

**Confirm** (up to 360 wide): a question with two buttons; a destructive choice is red; a tap outside or Escape cancels. Used for: throwing away a cut part (next order, free mode, leaving free mode), Reset Stock, and saving or discarding a parted-off piece.

---

## 15. Feedback

| Event | Feedback |
|---|---|
| Cutting | Sound, chips (turnings), sparks on steel, load lights, heat bar |
| Crash | Sound, 60 ms vibration, message, pay reduced by 15 % each (at most 60 %) |
| Catch (hand tool) | Crash sound, hint line |
| Parting through | Far piece falls; Save / Discard question |
| Submit | PASS or FAIL message with average error; heat map |

---

## 16. Accessibility and keyboard

- Regions and groups have labels; toggles expose `aria-pressed` or `aria-checked`; status areas are live regions.
- The LCD's text is mirrored into its `aria-label`.

| Keys | Where | Action |
|---|---|---|
| Arrows / WASD | Cut tab | Jog (Shift: quarter speed when holding) |
| Arrows | Panel tab | D-pad |
| Arrows, Enter, Escape | Hand mode | Move tool (Shift: bigger steps), Run/Stop with the view focused, Done |
| ← →, Enter | Measuring scale | Move point, show value |
| ↑ ↓ | Wheel | One notch |
| Escape | Dialogs, tool box | Close |

---

## 17. Known limits and open points

1. At 375 × 667 the Measure tab leaves only 112 px of 3D view.
2. At 375 × 667 the Cut tab scrolls by 27 px.
3. The menu scrolls slightly at 412 × 830.
4. The Tool sheet scrolls; size and knurl rows can be below the fold.
5. Tool sizes and knurl design reset on reload.
6. Machine tool sizes scale with bar diameter over 30 mm; hand tools do not.
7. Not verified on a real phone: touch feel, two-finger turning, haptics, frame rate with the 3D tools and tool box.

## 18. Source map

| Area | Files |
|---|---|
| Markup | `index.html` |
| Sheets, menu, confirm, blueprint zoom | `js/ui.js`, `js/app/menu.js` |
| Cut tab, tool box wiring | `js/app/cutpanel.js`, `js/app/input.js` |
| Control screen | `js/panel.js`, `js/font5x7.js`, `js/guide.js` |
| Measuring | `js/measure.js`, `js/gauges.js` |
| Hand mode | `js/handtools.js`, `js/handmodels.js`, `js/app/hand.js` |
| Tool box and lathe tool models | `js/toolbox.js`, `js/lathemodels.js` |
| Chucking, free stock | `js/chucking.js`, `js/freemode.js`, `js/app/freestock.js` |
| Orders, export | `js/app/orders.js`, `js/exportdialog.js`, `js/app/export.js` |
| Frame loop, top view, graphics | `js/app/loop.js`, `js/topview.js`, `js/app/graphics.js` |
| Settings | `data/*.json` (see `data/README.md`) |
