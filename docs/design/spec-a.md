# Spec A: foundations, top bar and menus, control screen

Research only. No app code, commits or pushes. Sources are marked. Anything marked **inferred** comes from general knowledge, not from a page I could read.

## Sources

- Android accessibility (read): https://developer.android.com/design/ui/mobile/guides/foundations/accessibility. Gives 48 dp touch targets, 4.5:1 text contrast, 3:1 for non-text, body text no smaller than 12 sp.
- WCAG 2.2 SC 2.5.8 (read): https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html. Gives 24x24 CSS px minimum, with spacing and other exceptions. The enhanced 44x44 target is listed as 2.5.5.
- Shapr3D home page (read): https://www.shapr3d.com/. Gives "minimalist, adaptive" UI where tools appear as the workflow needs them, and one control to switch between modelling and rendering. It says nothing on toolbars, menus or gestures.
- Apple HIG Layout and Accessibility (not read). The pages returned titles only. The 44 pt figure is **inferred**.
- Bambu Handy (HTTP 403) and Procreate (redirect then 404). Nothing read. Any patterns from them are **inferred** and not used below.
- Contrast ratios were computed from the hex values in `data/ui.json`.

## 1. Foundations

### Current state

- Colour tokens live in `data/ui.json` `theme`. `js/ui.js` `applyTheme()` writes them to CSS variables at start-up. `css/style.css` `:root` repeats the same values as a first-paint fallback. The two copies must be kept in step by hand.
- About 81 hex literals in `style.css` sit outside the tokens. Examples: `#0a1224` (sheet and segment wells), `#0f2a4a` (dialog), `#04121f` (text on accent), `#3b4a66` (d-pad key), `#7f1d1d` (danger), `#16294a` (expanded chip), `#1f2937` (LCD border).
- Spacing is ad hoc: 4, 5, 6, 8, 10, 12 px, with no scale.
- Type runs from 9 px to 18 px. Several sizes are below 12 px: chip labels 9 px at ≤420 px wide, LEDs 10 px, tool sub-labels 11 px, d-pad labels 9–11 px.
- Elevation: only the wheel, d-pad keys and top-view screen have shadows. Dialogs and the toast have none.
- Motion: `--t: .18s` for transitions. Buttons scale to .97 on press. There is a global `prefers-reduced-motion` rule (`style.css`), and the LED blink has its own rule.

### Contrast (computed, WCAG 2.x)

| Pair | Ratio | Result |
|---|---|---|
| dim `#94a3b8` on panel `#111a30` | 6.74 | AA pass |
| dim on bg `#0b1020` | 7.38 | pass |
| dim on btn `#1c2945` | 5.64 | pass |
| ink `#e2e8f0` on btn | 11.73 | pass |
| dim on dialog `#0f2a4a` | 5.65 | pass |
| `#04121f` on accent `#38bdf8` | 8.82 | pass |
| `#04121f` on ok `#4ade80` | 10.84 | pass |
| LCD ink `#7dfc9a` on `#061309` | 14.72 | pass |
| LCD off dots `#0f2a1a` on `#061309` | 1.24 | decorative, not text; fine |
| `#fee2e2` on danger `#7f1d1d` | 8.20 | pass |

Contrast is not the problem. Size is: the 9–10 px labels are hard to read.

### Spec

**Colour tokens.** Keep the `ui.json` names. Add the missing ones, so no hex remains in CSS:
- `surface0` = bg `#0b1020`
- `surface1` = panel `#111a30`
- `surface2` = btn `#1c2945`
- `surface3` = well `#0a1224`
- `dialog` `#0f2a4a`
- `line` `#24314f`, `lineStrong` `#324468`
- `ink` `#e2e8f0`, `dim` `#94a3b8`
- `acc` `#38bdf8`, `onAcc` `#04121f`
- `ok` `#4ade80`, `warn` `#f59e0b`, `danger` `#ef4444`, `dangerBg` `#7f1d1d`

Rule: CSS uses only `var(--…)`. Hex values appear only in `ui.json`, and the `:root` fallback stays as the copy for first paint. `scripts/check-data-docs.mjs` can check that the two copies agree.

**Spacing.** 4 / 8 / 12 / 16 px. Use 6 and 10 only where the physical layout needs them, and say so in a comment.

**Type.**
- 12 px is the minimum for text a user must read: labels, hints, the chip keys.
- 13 px for buttons and body. 14 px for dialog titles. 18 px for the DRO.
- Numbers use JetBrains Mono, tabular.
- Replace the 9 px chip key with 11 px. Allow it to wrap rather than shrink.

**Elevation.**
- E0: none.
- E1: 1px `line` border (the default for panels).
- E2: `0 8px 24px #0008`, for the dialog and toast.
- Physical keys keep their own shadow stack. It is part of the look, not a token.

**Motion.**
- `--t: .18s`, ease `cubic-bezier(.2,0,0,1)`.
- Keep the global reduced-motion rule. Under reduced motion the toast should appear with no fade.
- The wheel's movement is direct manipulation, not an animation. Keep it under reduced motion.

**Touch targets.**
- Primary actions: 48 px minimum (Android's 48 dp rule).
- Dense physical-replica controls (the control screen): 44 px minimum with at least 8 px between them, where the height budget allows. 40 px is the floor. WCAG 2.5.8 requires 24 px, so 40 px passes AA.
- The existing overrides (`#panel-grid` min 40 px, `.dpad .key` min 40 px) are the ones to move first.

## 2. Top bar, menu, toasts, confirm dialogs

### 2a. Top bar

**Current.** Height 48 px (`--ui-h`). Items in order: brand badge (hidden in portrait), order name (ellipsis, 2 lines), score, cash, menu button (48 px). In portrait only the order name, score, cash and menu remain.

**Patterns from references.** Shapr3D's home page describes a minimal, adaptive interface that shows tools when the workflow needs them. This suggests keeping the bar to status plus one menu entry (already the case). **Inferred** for the other two: a single menu entry and status-only bar is a common mobile pattern.

**Trade-offs.**
- At 375 px, the order name gets about 130 px after score, cash and the menu. A five-digit cash value would push it narrower still.
- Showing the score and cash with a label on phones costs space. The current abbreviation (`$` sign, bare number) is compact but unlabelled. Keep it, with a `title`/`aria-label` on the group.

**Gaps.**
- Empty state: `#order` is blank before an order is picked. Spec: show `No order. Open Menu to pick one.` in dim text.
- Loading: the full-screen `#loading` overlay covers the bar. Keep it. Add `aria-busy` to the root.
- Error: `#fatal` is the start-up error (role=alert, `top:30%`). Keep it. Add a one-line "how to fix" hint, since the message already names the file and field.

**Spec.**
- Bar: 48 px high, `surface1`, bottom border `line`. Score and cash as one group with `aria-label="Score and cash"`.
- Order name: 2-line clamp with `-webkit-line-clamp: 2`, not single-line ellipsis, once the brand is hidden.
- Menu button: 48×48, `aria-haspopup="dialog"`, `aria-expanded` (already set).

### 2b. Menu (`<dialog id="menu">`)

**Current.** Native `<dialog>` with `showModal()`. Gets Escape, focus trap and backdrop. 11 action buttons in a two-column grid (52 px minimum). Then a Graphics fieldset: a Low/Medium/High segment and five 40 px toggles. Then a note on keyboard jogging.

**Patterns.** Shapr3D: adaptive, context-revealed tools (see above). **Inferred** for grouping: long mixed lists work better in labelled sections.

**Trade-offs.**
- Grouping (Workshop / View / Output / Graphics) makes the list easier to scan but makes the dialog taller. At 375×667 the dialog is capped at `100dvh − 24px`, so it scrolls.
- Two-column grid is compact but makes the long label "Free stock (any size, SVG)" wrap unevenly.
- Toggles use `aria-pressed`. A switch with `role="switch"` and `aria-checked` reads better for on/off, but changes the markup.

**Gaps.**
- Focus on open: native dialog focuses the first focusable (the close button). Spec: focus the first action instead.
- Return focus: the browser returns focus to the menu button on close in most cases. Check it on Android Chrome; I could not test it.
- Empty/disabled: items that cannot run (for example Next order with no order) are not disabled. Spec: use `disabled` plus a reason in the note.

**Spec.**
- Sections with `<h2>` labels: **Workshop** (Chuck, Next order, Free stock, Reset stock), **View** (Blueprint, Zoom top view, Mesh, Top view), **Output** (Export part), **Settings** (Sound, Work lamp, Graphics).
- Grid stays two columns. Min height 48 px.
- Toggles become `role="switch"` with `aria-checked`. Keep the on/off style.
- Escape closes. Initial focus goes to the first action in the first section.

### 2c. Toasts (`#toast`)

**Current.** One element, `position:fixed; top:56px`, centred, 3.2 s (`data.ui.toast.ms`), fade in and out, `pointer-events:none`, `role="status"`. Repeats of the same text are not re-announced. The LCD also shows the toast text in place of its body while it is up (`js/panel.js`). Messages cover crashes, refused actions and export results. There are no severity levels.

**Patterns.** **Inferred:** mobile apps usually put transient messages near the bottom or top with a left accent and an optional action. The left accent is already here.

**Trade-offs.**
- At `top:56px` the toast sits over the top-right of the view, where the top-view screen (`#topbox`, `top:8px`) is. A long message can hide the top view for 3 s.
- Bottom placement would clash with the panel tabs and the LCD. Top is the right place; the question is the overlap, not the edge.
- `pointer-events:none` means the user cannot dismiss it. That is fine for 3 s messages. It is not fine for errors that need reading.

**Gaps.**
- No severity: a crash and "Saved file" look the same.
- No `aria-live` politeness setting. `role="status"` is polite by default, which suits most messages.
- Reduced motion: the fade still runs (it is set by `--t`, and the global rule removes transitions, so this is fine in practice). Confirm it.

**Spec.**
- Kinds: `info` (accent, 3.2 s), `ok` (green accent, 3.2 s), `warn` (amber, 4.5 s), `error` (danger, 6 s).
- Each message is at most two lines. Keep the text short.
- Tap to dismiss: switch `pointer-events` back on for the toast only. Tap clears it.
- Pause the timer while the user is holding the toast.
- Keep the `role="status"` announcement. Add the kind as a visually hidden prefix for errors ("Error: ...").
- Position: `top: calc(var(--ui-h) + 8px)` and horizontal centring as now. See structural question 2.

### 2d. Confirm dialog (`#confirm`)

**Current.** `ask(message, okLabel, noLabel)` in `js/ui.js`. Native dialog with the message, then Cancel (`value=no`) and OK (`primary`, `value=yes`). Escape resolves `null`. A `button.danger` class exists in CSS but the confirm dialog does not use it. The dialog is 360 px wide and each button is 96 px minimum width, 48 px high.

**Patterns.** **Inferred:** destructive confirms place the safe action on the left or as default focus, and style the destructive one in red.

**Trade-offs.**
- Cancel is first in the DOM, so `showModal()` focuses it. That is the safe default for destructive actions. Keep it.
- Escape returns `null`, which callers treat as "no" in practice. Check the callers do not treat `null` differently.

**Gaps.**
- Destructive styling is not used, and the caller is not told which actions are destructive.
- No specific text per action: the message is passed in, so each caller must write it.

**Spec.**
- `ask(message, okLabel, noLabel, { destructive })`. When `destructive`, the OK button gets `class="danger"`.
- Default focus: Cancel (keep).
- Buttons: 48 px high, OK on the right, Cancel on the left.
- Escape and backdrop click cancel.
- Message: one sentence saying what is lost ("Reset stock clears this order's cuts. Pay is not refunded.") — check the actual consequence in the code before using this wording.
- Which actions confirm: this is a question, not part of the spec. Candidates: Reset stock, Submit part, Free stock while a part is in the chuck. Confirm this list against `js/app/*.js` before coding.

## 3. Control screen (the panel tab)

Layout as in the code: 24×6 LCD beside a 46 px wide wheel, then a grid with the Z/Ø/MENU switch, the step switch, TOOL, FEED, RPM−/STOP/RPM+, COOL, RESET, and the d-pad with BACK, SUBMIT and OK.

### 3a. LCD (`#lcd`, `js/panel.js`)

**Current.** 24 columns × 6 rows of 5×7 glyphs (6×9 dot cells). Row 0 is the title, rows 1–4 the body, row 5 the hint. Drawn on a canvas at `dotPx = 2`, so 145×56 dots become 290×112 CSS px, plus a 3 px border. Colours come from `ui.json` `lcd`. Unlit dots are drawn once and reused. Screens: menu, settings, feed, jog, guide, and the Z/Ø readout. Toasts take over the body. `aria-label` is rewritten with the full text on each change.

**Patterns.** **Inferred** for reference machines: a fixed-cell dot-matrix panel with a title row and a soft-key hint row is a common industrial pattern. Keep it: you asked for it, and it reads well (14.7:1).

**Trade-offs.**
- 290 px wide is about 70% of a 412 px phone. Going larger pushes the wheel and grid off the screen at 375 px. Keep `dotPx 2`.
- Text on the LCD cannot be resized by the user (canvas). That is a real limit, not a bug to fix now. The same text is available in the `aria-label`, and the settings sheets are HTML.

**Gaps.**
- Empty state: no stock in the chuck. Spec: the menu shows `NO STOCK` in title and `CHUCK STOCK FIRST` as the first body line. The current code has no such line; this is new.
- Loading: `LOADING` title while the level loads. The overlay covers the screen, so this is optional.
- Error: a fatal load error does not reach the LCD. Spec: none beyond `#fatal`.
- Screen reader: the canvas `aria-label` changes on every update (up to every frame during jog), and the canvas is not live. Spec: keep the label in sync but do not make it `aria-live`. Announce changes through the toast or a visually hidden `aria-live` node that updates on screen change only (not on every value).
- Focus: the canvas is not focusable. The wheel is. Keep it that way.

**Spec.** Keep the 24×6 grid, colours and dot size. Add the empty-state line. Make the screen-change announcement, not per-frame, via a hidden `aria-live="polite"` node set only when `screen` changes.

### 3b. Wheel (`#wheel`)

**Current.** `role="slider"`, `tabindex="0"`, 46 px wide, at least 110 px tall, pointer-event drag with 16 px per notch, wheel-event scroll, arrow keys. Its `aria-valuenow` is fixed at 0 and only `aria-valuetext` changes.

**Patterns.** Direct drag control with visual ridges that follow the finger. Keep it, as you asked. **Inferred:** haptic tick per notch is common (`navigator.vibrate(4)` already does this where supported; iOS Safari does not vibrate).

**Trade-offs.**
- A 46 px width is narrower than the 48 px rule. It is a physical look, so it is an exception. Its 110 px height and full-height grab area keep it usable. Note this as the one intentional exception.

**Gaps.**
- `aria-valuenow` never changes. Screen readers then read a constant value. Spec: keep `aria-valuenow` in step with the notch count for the current axis (or set `aria-valuetext` only and remove `aria-valuenow` with `role="adjustable"`). Pick one and test it.
- Reduced motion: no animation. The ridge scroll is direct feedback. Keep.
- Focus: `:focus-visible` outline applies (`style.css` global rule). Check it is visible on the dark ridges.

**Spec.** Keep the physical wheel. Fix the ARIA value (set `aria-valuenow` to a notch count per axis). Keep the 16 px notch. Keep the haptic tick.

### 3c. Switches (Z / Ø / MENU, and the step row)

**Current.** Z, Ø, MENU are three `aria-pressed` buttons in one 3-column well (40 px). The step row is four buttons (0.01, 0.1, 1, 10). Both mirror the Cut-tab controls.

**Gaps.** The 40 px height is below the 44 px preferred size, and the labels are 12–13 px. The step switch and axis switch sit in one visual row with no separator.

**Spec.** Height 44 px. Keep the labels. Add a 1 px gap between the axis well and the step well. Keep `aria-pressed` (both are toggle groups, so `role="group"` is right).

### 3d. Direction pad (`.dpad`)

**Current.** Three by three grid. BACK (top-left), UP, LEFT, OK, RIGHT, DOWN, SUBMIT (bottom-right). Keys are 40 px minimum, with 9–11 px labels. The keys use physical shadows and sink on press (`translateY(2px)`).

**Patterns.** Physical-replica controls: keep the sink-on-press feedback, which is the key metaphor. **Inferred:** a visible pressed state is needed for touch because there is no hover.

**Trade-offs.**
- 44 px keys add about 12 px to the panel height. Estimate, not measured: the panel is about 374 px tall at 375×667 and the portrait cap is 427 px, so 44 px fits. Measure before committing.

**Gaps.**
- Touch: `touch-action: manipulation` is set; a press uses `:active`. Hold-to-repeat for arrows is not implemented. Spec: optional, for UP/DOWN in menus only.
- Keyboard: arrows drive it while the panel tab is showing; WASD also jogs (menu note). The BACK and OK keys have no keyboard shortcut listed. Spec: list `Esc` = BACK and `Enter` = OK in the menu note.
- Labels: BACK, OK and SUBMIT are text in 9–11 px type. Spec: 11 px minimum.

**Spec.** Keys 44 px minimum, 4 px gap, labels 11 px. Keep the sink-on-press. Add `Esc` and `Enter` to the menu note. Keep the BACK top-left and SUBMIT bottom-right arrangement.

## Structural layout changes (need yes/no)

1. **Control screen targets 40 → 44 px.** Adds about 12 px to the panel height (estimate). Keeps the same layout. Yes/no?
2. **Toast moves below the header but off the top-view corner.** Either shift it left of the top view, or move it to the bottom of the view above the panel. Changes where messages appear. Yes/no, and which option?
3. **Menu grouped into sections (Workshop / View / Output / Settings).** Changes the dialog's order and makes it taller. Yes/no?
4. **Toggles in the menu become switches (`role="switch"`).** Markup change, no visual change. Probably yes; confirm.

Not structural, and not asked: the LCD size, the wheel and the d-pad arrangement all stay as they are.

## Not done

- No browser screenshots or measurements. Panel heights and the 44 px estimate are from CSS reasoning.
- Apple HIG, Bambu Handy and Procreate patterns are not used, because I could not read those pages.
- `footer` rules exist in `style.css` (lines 106–109), but I did not confirm a `<footer>` element in `index.html`. Check before removing the rule.
- Focus return after the menu closes is untested on a real device.
