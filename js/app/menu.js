// The on/off buttons of the menu and the top bar: wireframe, sound, work lamp, top view and its zoom.
import { lamp } from '../scene.js';
import { setRealism, realismOn } from '../realism.js';
import { loadRealism, saveRealism } from '../storage.js';
import { $, setPressed } from './dom.js';

export function installMenu(app) {
  const { s } = app;
  $('#zoom-btn').onclick = () => app.topView.zoom();
  $('#menu-reset').onclick = () => $('#reset').click(); // the menu's copy of the footer's Reset Stock (same confirm)
  $('#menu-undo').onclick = () => $('#cut-undo').click(); // the menu's copy of the Cut tab's Undo
  $('#top-btn').onclick = e => {
    const box = $('#topscreen');
    box.hidden = !box.hidden;
    setPressed(e.currentTarget, !box.hidden);
  };
  $('#lamp-btn').onclick = e => {
    lamp.visible = !lamp.visible;
    s.machine.setLamp(lamp.visible);
    setPressed(e.currentTarget, lamp.visible);
  };
  setPressed($('#mesh-btn'), s.meshOn);
  $('#mesh-btn').onclick = e => { // the wireframe is shown on request
    s.meshOn = !s.meshOn;
    setPressed(e.currentTarget, s.meshOn);
  };
  $('#mute-btn').onclick = e => {
    s.muted = !s.muted;
    app.audio.setMuted(s.muted);
    setPressed(e.currentTarget, !s.muted);
  };
  // Realism: chatter, tool wear and feed finish on the bench lathe. Off unless the player turns it on; the self-test never reads it.
  const realism = $('#realism-btn');
  const showRealism = on => { setRealism(on); setPressed(realism, on); app.syncWear?.(); };
  showRealism(!app.testing && loadRealism());
  realism.onclick = () => { const on = !realismOn(); if (!app.testing) saveRealism(on); showRealism(on); };
}

// Phones play full screen. A browser only allows it from a touch, so the first tap asks, and so does the next one after
// Back or a file dialog drops out of it. Where it is not supported (iPhone Safari) nothing happens.
export function installFullscreen() {
  if (!matchMedia('(pointer: coarse)').matches || location.search.includes('test')) return;
  // on click, after the button's own handler: a file picker opened by the same tap must not be blocked
  addEventListener('click', () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
      ?.then(() => Math.min(screen.width, screen.height) < 500 && screen.orientation?.lock?.('portrait')) // phones only: tablets may turn
      .catch(() => {});
  });
}
