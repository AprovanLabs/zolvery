// Single-game layout: one header over a run of shots, in the walkthrough, playalong, or highlights format.
LAYOUTS.single = () => {
root.classList.add('f-' + S.format);
/** Largest size at which every headline fits in two lines. */
function fitHeads(box, size, min) {
  const hs = [...box.children];
  for (; size > min; size -= 2) {
    hs.forEach((h) => (h.style.fontSize = size + 'px'));
    if (hs.every((h) => h.offsetHeight <= size * 1.04 * 2 + 4)) break;
  }
  hs.forEach((h) => { h.style.fontSize = size + 'px'; if (h.offsetHeight > size * 1.04 * 2 + 4) issues.push(`headline "${h.textContent}" runs past two lines`); });
  return Math.max(...hs.map((h) => h.offsetHeight));
}

  const F = S.format, left = F !== 'walkthrough';
  const main = el('div', 'main'); root.append(main);

  // Header.
  const top = el('div', 'top', '', { left: SAFE.left, width: SAFE.right - SAFE.left, alignItems: left ? 'flex-start' : 'center', textAlign: left ? 'left' : 'center', gap: 24 });
  const name = label(S, 42); name.dataset.safe = 1;
  const heads = el('div', 'heads');
  const hs = S.heads.map((h) => { const e = txt('h1', '', h.txt); e.dataset.safe = 1; heads.append(e); return { ...h, e }; });
  top.append(name, heads); main.append(top);
  const hh = fitHeads(heads, F === 'highlights' ? 96 : 92, 64);
  heads.style.height = hh + 'px';
  const segH = F === 'highlights' ? 44 : 0;
  const topH = top.offsetHeight + segH;

  // Board panel, sized to the tallest shot.
  const hasSlot = S.caps.length > 0 || S.shots.some((s) => s.think);
  const slotH = hasSlot ? (F === 'highlights' ? 70 : 116) : 0, gap = 28;
  const wide = S.shots.every((s) => (s.aspect || shape(s)) > 1.15);
  const pad = wide || F !== 'walkthrough' ? 18 : 24;
  const maxW = F === 'highlights' || wide ? 1010 : 980;
  const room = SAFE.bottom - SAFE.top - topH - gap - (hasSlot ? slotH + gap : 0);
  const need = Math.max(...S.shots.map((s) => (maxW - 2 * pad) / (s.aspect || shape(s)) + 2 * pad));
  const ph = Math.min(room, Math.max(need, 480));
  const used = topH + gap + ph + (hasSlot ? gap + slotH : 0);
  const y0 = SAFE.top + Math.max(0, (SAFE.bottom - SAFE.top - used) * 0.5);
  top.style.top = y0 + segH + 'px';
  const fitW = Math.max(...S.shots.map((s) => (ph - 2 * pad) * (s.aspect || shape(s)) + 2 * pad));
  const pw = Math.min(maxW, Math.max(fitW, 700));
  const P = { x: (1080 - pw) / 2, y: y0 + topH + gap, w: pw, h: ph };

  // Consecutive shots without a cut share one panel.
  const groups = [];
  for (const s of S.shots) { if (!groups.length || s.cut) groups.push({ t0: s.t0, shots: [] }); groups.at(-1).shots.push(s); groups.at(-1).t1 = s.t0 + s.dur; }
  for (const g of groups) {
    g.e = el('div', 'panel', '', { left: P.x, top: P.y, width: P.w, height: P.h }); main.append(g.e);
    g.items = g.shots.map((s) => ({ s, b: centered(g.e, s, P.w, P.h, pad, { radius: 22 }) }));
  }
  let segs = [];
  if (F === 'highlights') {
    const bar = el('div', 'segs', '', { left: SAFE.left, width: SAFE.right - SAFE.left, top: y0 }); main.append(bar);
    segs = groups.map(() => { const i = el('i'); const b = el('b'); i.append(b); bar.append(i); return b; });
  }

  // Caption slot, kept clear of the button rail.
  const sy = P.y + P.h + gap;
  const sx = left ? Math.max(SAFE.left, P.x) : 1080 - SAFE.rail, sw = left ? SAFE.rail - sx : 2 * SAFE.rail - 1080;
  const slot = el('div', 'slot', '', { left: sx, width: sw, top: sy, height: slotH }); main.append(slot);
  if (F === 'playalong') slot.style.justifyContent = 'flex-start';
  const caps = S.caps.map((c) => {
    const e = txt('div', 'line', c.txt, { maxWidth: sw }); e.dataset.safe = 1; slot.append(e);
    let size = 46; while (e.offsetHeight > 110 && size > 38) e.style.fontSize = (size -= 2) + 'px';
    if (e.offsetHeight > slotH + 20) issues.push(`caption "${c.txt}" is too long`);
    return { ...c, e };
  });
  const thinks = S.shots.filter((s) => s.think).map((s) => {
    const e = el('div', 'think', `<div class="n"><svg viewBox="0 0 112 112"><circle cx=56 cy=56 r=50 fill=none stroke="#e4e4e9" stroke-width=10 /><circle class=arc cx=56 cy=56 r=50 fill=none stroke="#3059d4" stroke-width=10 stroke-linecap=round pathLength=1 stroke-dasharray="1 1"/></svg><span></span></div><div class="say"></div>`);
    e.dataset.safe = 1; e.querySelector('.say').textContent = s.say || 'Make your guess';
    slot.append(e);
    return { s, e, n: e.querySelector('span'), arc: e.querySelector('.arc') };
  });

  const endNode = root.appendChild(el('div', 'scene'));
  const end = endcard(S.end, endNode);

  return (t) => {
    const leave = io((t - S.body + 0.12) / 0.32);
    main.style.display = leave >= 1 ? 'none' : 'block';
    if (leave < 1) {
      put(main, 1 - leave, -leave * 110, 0, 1 - leave * 0.03);
      hs.forEach((h, k) => {
        const a = k === 0 ? 1 : out5((t - h.t) / 0.45), q = k === hs.length - 1 ? 0 : clamp((t - h.end + 0.14) / 0.16);
        // The hook settles in from the first frame without ever hiding.
        const kick = k === 0 ? out5(t / 0.6) : 1;
        put(h.e, t < h.t ? 0 : a * (1 - q), 0, (1 - a) * 36 - q * 22 + (1 - kick) * 14);
      });
      groups.forEach((g, k) => {
        const lt = t - g.t0, len = g.t1 - g.t0, lastG = k === groups.length - 1;
        const vis = lt >= 0 && (lastG || lt < len + 0.3);
        g.e.style.display = vis ? 'block' : 'none';
        if (segs[k]) segs[k].style.width = clamp(lt / len) * 100 + '%';
        if (!vis) return;
        const i = k === 0 ? 1 : out5(lt / 0.45), o = lastG ? 0 : io((lt - len + 0.05) / 0.3);
        const kick = k === 0 ? out5(t / 0.7) : 1;
        const dir = F === 'highlights' ? 260 : 150;
        put(g.e, clamp(i * 2.5) * (1 - o), (1 - i) * dir - o * dir * 0.8, 0, (0.96 + 0.04 * i) * (0.975 + 0.025 * kick) - 0.03 * o);
        let cur = g.items[0];
        for (const it of g.items) if (t >= it.s.t0) cur = it;
        for (const it of g.items) it.b.card.style.display = it === cur ? 'block' : 'none';
        cur.b.draw(t - cur.s.t0);
        cur.b.card.style.transform = `scale(${1 + (F === 'highlights' ? 0.035 : 0.02) * clamp(lt / len)})`;
      });
      caps.forEach((c) => {
        const a = c.t === 0 ? 1 : out5((t - c.t) / 0.35), q = c.end >= S.body - 0.01 ? 0 : clamp((t - c.end + 0.12) / 0.14);
        put(c.e, t < c.t ? 0 : a * (1 - q), 0, (1 - a) * 24 - q * 10, F === 'playalong' ? 0.9 + 0.1 * back((t - c.t) / 0.4) : 0.97 + 0.03 * a);
      });
      thinks.forEach(({ s, e, n, arc }) => {
        const lt = t - s.t0, k = Math.floor(s.think), per = s.think / k;
        const a = s.t0 === 0 ? 1 : out5(lt / 0.35), q = clamp((lt - s.think + 0.12) / 0.14);
        put(e, lt < 0 ? 0 : a * (1 - q), 0, (1 - a) * 24);
        const idx = Math.min(k - 1, Math.max(0, Math.floor(lt / per)));
        n.textContent = k - idx;
        n.style.transform = `scale(${1 + 0.25 * (1 - out((lt - idx * per) / 0.3))})`;
        arc.style.strokeDashoffset = clamp(lt / s.think);
      });
    }
    endNode.style.display = t < S.body ? 'none' : 'block';
    if (t >= S.body) end(t - S.body);
  };
};
