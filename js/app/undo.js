// Undo and the saved part. One undo step per user action: a jog press or hold, a hand-tool or sanding stroke, a power feed,
// a thread cycle, a lever pull, a panel offset or index change. The step is the state before the action's first change,
// and it is dropped if nothing changed. The part (js/partstore.js) is written after actions and when the page is hidden;
// it is cleared when the part ends. Nothing here runs in ?test: the self-test never reads or writes the real save.
import { DZ } from '../config.js';
import { createHistory, sameSnapshot } from '../history.js';
import { savePart, loadPart, clearPart } from '../partstore.js';
import { ask } from '../ui.js';
import { materialOf, materialIds } from '../realism.js';
import { $ } from './dom.js';

const SAVE_DELAY = 1500; // ms after the last change before the part is written
// heat cools while nothing moves: it is not a change of the part (it would make empty steps)
const withoutHeat = snap => ({ ...snap, heat: 0 });

export function installUndo(app) {
  const { lathe, s, testing } = app;
  const history = createHistory();
  let open = null;       // { snap, crashes }: the state before the action now under way
  let handDown = false;  // a finger, the mouse or an arrow key is moving the hand tool
  let dirty = false, timer = 0;
  let holds = 0;         // wheel drags in hand: each keeps its step open until it lets go (wheels.js)
  let offered = null;    // the saved part the Continue button restores
  let saved = false;     // a part is kept on this device

  const refresh = () => { const on = history.size > 0; document.querySelectorAll('[data-undo]').forEach(b => { b.disabled = !on; }); };
  // the engine is moving: a held jog, a hand stroke, a feed, a thread cycle or the lever
  const busy = () => app.held.size > 0 || holds > 0 || handDown || !!lathe.feed || !!lathe.cycle || app.lever.engaged;

  // the step is taken before the first change; a second call while the action runs keeps the first
  function begin() {
    if (open || !app.isLathe()) return;
    open = { snap: lathe.snapshot(), crashes: lathe.crashes };
  }
  // the action is over: keep its step if the part changed (heat aside); a crash alone is saved, not stepped
  function end() {
    if (!open) return;
    const { snap, crashes } = open;
    open = null;
    if (sameSnapshot(withoutHeat(snap), withoutHeat(lathe.snapshot()))) {
      if (lathe.crashes !== crashes) requestSave();
      return;
    }
    history.push(snap);
    refresh();
    requestSave();
  }
  // a one-shot action (a jog step, a key tap): its own step
  function undoable(fn) {
    if (open) return fn();
    begin();
    try { return fn(); } finally { end(); }
  }
  // called every frame: the action ends when nothing moves the engine any more
  function tick() { if (open && !busy()) end(); }

  async function undo() {
    app.wheelsCancel?.(); // a coasting wheel stops first, or it would move the part again
    end();
    if (!app.isLathe() || s.empty || app.busyChucking()) return;
    if (!history.size) return refresh();
    if (lathe.offcut && !await ask('Undo the parting? The cut-off piece will be thrown away.', 'Undo', 'Cancel', { destructive: true })) return;
    if (!history.size) return refresh(); // the list may have changed while asking
    app.held.clear();
    app.lever.release();
    const step = history.pop(), centre = lathe.center;
    const ok = lathe.restore(step);
    if (lathe.center !== centre) app.rebuildMachine(); // the tailstock centre came back or went
    if (!ok) { history.clear(); app.toast('That step does not fit this stock any more. Undo history cleared.', 'warn'); }
    else app.toast('Undone: one step back.');
    app.syncControls();
    refresh();
    requestSave();
  }

  // the hand tool is moved by a pointer or an arrow key: busy until the pointer lifts or the key goes up. Capture
  // phase, so a handler that stops propagation (the hand pad's keys) cannot hide the key from here.
  const setHand = (on) => { handDown = on; };
  addEventListener('pointerdown', () => { if (s.handOn) setHand(true); }, true);
  addEventListener('pointerup', () => setHand(false), true);
  addEventListener('pointercancel', () => setHand(false), true);
  addEventListener('keydown', e => { if (s.handOn && /^Arrow|^Key[WASD]$/.test(e.code)) setHand(true); }, true);
  addEventListener('keyup', () => setHand(false), true);
  addEventListener('blur', () => setHand(false));
  // Ctrl+Z (Cmd+Z on a Mac) in the workshop; a text field or an open dialog keeps its own undo
  addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== 'KeyZ') return;
    if (e.target.closest?.('input, select, textarea, [contenteditable], dialog') || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    undo();
  });
  $('#cut-undo').onclick = undo;
  $('#hand-tab [data-act="undo"]').onclick = undo;
  // leaving the page: an action in hand is closed and the part is written now (not after the debounce)
  const leave = () => { end(); flush(); };
  addEventListener('pagehide', leave);
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });

  /* ---------- the saved part ---------- */
  function requestSave() { dirty = true; clearTimeout(timer); timer = setTimeout(flush, SAVE_DELAY); }
  // what is written: the part as cut, with the order (or the free stock) it belongs to and the crash count
  function record() {
    return {
      v: 1, kind: s.free ? 'free' : 'order', orderId: app.level().id, index: s.index, assisted: s.assisted,
      free: s.free ? structuredClone(s.free) : null, crashes: lathe.crashes, engine: lathe.snapshot(), savedAt: Date.now(),
    };
  }
  // drops the saved copy (the part ended, or nothing worth keeping is on the lathe)
  function dropSaved() {
    saved = false; offered = null; $('#start-continue').hidden = true;
    if (!testing) clearPart();
  }
  async function flush() {
    clearTimeout(timer); timer = 0;
    if (testing || !dirty) return;
    dirty = false;
    if (!app.isLathe() || s.empty || app.chuck.active) return; // not this part's business right now
    if (!s.free && !app.hasCut()) return dropSaved(); // back to an uncut order: nothing to keep
    if (lathe.model) return dropSaved(); // imported models and square bars are not kept (the stock note says so)
    saved = await savePart(record()) || saved;
  }
  // the part is finished or replaced: its step and its saved copy go
  function forgetPart() {
    open = null;
    history.clear(); refresh();
    dirty = false; clearTimeout(timer); timer = 0;
    dropSaved();
  }
  // a new part from the bare chuck replaces the saved one only with the player's say-so
  async function mayReplaceSaved() {
    return !saved || await ask('A part is kept on this device. Starting a new one throws it away. Continue?', 'Start new', 'Cancel', { destructive: true });
  }
  // start card: restores the saved part (the order, or the free stock with its shape and cut)
  async function continuePart() {
    const rec = offered;
    if (!rec) return;
    offered = null; $('#start-continue').hidden = true;
    if (rec.kind === 'free') {
      s.free = rec.free;
      lathe.setStock(rec.engine.len, rec.engine.r, { free: true, material: materialOf(rec.engine), faceplate: !!rec.engine.faceplate }); // stock first: the live bindings
      app.rebuildMachine();
    } else { s.index = rec.index; s.assisted = rec.assisted; }
    app.setEmpty(false);
    app.loadOrder(); // clears the history; the order's target is loaded here
    const centre = lathe.center;
    if (!lathe.restore(rec.engine)) { app.toast('That saved part does not fit this stock. It was discarded.', 'warn'); dropSaved(); return; }
    lathe.crashes = rec.crashes;
    if (lathe.center !== centre) app.rebuildMachine();
    app.syncControls();
    saved = true;
    refresh();
    app.toast(`Part restored${rec.kind === 'free' ? `: ${rec.free.name}` : ''}. Undo goes back from here.`);
  }
  $('#start-continue').onclick = continuePart;
  if (!testing) loadPart({ dz: DZ, orderIds: app.levels.map(l => l.id), materials: materialIds() }).then(rec => { offered = rec; saved = !!rec; $('#start-continue').hidden = !rec; });

  Object.assign(app, {
    beginUndo: begin, endUndo: end, holdUndo: d => { holds += d; }, undoable, undoTick: tick, undo, requestSave, forgetPart, mayReplaceSaved,
    clearUndo: () => { open = null; history.clear(); refresh(); },
  });
  refresh();
}
