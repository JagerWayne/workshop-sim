# Precision Shop 3D

A browser CNC simulator with one lathe and one mill. Turn or mill the stock to match the order's blueprint, then submit the part for a score.

Single file: `cnc_lathe_simulator.html` (Three.js, ES modules).

## Run

- Serve the folder: `python -m http.server`, then open `http://localhost:8000/cnc_lathe_simulator.html`.
- Or open the file directly in a browser.
- Internet is required: Three.js loads from the jsDelivr CDN and fonts from Google Fonts.

Add `?test` to the URL to run the self-check. It turns each lathe order to its profile, replays each mill preset (step and run modes), and checks that untouched stock and deliberately unfinished parts fail. The result goes to the console and the page title (`SELF-TEST PASS` / `SELF-TEST FAIL`).

## Controls

- **Lathe:** choose ROUGHING, FINISHING or GROOVING. Use the RPM slider. Jog with the on-screen buttons, arrow keys or WASD. Hold Shift for fine jog. Z is along the bar, R is the radius.
- **Mill:** build a program from the chips (G00, G01, G02, G03, M03, M05, T1, T2, T3) and the X/Y/Z/R steppers, then press **+ Add block**. **Load preset** fills in the order's solution. **Step** runs one block; **Run** / **Pause** runs the program. Click a block in the list to delete it. Editing the program restarts from fresh stock.
- **Top bar:** **Blueprint** shows the target drawing, **Mesh** toggles the ghost target, **Next Order** cycles orders.
- **Footer:** **Reset Stock** resets the workpiece; **Submit Part** scores it.
- **Camera:** drag to orbit, scroll to zoom.

## The four orders

| Order | Machine | Tolerance (mm) | Payout |
|---|---|---|---|
| Stepped Drive Shaft | Lathe | ±0.08 | $250 |
| Square Pocket | Mill (T3) | ±0.02 | $300 |
| Grooved Pulley Blank | Lathe | ±0.035 | $350 |
| Gasket Channel | Mill (T2) | ±0.02 | $400 |

## Scoring

- The part is compared to the target height/radius at every sample. `avgErr` is the mean absolute error.
- Pass if `avgErr` is within the order's tolerance.
- Accuracy = `(1 - avgErr / scale) × 100`, clamped to 0–100. Scale is 1 for the lathe and 0.8 for the mill.
- Payout = order payout × accuracy / 100, rounded.
- Each order pays once. Passing again shows "already paid" and adds nothing.

## Known limits

- G02 and G03 are cut as straight lines, not arcs.
- R is stored in the program but ignored.
- Mill lines run at the chosen Z depth; there is no tool-length or feed model.
