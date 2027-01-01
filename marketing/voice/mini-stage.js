// Runs in the page of a mini take: shows each picture and moves pieces between them.
(() => {
  const root = document.getElementById('mini');
  const load = async (src) => { const i = new Image(); i.src = src; await i.decode(); return i; };
  const place = (e, r) => Object.assign(e.style, { position: 'absolute', left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px', maxWidth: 'none' });
  const full = { x: 0, y: 0, w: root.clientWidth, h: root.clientHeight };
  const ease = 'cubic-bezier(.3,.7,.2,1)';
  let base;

  async function show(src, fade = 0) {
    const i = await load(src);
    place(i, full);
    root.append(i);
    const old = base; base = i;
    if (old && fade) { i.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fade, easing: 'ease-out' }); setTimeout(() => old.remove(), fade); }
    else old?.remove();
  }

  /** One cut-out travelling along `pts` (centers), from size `k0` to 1. */
  function fly(f, i) {
    const end = f.pts.at(-1);
    place(i, { x: end[0] - f.w / 2, y: end[1] - f.h / 2, w: f.w, h: f.h });
    i.style.zIndex = f.z ?? 3;
    root.append(i);
    const at = (p, k = 1, r = 0) => `translate(${p[0] - end[0]}px,${p[1] - end[1]}px) rotate(${r}deg) scale(${k})`;
    let keys, easing = ease;
    if (f.kind === 'wait') keys = [{ opacity: 1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }];
    else if (f.kind === 'sink') { easing = 'cubic-bezier(.5,0,.8,.6)'; keys = [{ transform: at(f.pts[0]), opacity: 1 }, { transform: at([f.pts[0][0], f.pts[0][1] - 8], 1.12), opacity: 1, offset: 0.3 }, { transform: at(end, 0.2), opacity: 0.3 }]; }
    else if (f.kind === 'gone') keys = [{ transform: at(end), opacity: 1 }, { transform: at(end, 1.25), opacity: 1, offset: 0.3 }, { transform: at(end, 0.2, 25), opacity: 0 }];
    else if (f.kind === 'tumble') {
      const s = f.spin ?? 1;
      easing = 'ease-out';
      keys = [{ transform: at([end[0] + 12 * s, end[1] - 26], 1.25, 200 * s), opacity: 0 }, { opacity: 1, offset: 0.15 },
        { transform: at([end[0] - 3 * s, end[1] + 2], 0.92, -16 * s), offset: 0.6 }, { transform: at([end[0], end[1] - 8], 1.06, 7 * s), offset: 0.8 }, { transform: at(end), opacity: 1 }];
    } else if (f.kind === 'pop') keys = [{ transform: at(end, 0.5), opacity: 0 }, { transform: at(end, 1.3), opacity: 1, offset: 0.55 }, { transform: at(end), opacity: 1 }];
    else {
      const k0 = f.k0 ?? 1, lift = f.lift ?? 0.18, n = f.pts.length - 1, N = 24;
      easing = 'linear';
      keys = Array.from({ length: N + 1 }, (_, j) => {
        const u = j / N;
        // Hops keep an even pace; a single flight eases in and out.
        const v = f.hop ? u : u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
        const s = Math.min(n - 1, Math.floor(v * n)), w = v * n - s, [p, q] = [f.pts[s], f.pts[s + 1]];
        const up = Math.sin(Math.PI * (f.hop ? w : v)), e = f.hop ? w * w * (3 - 2 * w) : w;
        const pt = [p[0] + (q[0] - p[0]) * e, p[1] + (q[1] - p[1]) * e - (f.arc ?? 6) * up];
        return { transform: at(pt, (k0 + (1 - k0) * v) * (1 + lift * up), (f.tilt ?? 0) * (1 - v)), offset: u, opacity: f.fade ? Math.min(1, u * 4) : 1 };
      });
    }
    i.animate(keys, { duration: f.ms, delay: f.delay ?? 0, easing, fill: 'both' });
    if (!f.kind) i.animate([{ filter: 'drop-shadow(0 0 0 rgba(0,0,0,0))' }, { filter: 'drop-shadow(0 7px 5px rgba(24,24,27,.3))' }, { filter: 'drop-shadow(0 0 0 rgba(0,0,0,0))' }], { duration: f.ms, delay: f.delay ?? 0 });
  }

  // Markers share the neutral look of the voice highlights in compose/stage/voice.css.
  function burst(b) {
    const d = document.createElement('div'), delay = b.delay ?? 0;
    if (b.text) {
      d.textContent = b.text;
      Object.assign(d.style, { position: 'absolute', left: Math.max(8, b.x - 24) + 'px', top: b.y - 46 + 'px', zIndex: 5, opacity: 0, background: '#18181b', color: '#fff', boxShadow: '0 0 0 2px #fff, 0 0 10px 3px rgba(24,24,27,.45)', borderRadius: '999px', padding: '4px 13px', font: '750 22px/1.2 Inter', letterSpacing: '-.02em', whiteSpace: 'nowrap' });
      root.append(d);
      d.animate([{ transform: 'translateY(14px) scale(.4)', opacity: 0 }, { transform: 'translateY(-6px) scale(1.15)', opacity: 1, offset: 0.2 }, { transform: 'translateY(-4px) scale(1)', opacity: 1, offset: 0.3 }, { transform: 'translateY(-8px) scale(1)', opacity: 1, offset: 0.85 }, { transform: 'translateY(-16px) scale(.9)', opacity: 0 }], { duration: 1600, delay, easing: 'ease-out' });
      setTimeout(() => d.remove(), delay + 1620);
      return;
    }
    // The landing ripple.
    const side = Math.min(b.w, b.h), s = Math.max(0.7, Math.min(1.4, side / 44)), r = b.round ? side / 2 : Math.min(side * 0.2, 14);
    const grown = (g) => ({ left: b.x - g + 'px', top: b.y - g + 'px', width: b.w + 2 * g + 'px', height: b.h + 2 * g + 'px', borderRadius: r + g + 'px' });
    d.className = 'v-burst';
    d.style.setProperty('--s', s + 'px');
    Object.assign(d.style, grown(1.5), { display: 'block', zIndex: 1, opacity: 0 });
    root.append(d);
    d.animate([grown(1.5), grown(1.5 + 14 * s)], { duration: 500, delay, easing: 'cubic-bezier(.33,1,.68,1)' });
    d.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, delay });
    setTimeout(() => d.remove(), delay + 520);
  }

  window.mini = {
    show,
    /** Shows `under`, moves the cut-outs over it, then shows `over`. */
    async move({ under, over, flies, bursts = [], ms }) {
      const [a, b, ...sprites] = await Promise.all([under, over, ...flies.map((f) => f.src)].map(load));
      place(a, full); place(b, full);
      root.prepend(a); base?.remove(); base = a;
      flies.forEach((f, k) => fly(f, sprites[k]));
      bursts.forEach(burst);
      setTimeout(() => { root.prepend(b); base.remove(); base = b; sprites.forEach((s) => s.remove()); }, ms);
    },
  };
})();
