// Virtual clock installed in every frame. Runs in real time until frozen,
// then advances only when the capture script steps it, so every captured
// frame is exactly one frame interval apart.
(() => {
  const W = window;
  const real = {
    st: W.setTimeout.bind(W), ct: W.clearTimeout.bind(W),
    raf: W.requestAnimationFrame.bind(W), caf: W.cancelAnimationFrame.bind(W),
    now: performance.now.bind(performance), date: Date.now,
  };
  const D = Date;
  const epoch = real.date() - real.now();
  let frozen = false, t = real.now(), id = 1;
  const timers = new Map();
  let rafs = new Map();
  const anims = new Map();
  const now = () => t;
  performance.now = now;
  class FakeDate extends D {
    constructor(...a) { if (a.length) super(...a); else super(epoch + t); }
    static now() { return Math.floor(epoch + t); }
  }
  W.Date = FakeDate;
  const add = (fn, ms, args, every) => {
    const i = id++;
    ms = Math.max(0, +ms || 0);
    timers.set(i, { fn, args, at: t + ms, every: every ? Math.max(1, ms) : 0 });
    return i;
  };
  W.setTimeout = (fn, ms, ...a) => add(fn, ms, a, false);
  W.setInterval = (fn, ms, ...a) => add(fn, ms, a, true);
  W.clearTimeout = W.clearInterval = (i) => timers.delete(i);
  W.requestAnimationFrame = (fn) => { const i = id++; rafs.set(i, fn); return i; };
  W.cancelAnimationFrame = (i) => rafs.delete(i);
  const safe = (f, ...a) => { try { typeof f === 'function' && f(...a); } catch (e) { console.error(e); } };
  const flush = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
  function fire(to) {
    for (let n = 0; n < 500; n++) {
      let best = null, bi = 0;
      for (const [i, x] of timers) if (x.at <= to && (!best || x.at < best.at)) { best = x; bi = i; }
      if (!best) break;
      if (best.at > t) t = best.at;
      if (best.every) best.at = t + best.every; else timers.delete(bi);
      safe(best.fn, ...best.args);
    }
    t = to;
  }
  function paint() {
    const list = [...rafs.values()]; rafs = new Map();
    for (const f of list) safe(f, t);
  }
  function grab() {
    for (const a of document.getAnimations()) {
      if (anims.has(a)) continue;
      const cur = a.currentTime || 0;
      a.pause();
      anims.set(a, { from: t - cur });
    }
  }
  function stepAnims() {
    grab();
    for (const [a, s] of anims) {
      if (a.playState === 'idle' || a.playState === 'finished') { anims.delete(a); continue; }
      const cur = t - s.from;
      const end = a.effect?.getComputedTiming().endTime ?? 0;
      if (cur >= end) { anims.delete(a); try { a.finish(); } catch {} }
      else a.currentTime = cur;
    }
  }
  const nativeAnimate = Element.prototype.animate;
  Element.prototype.animate = function (...a) {
    const r = nativeAnimate.apply(this, a);
    if (frozen) { r.pause(); r.currentTime = 0; anims.set(r, { from: t }); }
    return r;
  };
  let last = real.now();
  const loop = () => {
    const r = real.now();
    if (!frozen) { fire(t + Math.min(100, r - last)); paint(); }
    last = r;
    real.raf(loop);
  };
  real.raf(loop);
  W.__clock = {
    freeze() { frozen = true; grab(); },
    thaw() { frozen = false; for (const a of anims.keys()) try { a.play(); } catch {} anims.clear(); },
    now,
    // Runs one-second intervals once, so a counter can be filmed as a time-lapse.
    async tick() { for (const x of [...timers.values()]) if (x.every === 1000) safe(x.fn, ...x.args); await flush(); },
    async settle() { await flush(); await flush(); if (frozen) grab(); },
    async step(ms) {
      fire(t + ms);
      await flush();
      paint();
      await flush();
      fire(t);
      await flush();
      stepAnims();
      return t;
    },
    // Advance quickly without capturing.
    async skip(ms, by = 50) { for (let k = 0; k < ms; k += by) { fire(t + Math.min(by, ms - k)); paint(); await flush(); stepAnims(); } },
  };
})();
