# Spec B: Cut/Measure tabs, dialogs, chucking, hand tools and empty start

Research only. No app code was changed. Measurements were taken in a local build at 412x830 and 375x667 (Chromium emulation, DPR 2). "Verified" means measured or seen in the page. "Inferred" means read from code or arithmetic, not run. "Unverified" means not checked against a source.

## 0. Tokens needed from spec-a

`docs/design/spec-a.md` does not exist yet. These are the roles this spec uses, with the current values. Spec-a should own the names. Each new token in `data/ui.json` `theme` needs a `js/schema.js` entry and a `data/README.md` line, or the loader refuses it.

| Role | Current value | Source |
|---|---|---|
| surface (page) | `#0b1020` | `theme.bg` |
| surface (panel) | `#111a30` | `theme.panel` |
| surface (inset) | `#0a1224` (hard-coded in many rules) | style.css, measure.css, chuck.css |
| line | `#24314f` | `theme.line` |
| button / button edge | `#1c2945` / `#324468` | `theme.btn`, `theme.btnLine` |
| ink / dim | `#e2e8f0` / `#94a3b8` | `theme.ink`, `theme.dim` |
| accent | `#38bdf8` | `theme.acc` |
| ok (readouts) | `#4ade80` | `theme.ok` (measure.css hard-codes it) |
| **new** warn | `#fbbf24` (used for blocked/thin-wall text) | hand.css, measure.css, handtools.css |
| **new** canvas | `#070c18` (hand pad and tool preview) | handtools.css, handtools.js |
| **new** danger text | `#fee2e2` on `#7f1d1d` | style.css `button.danger` |
| **new** tap | `44px` minimum target | used as literal 44/48px everywhere |

Hard-coded colours to move to tokens: `#050a14`, `#070c18`, `#0f2a4a` (dialog), `#1b2942`, `#334a6e` (free inputs), `#7c8aa0` and `#f87171` (canvas), `#cbd5e1` (scale text).

Ids and values that must keep their names (JS and data depend on them): all `#free-*`, `#export*`, `#ch-*`, `#hand-*`, `#measure*`, `#start*`, `#tab-cut`, `#tab-measure`, `#tab-panel`, `#stop-spindle`, `#side-panel` class `handing` and `measuring`, `data-tool` / `data-sand` / `data-grit` / `data-act` on the hand pad, and the `freeMode` values in `data/ui.json` (`round`, `square`, `rect`, `auto`, `centre`, `bottom`, `x`, `y`, `z`, `steel`, `wood`, `own`). Labels may change; values may not. `grep` of `js/selftest.js` found no DOM ids, so the ids above are guarded by the JS, not by self-test.

## 1. Cut and Measure tabs

**Current state (verified).** The tab row is a 2-column grid of buttons (`.seg`, with Panel added as a third tab). Tabs are `aria-pressed` toggle buttons, not `role="tab"`. The Measure tab shows a tool row, a mode row (caliper only), a position slider with output, A/B point chooser, four fine-step buttons, a scale strip, a "Show value" button, and a status line. The footer is hidden while measuring (`#side-panel.measuring`).

Measured at 412x830: tab row 396x54 at y 383; the side panel is 454 tall.

Defects, from code and arithmetic (inferred, not run):
- Scale SVG has a 96-unit viewBox shown at 58px, so the scale is 0.60x. The 10px labels render at about 6px. Too small to read on a phone.
- The vernier scroll target uses unscaled `PX = 30` (`measure.js`), but the SVG is scaled by 0.60. For a reading with `n` around 20, the aligned line sits near x=398 while `scrollLeft` is set to about 490, so the line is about 90px off-screen. The scroll target has to use the rendered scale.
- The status line ("Stop the spindle…", "Retract the tool…") is the last element in the panel, far from the "Stop spindle and retract" button that fixes it.
- Tabs say "Cut", "Measure", "Panel" with no grouping label. The seg group has a label, but the buttons do not announce which pane is shown.

**Reference patterns.**
- Shapr3D Measure (support article found by search; the article itself did not fetch): dimensions are shown on the model, and measurements can be pinned. Inferred use: pin a reading so a tab switch does not lose it. Not built here. https://support.shapr3d.com/hc/en-us/articles/7874465678236
- WAI-ARIA tab and pane pattern: a tab-style row needs roles and arrow-key movement, or plain toggle buttons. Keep toggle buttons; they are simpler and already work with Tab. (Not fetched; general knowledge.)
- WCAG 2.5.8 (24 CSS px minimum) and 2.5.5 (44 CSS px enhanced): https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html

**Trade-offs.** Making the scale a real readable size (about 14px labels) needs more height; the panel is already 454px. Fix the scale by changing the SVG to render at 1:1 (set the viewBox height to the CSS height and keep the text size in CSS px) rather than by shrinking the view.

**Gaps.** Empty and error states are in `status` only. No focus move when switching tabs. Keyboard on the scale strip is `tabindex=0` only; arrows do nothing.

**Buildable spec.**
1. Scale: change the SVG so `height` = 58px maps 1:1 to user units (viewBox height 58), with labels at 11px CSS. Scroll: compute `scrollLeft = (n + 2) * PX * scale - clientWidth / 2`, where `scale` is the rendered height ÷ viewBox height. Read `scale` once per render.
2. Status line moves to just under the tool row, above the slider, with `role="status"` and `aria-live="polite"`. Keep `status` text the same.
3. Tab buttons: `aria-pressed` stays. On tab change, move focus to the first control of the new pane (the tool row's first button). Pane headings: none needed.
4. Keyboard on `.ms-scale`: ArrowLeft/Right move the reading by 0.1 mm (Shift = 1 mm); Enter toggles "Show value". Keep `tabindex=0`, `role="img"`, and add `aria-describedby` to the reading output.
5. Targets: `.ms-row > button` 48px (already), fine-step buttons 48px (already). The `.ms-val` "Show value" row is 36px high: set to 44px.
6. Reduced motion: nothing animates here; the 3D gauge moves with the frame loop. No change.

Ids touched: `#measure`, `#measure-tab`, `#stop-spindle`, `#tab-*`, `#side-panel.measuring`. Files: `js/measure.js`, `css/measure.css`, `js/app/cutpanel.js` (`showTab` focus).

## 2. Free stock dialog and export dialog

**Current state (verified).** Free stock (`#free`) at 412x830: dialog 378x584, client height = scroll height, so nothing is cut off. At 375x667: 341x613, also fits. Chromium gives `overflow:auto` by default, so long content would scroll. Start is enabled by default. Chips are 48px; inputs 44px; all buttons 48px.

Verified defect: **focus is lost when a chip is chosen.** `chipRow` rebuilds its buttons with `replaceChildren`, and `refresh()` rebuilds every row. After clicking "Square", `document.activeElement` was `BODY`.

Export (`#export`) at 375x667: 341x483, fits. Radio cards are 80px high (64px for STL). Go button 96x48.

Verified defect: **export failure shows only as a toast, and the toast is hidden behind the modal.** `elementFromPoint` at the toast position while the export dialog is open returns `DIALOG#export`. The toast is outside the top layer, so it cannot show above the modal; it is also `pointer-events:none` and clears after 3.2 s. Screen readers may not announce it either.

Inferred defects (code):
- `freemode.js`: Start is not disabled while "Reading the model…". A user can press Start on the default steel bar before the model is read. Check `freeStart` is disabled during read.
- No way to remove an imported file except Cancel.
- Axis and Flip stay visible for a plain bar, where they do nothing.
- `warn` and `fit` text share the same dim colour; errors have no `aria-invalid` on the input.
- `exportdialog.js`: `offcutExported` is set before the export succeeds (`app/export.js` `makePart`), so a failed cut-off export counts as saved.
- `makePart` runs synchronously. A determinate progress bar would not update, and Cancel cannot interrupt it.

**Reference patterns.**
- WAI-ARIA modal dialog (fetched): on open, focus goes to the first focusable element or a heading with `tabindex="-1"`; Tab and Shift+Tab stay inside; Escape closes; on close, focus returns to the opener. https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/
- Procreate export and Bambu Handy error states: the help pages did not fetch (404) or only search snippets were available. No cited pattern; treat anything here as unverified.

**Trade-offs.** Re-rendering the chip rows keeps the code small but costs focus. Fix by updating only the `aria-pressed` and `.on` on existing buttons (the same as `hand.js`'s `sync()`). Moving error text into the dialog means a second `aria-live` region; keep it to one.

**Gaps.** No loading state for file reads other than "Reading the model…". No empty state for the file chooser. No error state for a failed file read other than the warn text.

**Buildable spec.**

Free stock:
1. Focus on open: first chip of Stock shape (`#free-shape` first button); set `tabindex="-1"` on the heading and focus it if the shape chip is hard to see. Use the APG rule: focus the first control.
2. `chipRow`: build buttons once per row; on pick, update `aria-pressed` and `.on` only. Focus stays on the chosen chip.
3. Start is disabled while `Reading the model…` (new flag `st.busy`). Set `aria-disabled` and the reason in `#free-fit`.
4. Axis and Flip rows are hidden when `!st.tri && !st.text`.
5. Size inputs: `aria-invalid="true"` when `sizeProblem()` is set; `aria-describedby="free-fit"`.
6. Remove file: add a small button "Remove file" next to `#free-name` (48px), shown when a file is loaded. Copy: "Remove".
7. Keyboard: Enter in an input submits nothing (dialog is `form method="dialog"`; keep). Escape closes. Add nothing else.
8. Touch: all controls already 44px or taller. Keep the dialog within `100dvh - 24px`.
9. Reduced motion: no animation here.
Copy: start blocked on read: "Reading the model…"; no change to other copy.

Export:
1. Errors inside the dialog: add `<p id="export-err" role="alert" class="menu-note">` above the buttons. On failure, set the text "Export failed: {message}. Pick another format or try again." and keep the dialog open. The toast can stay as well.
2. `makePart` stays synchronous. Show "Building the {format} file…" (current). Cancel is disabled during the synchronous step; do not promise a progress bar.
3. `offcutExported` set only after `exportPart` resolves (move the assignment). Files: `js/app/export.js`, `js/exportdialog.js`.
4. Focus on open: the checked radio (3MF) — already the default by the browser. No change.
5. Touch targets: radio cards 64px+ (already). Radio input 20px inside a 64px card is fine.
6. Colours: `.export-opt small` `#94a3b8` → `--dim`; border `--acc`.

Ids touched: `#free*`, `#export*`, `#confirm` unchanged. Files: `js/freemode.js`, `js/exportdialog.js`, `js/app/export.js`, `js/app/freestock.js` (none needed), `css/style.css` (`.free-dims`, `.export-opt`), `index.html` (new `Remove file` button and `#export-err`).

## 3. Chucking screen

**Current state (verified in code).** `#chuck-panel` replaces the lathe panel and actions while chucking. Controls: chuck type (3-jaw / 4-jaw), jaw chooser (4 jaws, shown only for 4-jaw), key text, Loosen / Tighten (press-and-hold), chuck turn slider with ±15° buttons, dial toggle, dial reading, offset/runout line, Skip, Done.

Measured: none of this was opened in the browser (chucking was reached, Skip worked after the first attempt). The 40px height of `.ch-row > button` and `#ch-jaws button` is from `css/chuck.css` lines 7–8.

Defects:
- Targets: `.ch-row > button` and `.ch-row > input` are 40px (`css/chuck.css:7`). Below the 44px target in this spec.
- Chuck type: `refresh()` sets `aria-pressed` on `#ch-type` but never adds `.on`, so the chosen type has no visual state (`chucking.js:107`). Measured: none; from code.
- Jaw chooser (4-jaw) shows "1 tight" / "2 loose" as text, but the key reads "Jaw 1: tight" in `#ch-tight`. Two places say the same thing, and the state is announced through `#ch-tight` (`aria-live`) only when it changes.
- Skip and Done live in the panel, not in a dialog. Done is disabled until tight, with no reason shown beside it; the reason is only in `#ch-hint` (`aria-live="polite"`) above.
- Keyboard: the turn slider works with arrows (native range). Loosen/Tighten are press-and-hold with pointer only (`holdable`); Enter/Space click fires one turn (`chucking.js:151`), which is good, but no hold-to-repeat for keyboard.

**Reference patterns.** No cited pattern. Bambu Handy's guided steps (bed levelling, filament load) are the closest reference type; the page did not fetch, so treat as unverified. Use the same "one step, one primary button" rule as the Done/Skip pair.

**Trade-offs.** Raising targets to 44px makes the panel taller (the panel is about 240px of content). The jaw row can stay in one line at 44px across 4 buttons at 412px wide.

**Gaps.** No focus move when entering chucking (focus stays wherever it was, usually the menu button). No reduced-motion note for the camera (the code already jumps when `reduce` matches; keep that).

**Buildable spec.**
1. Targets: `.ch-row > button`, `.ch-row > input`, `#ch-jaws button`, `#ch-type button` → min-height 44px. `#ch-skip`, `#ch-done` 48px.
2. `#ch-type`: set `.on` with `aria-pressed` (same as jaws). Colour: `button.on` from style.css.
3. Done's disabled reason: show "Tighten every jaw" next to Done when disabled (put it in `#ch-hint`, which already sits above). Keep the copy in `chucking.js` `refresh()`.
4. Keyboard: Loosen and Tighten get `aria-keyshortcuts` only if a key is added; do not add keys. Keep Enter/Space = one turn.
5. On enter: focus the `#ch-tighten` button (first action). On Done/Skip: focus returns to the `#actions` Reset/Submit area, or to the first chip if still on Cut.
6. Reduced motion: camera move already jumps (`chucking.js:97`); the jaw ease uses `k = 1` (`:213`). No change; confirm in test.
7. Layout at 375x667: the panel has about 300px; the viewport takes about 206px when the side panel is open. Verify Done stays visible without scrolling the `.body`. If it does not, move the key text (`#ch-key3`) under the hint.

Ids touched: `#chuck-panel`, `#ch-*`. Files: `css/chuck.css`, `js/chucking.js` (`refresh`, enter/exit focus), `index.html` (none).

## 4. Hand tools, sanding, hollowing and the empty-start card

**Current state (verified).**
- Hand pad (`#hand-tab`, built by `createHandPad`): 400px tall (`min(400px, 64dvh)`). Parts: top row (title, readout, Run, Done), canvas, hint, 8 tool buttons in a 4-column grid (2 rows), grit row (6 buttons, hidden unless sanding), view row (Fit, −, +, See inside).
- Canvas height at 412x830: **162px in tool mode, 112px in sanding mode**. At 375x667 the side panel is 413px tall and the view above it shrinks to 206px, so the view is cut hard while the pad is open.
- All hand pad buttons are 44px (`.hp button`). Done 76px wide.
- Hollowing is the "Hollow" tool in this pad; there is no separate hollowing screen. The empty-start card is `#start` over the view.
- Verified: after Skip-chucking a fresh round stock (default Ø30 × 80 mm, free mode), tapping "Hand tools & sanding" shows "Hand tools need round, centred stock up to 10 cm long. Not off-centre, rectangular, imported or longer stock." The stock fits none of those. Cause (inferred): `handWhy()` (`js/app/hand.js:13`) tests `lathe.bar`; `ensureBar()` (`js/lathe.js:430`) is called from `setAxis()` (`lathe.js:307`), which runs during chucking and sets `lathe.bar` even when the offset is centred. So the refusal is wrong for the default path. Needs a fix; this spec does not fix it.
- Verified: "Skip" works on the chucking screen; the first click did not register in one attempt, a second click did. Not traced.

Empty-start card (verified at 412x830): card 320x119 at (46, 113). `#topbox` (the top-view box) is visible at (256, 56) 148x84, so the card overlaps it on the right: a 110px-wide, 27px-tall overlap. Buttons "Free stock" and "Order" are 141x48. The card shows on load when `start.empty` is true.

Defects (code):
- Inert tabs: `#cut-tab`, `#panel-tab`, `#actions` are `inert` in the empty state (`orders.js:17`). `#measure-tab` is not in the list, so Measure can open while the card shows. `css/handtools.css:30` dims `[inert]` only for the three listed.
- Card has no focus move. Its title is not `aria-live`.
- "Order" does not say what it loads. The next order is "Order" only.

**Reference patterns.** Shapr3D and Procreate: not fetched (404 / search snippets only). Use the general rule instead: an empty canvas should show one primary action. That is inferred, not cited.

**Trade-offs.** A full-takeover hand pad gives the canvas about 260px (see structural questions). Moving the pad to a bottom sheet is a larger change.

**Gaps.** No keyboard model is documented for the hand pad beyond arrows and Escape (Shift = 5× step). No reduced-motion handling in the pad (rAF draw is not animation; fine). No focus restore on Done (`closeHand` calls `showTab(false)` which uses `select`, not focus). Focus after Done should go to the Hand tools button.

**Buildable spec.**

Hand pad (sized inside the current 400px, no structural change):
1. Canvas minimum 150px in both modes. In sanding mode, hide the view row and move **See inside** and zoom to the top row as icon-only 44px buttons with `aria-label`. This brings sanding canvas to about 150px.
2. Tool buttons: 2 rows of 4 at 44px (already). Label "Inside scraper" wraps; use "Inside" with `title`/`aria-label` "Inside scraper".
3. Hint: `aria-live="polite"` (already). Readout `hp-read`: keep, add `warn` colour token.
4. Keyboard: arrows (1 step, Shift = 5), Escape closes. Add Enter = Run/Stop toggle and Space = start/stop stroke on the canvas. (Not in code now.)
5. Focus: on open, focus the canvas (`tabindex=0`, already). On Done, focus the `#hand-btn` button.
6. Canvas colours: read the tokens once in `show()` and on theme change; do not read per frame. Replace `#070c18`, `#7c8aa0`, `#38bdf8`, `#f87171` with the tokens from §0.
7. Reduced motion: nothing animates; no change.
8. Also fix the refusal: `handWhy()` should check the real conditions (`lathe.long`, `lathe.section`, `lathe.model`, `lathe.offsetCm`, and `lathe.bar` only when it was cut). Bug: needs a code change in `lathe.js`/`hand.js`; not done here.
9. Files: `js/handtools.js`, `css/handtools.css`, `js/app/hand.js` (refusal, focus on close).

Empty-start card:
1. Position: move the card to the view's centre and hide `#topbox` while the card is shown (`loop.js` already hides mesh; add `#topbox.hidden` in `setEmpty(true)`). Verified overlap comes from `#topbox` at top-right.
2. Focus: on show, focus `#start-free`. Title `#start-title` `aria-live="polite"`.
3. Labels: "Free stock" (primary) and "Load first order" (instead of "Order").
4. Add `#measure-tab` to the `inert` list in `orders.js:17`, and add `#measure-tab[inert]` to `handtools.css`.
5. Touch: buttons 48px (already).
6. Reduced motion: card has no transition; none needed.

Ids touched: `#start`, `#start-free`, `#start-order`, `#start-title`, `#hand-tab`, `#hand-btn`, `#hand-btn-p`, `.hp-*`, `data-tool`, `data-sand`, `data-grit`, `data-act`. Files: `js/handtools.js`, `css/handtools.css`, `js/app/hand.js`, `js/app/orders.js`, `index.html` (`#start` label text).

## 5. Structural changes that need your yes/no

These are not in the default spec above. Each needs your decision.

1. **Hand tools takes the whole side panel (hides the chips and jog pad, as now, but also the footer and tab row).** Canvas rises from 162px to about 260px at 412x830. Recommendation: **yes**. If no: keep 162px canvas and the sanding-mode fix in §4.
2. **Free stock as a full-height sheet instead of a centred dialog.** Recommendation: **no** for now. The dialog already fits at both sizes (verified). It would need a new layout path for landscape. If no: keep the dialog and apply §2.
3. **Move the Hand tools entry out of the Cut tab (to the top bar or the Panel tab).** Recommendation: **yes**, because on the Cut tab it is reached only after a chuck and the refusal bug (§4) hides it. If no: fix the refusal bug and keep the entry where it is.
4. **Make the Measure scale a fixed 1:1 strip (labels 11px, 58px height).** Recommendation: yes; it needs no layout change, only the SVG scale. Listed here because it changes the measure tab's visual weight.

## 6. Top items for the handback

1. Hand tools refused after the default chuck: `lathe.bar` is set by `setAxis` even when centred (`lathe.js:307`, `:430`; `hand.js:13`). Verified in the app.
2. Export failure toast is hidden under the modal dialog (verified with `elementFromPoint`).
3. Free stock loses focus after each chip click (verified: `BODY`).
4. Empty-start card overlaps the top-view box at 412x830 (verified).
5. Hand pad canvas is 112–162px at 412x830 and the view shrinks to 206px at 375x667 (verified).
6. Measure scale labels are about 6px, and the vernier scroll ignores the 0.60 scale (arithmetic).

Not fetched or unverified: Apple 44pt and Material 48dp (general knowledge; both pages failed or returned no body), Procreate export (404), Bambu Handy notification behaviour (forum and search only).
