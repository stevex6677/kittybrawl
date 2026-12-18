// Injected before the game loads. Lets the recorder own the clock: rAF, timers, performance.now,
// CSS animations and Web Audio all advance exactly one video frame at a time.
(() => {
  const rt = {
    now: performance.now.bind(performance),
    raf: window.requestAnimationFrame.bind(window),
    st: window.setTimeout.bind(window),
    ct: window.clearTimeout.bind(window),
  };
  const V = (window.__VT = { on: false, now: 0, id: 1e7, rafs: new Map(), timers: new Map(), anims: new Map(), rt });
  Performance.prototype.now = function () { return V.on ? V.now : rt.now(); };
  window.requestAnimationFrame = (cb) => {
    const id = ++V.id;
    if (V.on) V.rafs.set(id, cb);
    else rt.raf((t) => (V.on ? V.rafs.set(id, cb) : cb(t)));
    return id;
  };
  window.cancelAnimationFrame = (id) => V.rafs.delete(id);
  window.setTimeout = (cb, ms = 0, ...a) => {
    if (!V.on || typeof cb !== 'function') return rt.st(cb, ms, ...a);
    const id = ++V.id;
    V.timers.set(id, { at: V.now + Math.max(0, ms), cb: () => cb(...a) });
    return id;
  };
  window.clearTimeout = (id) => { if (!V.timers.delete(id)) rt.ct(id); };
  V.enable = () => { V.now = rt.now(); V.on = true; };
  V.advance = (ms) => {
    V.now += ms;
    for (const [id, t] of [...V.timers]) if (t.at <= V.now) { V.timers.delete(id); t.cb(); }
    const cbs = [...V.rafs.values()];
    V.rafs.clear();
    for (const cb of cbs) cb(V.now);
  };
  V.syncAnimations = () => {
    for (const a of document.getAnimations()) {
      let s = V.anims.get(a);
      if (!s) { s = { t: V.now, base: Number(a.currentTime) || 0 }; V.anims.set(a, s); try { a.pause(); } catch {} }
      const end = a.effect?.getComputedTiming().endTime ?? Infinity;
      const ct = s.base + (V.now - s.t);
      try { if (ct >= end) { a.finish(); V.anims.delete(a); } else a.currentTime = ct; } catch {}
    }
  };
  // Real game mix, rendered in lockstep with the picture.
  const Off = window.OfflineAudioContext;
  V.audio = null;
  window.AudioContext = window.webkitAudioContext = function () {
    const ctx = new Off(2, Math.ceil(48000 * (window.__AUDIO_SECS || 60)), 48000);
    const suspend = ctx.suspend.bind(ctx), resume = ctx.resume.bind(ctx), start = ctx.startRendering.bind(ctx);
    Object.defineProperty(ctx, 'state', { get: () => 'running' });
    ctx.resume = () => Promise.resolve();
    ctx.suspend = () => Promise.resolve();
    ctx.close = () => Promise.resolve();
    V.audio = {
      ctx, done: null,
      async to(t) { const p = suspend(t); if (!this.done) this.done = start(); else await resume(); await p; },
      async finish() { if (!this.done) this.done = start(); else await resume(); return this.done; },
    };
    return ctx;
  };
})();
