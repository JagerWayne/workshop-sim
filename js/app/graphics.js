// Graphics quality: the Graphics section of the menu, the saved choice, and the automatic step-down (the governor).
// The presets themselves are data/graphics.json (see render/settings.js); this file applies them to the renderer.
import { renderer, frame, keyLight, rimLight } from '../scene.js';
import { setShadowSize } from '../render/shadows.js';
import { loadGraphics, saveGraphics, effective, createGovernor } from '../render/settings.js';
import { setSceneryLevel } from '../workshop.js';
import { $ } from './dom.js';

export function installGraphics(app) {
  const { s, testing, graphics, shop } = app;
  // The saved choice is the player's; liveLevel is what runs now (auto can step it down). ?test is always Low.
  s.gfx = testing ? { level: 'low', auto: false, fps: false, overrides: {} } : loadGraphics();
  s.liveLevel = s.gfx.level;
  app.governor = createGovernor(); // reads frame times for the auto step-down
  s.dprSeen = devicePixelRatio;

  function applyGraphics() {
    const cfg = effective(s.liveLevel, s.gfx.overrides);
    Object.assign(graphics, cfg); // the pipeline and the top view read this object
    graphics.volumetrics = false; // the work lamp is a tube now: no spot-cone shafts
    renderer.setPixelRatio(Math.min(devicePixelRatio, cfg.dpr));
    s.dprSeen = devicePixelRatio;
    frame();
    setShadowSize(keyLight, cfg.shadow);
    rimLight.visible = cfg.rim;
    setSceneryLevel(shop, cfg.scenery);
    app.governor.reset();
    paintGraphics();
  }
  function paintGraphics() {
    const on = (b, v) => { b.setAttribute('aria-pressed', v); b.classList.toggle('on', v); };
    document.querySelectorAll('[data-level]').forEach(b => on(b, b.dataset.level === s.gfx.level));
    document.querySelectorAll('[data-effect]').forEach(b => on(b, !!effective(s.liveLevel, s.gfx.overrides)[b.dataset.effect]));
    on($('#gfx-auto'), s.gfx.auto);
    on($('#gfx-fps'), s.gfx.fps);
  }
  function saveAndApply() {
    if (!testing) saveGraphics(s.gfx);
    applyGraphics();
  }
  document.querySelectorAll('[data-level]').forEach(b => b.onclick = () => {
    s.gfx = { ...s.gfx, level: b.dataset.level, auto: false, overrides: {} }; // a level picked by hand turns auto off
    s.liveLevel = s.gfx.level;
    saveAndApply();
  });
  $('#gfx-auto').onclick = () => {
    s.gfx = { ...s.gfx, auto: !s.gfx.auto };
    s.liveLevel = s.gfx.auto ? s.gfx.level : s.liveLevel;
    saveAndApply();
  };
  $('#gfx-fps').onclick = () => { s.gfx = { ...s.gfx, fps: !s.gfx.fps }; saveAndApply(); };
  document.querySelectorAll('[data-effect]').forEach(b => b.onclick = () => {
    const e = b.dataset.effect;
    s.gfx = { ...s.gfx, overrides: { ...s.gfx.overrides, [e]: !effective(s.liveLevel, s.gfx.overrides)[e] } };
    saveAndApply();
  });
  app.applyGraphics = applyGraphics;
  applyGraphics();
}
