// WebAudio sound effects for the lathe/mill simulator. No files, no libraries.
export function createAudio() {
  let ctx = null, master, hum, humGain, noiseBuf, muted = false, lastRpm = -1, lastCut = 0, lastCrash = 0;
  const hidden = () => typeof document !== 'undefined' && document.hidden;
  const live = () => !!ctx && !muted && !hidden();
  const level = () => (muted || hidden() ? 0 : 0.5);
  // cancel first so per-frame calls do not pile up automation events
  const ramp = (p, v, tc = 0.05) => { const t = ctx.currentTime; p.cancelScheduledValues(t); p.setTargetAtTime(v, t, tc); };
  const guard = (fn) => { try { fn(); } catch (e) { /* audio is optional */ } };
  const burst = (freq, q, dur, vol) => {
    const t = ctx.currentTime, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master); src.start(t); src.stop(t + dur);
  };

  function build() {
    master = ctx.createGain(); master.gain.value = level(); master.connect(ctx.destination);
    hum = ctx.createOscillator(); hum.type = 'sawtooth'; hum.frequency.value = 40;
    const lp = ctx.createBiquadFilter(); lp.frequency.value = 400;
    humGain = ctx.createGain(); humGain.gain.value = 0;
    hum.connect(lp).connect(humGain).connect(master); hum.start();
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => guard(() => ramp(master.gain, level(), 0.02)));
  }

  function unlock() {
    guard(() => {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!ctx && AC) { ctx = new AC(); build(); }
      if (ctx && ctx.state === 'suspended') ctx.resume();
    });
  }

  function setSpindle(rpm) {
    guard(() => {
      const r = Math.min(2000, Math.max(0, Number(rpm) || 0));
      if (!ctx || r === lastRpm) return;
      lastRpm = r;
      ramp(hum.frequency, 40 + (r / 2000) * 160);
      ramp(humGain.gain, r > 0 ? 0.04 : 0); // the master gain handles mute and hidden tabs
    });
  }

  function cut() {
    guard(() => {
      const t = performance.now();
      if (!live() || t - lastCut < 60) return;
      lastCut = t; burst(1800 + Math.random() * 800, 2, 0.06, 0.08);
    });
  }

  function crash() {
    guard(() => {
      const t = performance.now();
      if (!live() || t - lastCrash < 400) return;
      lastCrash = t; burst(300, 0.7, 0.35, 0.3);
      const o = ctx.createOscillator(), g = ctx.createGain(), n = ctx.currentTime;
      o.type = 'square'; o.frequency.setValueAtTime(160, n); o.frequency.exponentialRampToValueAtTime(40, n + 0.25);
      g.gain.setValueAtTime(0.1, n); g.gain.exponentialRampToValueAtTime(0.0001, n + 0.25); o.connect(g).connect(master); o.start(n); o.stop(n + 0.25);
    });
  }

  function setMuted(m) { muted = !!m; guard(() => { if (master) ramp(master.gain, level(), 0.02); }); }

  return { unlock, setSpindle, cut, crash, setMuted };
}
