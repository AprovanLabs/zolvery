// Single-game layout: one header over a fixed panel. Every format shares the frame and the
// transitions, so videos differ by their game. Cuts push, text rolls, and nothing fades.
LAYOUTS.single = () => {
root.classList.add('f-' + S.format);
if (S.on) root.classList.add('on-' + S.on);
const PUSH = 0.42, LEAD = 0.14; // a cut starts just before its beat
const whip = (x) => { x = clamp(x); return x < .5 ? 16 * x ** 5 : 1 - (-2 * x + 2) ** 5 / 2; };

/** Largest size at which every headline fits in two lines. Returns their height. */
function fitHeads(hs, size, min) {
  const over = (h) => h.offsetHeight > size * 1.04 * 2 + 4;
  for (; size > min; size -= 2) {
    hs.forEach((h) => (h.style.fontSize = size + 'px'));
    if (!hs.some(over)) break;
  }
  hs.forEach((h) => { h.style.fontSize = size + 'px'; if (over(h)) issues.push(`headline "${h.textContent}" runs past two lines`); });
  return Math.max(...hs.map((h) => h.offsetHeight));
}

  const F = S.format;
  const main = el('div', 'main'); root.append(main);

  const top = el('div', 'top', '', { left: SAFE.left, width: SAFE.right - SAFE.left, alignItems: 'center', textAlign: 'center', gap: 22 });
  const name = label(S, 42); name.dataset.safe = 1;
  const heads = el('div', 'heads');
  const hs = S.heads.map((h) => { const e = txt('h1', '', h.txt); e.dataset.safe = 1; heads.append(e); return { ...h, e }; });
  top.append(name, heads); main.append(top);
  for (let k = 42; name.offsetWidth > 900 && k > 30; k -= 2) name.style.fontSize = k + 'px';
  const hh = fitHeads(hs.map((h) => h.e), 90, 64);
  heads.style.height = hh + 'px';

  // Board panel, sized to the tallest shot. The whole stack is centered.
  // A watch or tablet stands on the page without a panel, and cuts slide across its screen.
  const kind = CASES[S.on] ? S.on : null, staged = !!S.scene;
  const slotH = 120, gap = kind ? 30 : 24, pad = 20, topH = top.offsetHeight, W = 1000;
  const room = SAFE.bottom - SAFE.top - topH - slotH - 2 * gap;
  const sizes = S.shots.map((s) => (staged ? { w: W, h: room } : kind ? caseSize(kind, shape(s), CASES[kind].most, room - 8) : fit(s, W - 2 * pad, room - 2 * pad)));
  const ph = kind ? sizes[0].h : Math.min(room, Math.max(560, Math.max(...sizes.map((z) => z.h)) + 2 * pad));
  const pw = kind ? sizes[0].w : Math.min(W, Math.max(760, Math.max(...sizes.map((z) => z.w)) + 2 * pad));
  const y0 = SAFE.top + (room - ph) / 2;
  top.style.top = y0 + 'px';
  const P = { x: (1080 - pw) / 2, y: y0 + topH + gap, w: pw, h: ph };
  // Devices stand on a stage that runs off the sides and the bottom of the page, under the caption.
  const panel = main.appendChild(el('div', 'panel', '', staged ? { left: 0, top: P.y, width: 1080, height: 1920 - P.y } : { left: P.x, top: P.y, width: P.w, height: P.h }));

  // Consecutive shots without a cut move together.
  const groups = [];
  for (const s of S.shots) { if (!groups.length || s.cut) groups.push({ t0: s.t0, shots: [] }); groups.at(-1).shots.push(s); groups.at(-1).t1 = s.t0 + s.dur; }
  if (kind) root.classList.add('cased');
  const device = kind ? cased(kind, panel, S.shots, { x: 0, y: 0, ...sizes[0] }) : null;
  const scene = staged ? devices(panel, S.scene, 1080, P.h + 10) : null;
  if (scene) groups.length = 0;
  for (const g of groups) {
    if (device) {
      g.e = device.screen.appendChild(el('div', 'scene'));
      g.items = g.shots.map((s) => { const b = device.items[S.shots.indexOf(s)]; g.e.append(b.card); return { s, b }; });
      continue;
    }
    g.e = panel.appendChild(el('div', 'scene'));
    g.items = g.shots.map((s) => {
      const z = fit(s, P.w - 2 * pad, P.h - 2 * pad), share = (z.w * z.h) / ((W - 2 * pad) * (room - 2 * pad));
      if (share < 0.45 && !s.think) issues.push(`part ${s.part}: the board fills ${Math.round(share * 100)}% of the space; crop it closer to square`);
      return { s, b: centered(g.e, s, P.w, P.h, pad, { radius: 22 }) };
    });
  }

  // Caption slot, kept clear of the button rail.
  const sx = 1080 - SAFE.rail, sw = 2 * SAFE.rail - 1080;
  const slot = main.appendChild(el('div', 'slot', '', { left: sx, width: sw, top: P.y + P.h + gap, height: slotH }));
  const items = [];
  for (const c of S.caps) {
    const e = txt('div', 'line', c.txt, { maxWidth: sw }); e.dataset.safe = 1; slot.append(e);
    let size = 46; while (e.offsetHeight > 110 && size > 40) e.style.fontSize = (size -= 2) + 'px';
    if (e.offsetHeight > 110) e.style.padding = '12px 32px';
    if (e.offsetHeight > slotH) issues.push(`caption "${c.txt}" is too long`);
    items.push({ t: c.t, end: c.end, e });
  }
  const thinks = S.shots.filter((s) => s.think).map((s) => {
    const e = el('div', 'think', `<div class="n"><svg viewBox="0 0 112 112"><circle cx=56 cy=56 r=50 fill=none stroke="#e4e4e9" stroke-width=10 /><circle class=arc cx=56 cy=56 r=50 fill=none stroke="#3059d4" stroke-width=10 stroke-linecap=round pathLength=1 stroke-dasharray="1 1"/></svg><span></span></div><div class="say"></div>`);
    e.dataset.safe = 1; e.querySelector('.say').textContent = s.say || '';
    slot.append(e);
    items.push({ t: s.t0, end: s.t0 + s.think, e });
    return { s, n: e.querySelector('span'), arc: e.querySelector('.arc') };
  });

  const endNode = root.appendChild(el('div', 'scene'));
  const end = endcard(S.end, endNode);

  /** Rolls an element up through a mask, pushing out the one before it. */
  const roll = (it, t, dist) => {
    const u = (at) => out5((t - at + 0.1) / 0.45);
    const a = it.t === 0 ? 1 : u(it.t), q = it.end >= S.body - 0.01 ? 0 : u(it.end);
    it.e.style.visibility = a > 0 && q < 1 ? 'visible' : 'hidden';
    it.e.style.transform = `translateY(${(1 - a - q) * dist}px)`;
  };

  return (t) => {
    // The whole page pushes up and the end card follows it in.
    const leave = whip((t - S.body + 0.22) / 0.5);
    main.style.display = leave >= 1 ? 'none' : 'block';
    if (leave < 1) {
      main.style.transform = `translateY(${-leave * (staged ? 1920 : 1500)}px)`;
      hs.forEach((h) => roll(h, t, hh + 30));
      groups.forEach((g, k) => {
        const lastG = k === groups.length - 1;
        const i = k === 0 ? 1 : whip((t - g.t0 + LEAD) / PUSH), o = lastG ? 0 : whip((t - g.t1 + LEAD) / PUSH);
        const vis = i > 0 && o < 1;
        g.e.style.display = vis ? 'block' : 'none';
        if (!vis) return;
        const speed = Math.sin(Math.PI * (i < 1 ? i : o));
        g.e.style.transform = device ? `translateX(${(1 - i - o) * device.sw}px)` : `translateX(${(1 - i - o) * (P.w + 20)}px) scale(${1 - 0.08 * speed})`;
        let cur = g.items[0];
        for (const it of g.items) if (t >= it.s.t0) cur = it;
        for (const it of g.items) it.b.card.style.display = it === cur ? 'block' : 'none';
        cur.b.draw(Math.min(t - cur.s.t0, cur.s.dur));
        // A slow push-in, and a small bump when a play-along answer starts.
        const bump = F === 'playalong' && !cur.s.think ? 0.025 * (1 - out5((t - cur.s.t0) / 0.5)) : 0;
        if (device) { if (i >= 0.5 && o < 0.5) device.turn(cur.s, t - cur.s.t0); return; }
        cur.b.card.style.transform = `scale(${0.985 + 0.025 * clamp((t - g.t0) / (g.t1 - g.t0)) + bump})`;
      });
      if (scene) {
        let cur = S.shots[0];
        for (const s of S.shots) if (t >= s.t0) cur = s;
        scene(frameAt(cur, Math.max(0, Math.min(t - cur.t0, cur.dur))));
      }
      if (device) {
        // The case leans a little into each cut.
        let lean = 0;
        for (const g of groups.slice(1)) lean = Math.max(lean, Math.sin(Math.PI * clamp((t - g.t0 + LEAD) / PUSH)));
        if (!device.hold) { device.card.style.transform = `scale(${0.99 + 0.02 * clamp(t / S.body) - 0.03 * lean})`; }
        else {
          // A tablet arrives at an angle and sways gently from one part to the next.
          const arrive = 1 - out(t / 1.4), sway = Math.sin((t / 12) * Math.PI * 2);
          device.hold({ turn: -16 * arrive + 5 * sway - 6 * lean, tilt: 8 * arrive + 2.5, roll: -2.5 * arrive, scale: 0.965 + 0.02 * clamp(t / S.body) - 0.05 * arrive - 0.03 * lean });
        }
      }
      items.forEach((c) => roll(c, t, slotH + 30));
      thinks.forEach(({ s, n, arc }) => {
        const lt = Math.max(0, t - s.t0), k = s.think, idx = Math.min(k - 1, Math.floor(lt));
        n.textContent = k - idx;
        n.style.transform = `scale(${1 + 0.25 * (1 - out((lt - idx) / 0.3))})`;
        arc.style.strokeDashoffset = clamp(lt / k);
      });
    }
    endNode.style.display = leave <= 0 ? 'none' : 'block';
    if (leave > 0) { endNode.style.transform = `translateY(${(1 - leave) * 700}px)`; end(t - S.body); }
  };
};
