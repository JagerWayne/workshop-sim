// The on/off buttons of the menu and the top bar: wireframe, sound, work lamp, top view and its zoom.
import { lamp } from '../scene.js';
import { $, setPressed } from './dom.js';

export function installMenu(app) {
  const { s } = app;
  $('#zoom-btn').onclick = () => app.topView.zoom();
  $('#menu-reset').onclick = () => $('#reset').click(); // the menu's copy of the footer's Reset Stock (same confirm)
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
}
