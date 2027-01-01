// Single-game layout: one header over a fixed panel. Every format shares the frame and the
// transitions, so videos differ by their game. Cuts push, text rolls, and nothing fades.
// The 'voice' format carries several games in the same frame, with the voice pill in the caption slot.
LAYOUTS.single = () => {
root.classList.add('f-' + S.format);
const PUSH = S.format === 'voice' ? 0.56 : 0.42, LEAD = S.format === 'voice' ? 0.2 : 0.14; // a cut starts just before its beat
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

  const F = S.format, talk = F === 'voice', L = (talk && S.look) || {};
  if (L.bare) root.classList.add('bare');
  if (L.css) document.head.append(txt('style', '', L.css));
  const main = el('div', 'main'); root.append(main);

  const top = el('div', 'top', '', { left: SAFE.left, width: SAFE.right - SAFE.left, alignItems: 'center', textAlign: 'center', gap: talk ? 18 : 22 });
  const names = [], nameBox = talk ? el('div', 'names') : null;
  const name = talk ? nameBox : label(S, 42);
  if (talk) for (const s of S.shots) {
    const who = hasLabel(s) ? s : s.layers?.find(hasLabel) ?? {}, id = who.kicker ?? who.tag ?? who.slug, last = names.at(-1);
    if (last && last.id === id) { last.end = s.t0 + s.dur; continue; }
    const e = nameBox.appendChild(el('div')), n = id ? e.appendChild(label(who, 42)) : e;
    if (id) e.dataset.safe = 1;
    names.push({ id, t: s.t0, end: s.t0 + s.dur, e, n });
  } else name.dataset.safe = 1;
  const heads = el('div', 'heads');
  const hs = S.heads.map((h) => { const e = txt('h1', '', h.txt); e.dataset.safe = 1; heads.append(e); return { ...h, e }; });
  top.append(name, heads); main.append(top);
  for (const n of talk ? names.map((x) => x.n) : [name]) for (let k = 42; n.offsetWidth > 900 && k > 30; k -= 2) n.style.fontSize = k + 'px';
  const nh = talk ? Math.max(...names.map((x) => x.e.offsetHeight)) : 0;
  if (talk) nameBox.style.height = nh + 'px';
  const hh = fitHeads(hs.map((h) => h.e), L.size ?? 90, 64);
  heads.style.height = hh + 'px';

  // Board panel, sized to the tallest shot. The whole stack is centered.
  const sx = 1080 - SAFE.rail, sw = 2 * SAFE.rail - 1080;
  const slot = el('div', 'slot', '', { left: sx, width: sw });
  // The pill's strip is as tall as its tallest state, so the board never moves.
  if (talk) main.append(slot);
  const pill = talk ? voiceTrack(slot, S.shots, { x: -30, y: 6, w: sw + 60, h: 0, size: 44, align: 'top' }) : null;
  const slotH = talk ? L.slot ?? Math.max(140, (pill?.tallest ?? 0) + 8) : 120, gap = 24, pad = L.pad ?? 20, topH = top.offsetHeight, W = talk ? 1020 : 1000;
  const floor = SAFE.bottom + (talk ? L.below ?? 60 : 0);
  const room = floor - SAFE.top - topH - slotH - 2 * gap;
  const sizes = S.shots.map((s) => (s.layers ? { w: W - 2 * pad, h: (L.panelH ?? room) - 2 * pad } : fit(s, W - 2 * pad, room - 2 * pad)));
  const ph = Math.min(room, L.panelH ?? Math.max(560, Math.max(...sizes.map((z) => z.h)) + 2 * pad));
  const pw = talk ? W : Math.min(W, Math.max(760, Math.max(...sizes.map((z) => z.w)) + 2 * pad));
  const y0 = SAFE.top + (room - ph) / 2;
  top.style.top = y0 + 'px';
  const P = { x: (1080 - pw) / 2, y: y0 + topH + gap, w: pw, h: ph };
  const panel = main.appendChild(el('div', 'panel', '', { left: P.x, top: P.y, width: P.w, height: P.h }));

  // Consecutive shots without a cut move together.
  const groups = [];
  for (const s of S.shots) { if (!groups.length || s.cut) groups.push({ t0: s.t0, shots: [] }); groups.at(-1).shots.push(s); groups.at(-1).t1 = s.t0 + s.dur; }
  for (const g of groups) {
    g.e = panel.appendChild(el('div', 'scene'));
    g.items = g.shots.map((s) => {
      if (s.layers) { const box = g.e.appendChild(el('div', 'abs', '', { left: 0, top: 0, width: P.w, height: P.h })); return { s, b: layers(box, s, P.w, P.h) }; }
      const z = fit(s, P.w - 2 * pad, P.h - 2 * pad), share = (z.w * z.h) / ((W - 2 * pad) * (room - 2 * pad));
      if (share < 0.45 && !s.think && !talk) issues.push(`part ${s.part}: the board fills ${Math.round(share * 100)}% of the space; crop it closer to square`);
      return { s, b: centered(g.e, s, P.w, P.h, pad, { radius: 22 }) };
    });
  }

  // Caption slot, kept clear of the button rail.
  Object.assign(slot.style, { top: P.y + P.h + gap + 'px', height: slotH + 'px' });
  main.append(slot);
  pill?.fit(slotH);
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
      main.style.transform = `translateY(${-leave * 1500}px)`;
      hs.forEach((h) => roll(h, t, hh + 30));
      names.forEach((n) => roll(n, t, nh + 16));
      pill?.draw(t);
      groups.forEach((g, k) => {
        const lastG = k === groups.length - 1;
        const i = k === 0 ? 1 : whip((t - g.t0 + LEAD) / PUSH), o = lastG ? 0 : whip((t - g.t1 + LEAD) / PUSH);
        const vis = i > 0 && o < 1;
        g.e.style.display = vis ? 'block' : 'none';
        if (!vis) return;
        const speed = Math.sin(Math.PI * (i < 1 ? i : o));
        if (!talk) g.e.style.transform = `translateX(${(1 - i - o) * (P.w + 20)}px) scale(${1 - 0.08 * speed})`;
        else {
          const way = i < 1 ? g.shots[0].enter : groups[k + 1]?.shots[0].enter, d = 1 - i - o;
          const far = L.bare ? 1200 : P.w + 20, tall = L.bare ? 2000 : P.h + 20;
          let sc = 1 - 0.1 * speed, tr = `translateX(${d * far}px) rotate(${d * 7}deg)`;
          if (way === 'up') tr = `translateY(${d * tall}px)`;
          if (way === 'left') tr = `translateX(${-d * far}px) rotate(${-d * 7}deg)`;
          if (way === 'zoom') {
            // The old board rushes past, then the new one settles in behind it.
            const u = clamp((t - (i < 1 ? g.t0 : g.t1) + LEAD) / PUSH);
            tr = ''; sc = i < 1 ? 0.7 + 0.3 * out5((u - 0.3) / 0.7) : 1 + 0.8 * u * u * 3;
            g.e.style.opacity = i < 1 ? clamp((u - 0.3) / 0.2) : 1 - clamp((u - 0.22) / 0.2);
          } else g.e.style.opacity = 1;
          g.e.style.filter = speed > 0.05 ? `blur(${(speed * 5).toFixed(1)}px)` : 'none';
          g.e.style.transform = `${tr} scale(${sc})`;
        }
        let cur = g.items[0];
        for (const it of g.items) if (t >= it.s.t0) cur = it;
        for (const it of g.items) it.b.card.style.display = it === cur ? 'block' : 'none';
        cur.b.draw(Math.min(t - cur.s.t0, cur.s.dur));
        // A slow push-in, and a small bump when a play-along answer starts or a spoken move lands.
        const bump = F === 'playalong' && !cur.s.think ? 0.025 * (1 - out5((t - cur.s.t0) / 0.5)) : 0;
        let kick = 0;
        for (const e of talk ? cur.s.voice || [] : []) if (e.status === 'go' && e.cut?.kind !== 'cancel' && t - cur.s.t0 >= e.end) kick = Math.max(kick, 0.012 * (1 - out5((t - cur.s.t0 - e.end) / 0.45)));
        cur.b.card.style.transform = `scale(${0.985 + (talk ? cur.s.zoom ?? 0.025 : 0.025) * clamp((t - g.t0) / (g.t1 - g.t0)) + bump + kick})`;
      });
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
