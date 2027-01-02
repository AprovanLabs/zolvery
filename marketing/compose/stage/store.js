// Store listing layout: a headline over one whole device screen. It draws both
// screenshots (S.screen) and app previews (S.scenes). Sizes are in 1/1206 of the width.
LAYOUTS.store = () => {
const W = S.w, H = S.h, u = W / 1206;
const moving = !!S.scenes;
const L = S.look || (moving
  ? { top: 120, gap: 30, label: 0, size: 84, lines: 2, below: 56, foot: 70 }
  : { top: 100, gap: 36, label: 54, size: 112, lines: 2, below: 64, foot: 90 });
const px = (v) => v * u;
const labelH = L.label ? px(L.label * 1.35 + L.gap) : 0;
const headH = px(L.size * 1.06 * L.lines);
const areaY = px(L.top) + labelH + headH + px(L.below), areaH = H - areaY - px(L.foot);

const edge = `0 0 0 ${px(L.line ?? 3)}px rgba(24,24,27,${L.line ? 0.2 : 0.12}),0 ${px(L.line ? 10 : 24)}px ${px(L.line ? 36 : 70)}px rgba(24,24,27,.18)`;
/** With `L.held`, every scene plays inside one screen that stays put. */
let held = null;
const within = [];
if (moving && L.held) {
  const ar = shape(S.scenes[0]), h = Math.min(areaH, (W - px(L.side ?? 150)) / ar), w = h * ar;
  held = root.appendChild(el('div', 'card', '', { left: (W - w) / 2, top: areaY, width: w, height: h, borderRadius: Math.min(w, h) * L.round, boxShadow: edge }));
  held.w = w; held.h = h;
}

/** Two screens side by side at one scale, such as a tablet held each way. */
function both(parent, a, b) {
  const gap = px(36), k = Math.min((W - px(L.side ?? 150) - gap) / (a.w + b.w), areaH / Math.max(a.h, b.h));
  const w = (a.w + b.w) * k + gap, card = parent.appendChild(el('div', 'abs', '', { left: (W - w) / 2, top: areaY, width: w, height: areaH }));
  const one = (c, x) => board(card, c, { x, y: (areaH - c.h * k) / 2, w: c.w * k, h: c.h * k, radius: Math.min(c.w, c.h) * k * (L.round ?? 0.1), shadow: edge });
  const items = [one(a, 0), one(b, a.w * k + gap)];
  return { card, w, draw: (t) => items.forEach((i) => i.draw(t)) };
}

/** One screen fitted in the area. A stand-in draws a plain screen around a board or HTML. */
function screen(parent, c) {
  if (c.beside) return both(parent, c, c.beside);
  if (held) { const b = board(held, c, { w: held.w, h: held.h, radius: 0, shadow: 'none' }); within.push([c, b.card]); return { ...b, w: held.w }; }
  // A stand-in's screen in points: [width, height, status bar].
  const [mw, mh, bar] = L.mock || [402, 874, 62];
  const ar = c.standIn ? mw / mh : shape(c);
  if (L.cased) {
    const z = caseSize(L.cased, ar, W - px(L.side ?? 260), areaH);
    return cased(L.cased, parent, [c], { x: (W - z.w) / 2, y: areaY + (areaH - z.h) / 2, ...z });
  }
  const h = Math.min(areaH, (W - px(L.side ?? 150)) / ar), w = h * ar;
  const box = { x: (W - w) / 2, y: areaY, w, h, radius: Math.min(w, h) * (L.round ?? 0.1) };
  const shadow = edge;
  if (!c.standIn) return { ...board(parent, c, { ...box, shadow }), w };
  const card = parent.appendChild(el('div', ar > 1 ? 'card mock wide' : 'card mock', '', { left: box.x, top: box.y, width: w, height: h, borderRadius: box.radius, boxShadow: shadow }));
  const k = w / mw; // one point
  card.append(el('div', 'mock-bar', '<b>9:41</b><span></span>', { height: bar * k, fontSize: Math.min(17, bar / 2) * k }));
  const body = card.appendChild(el('div', 'abs', '', { left: 0, top: bar * k, width: w, height: h - bar * k }));
  if (c.html) {
    body.append(el('div', 'mock-html', c.html, { width: mw, height: h / k - bar, transform: `scale(${k})` }));
    return { card, w, draw() {} };
  }
  const b = centered(body, c, w, h - (bar + 34) * k, c.cover ? 0 : 14 * k, { radius: c.cover ? 0 : 8 * k, shadow: 'none' });
  return { card, w, draw: b.draw };
}

function scene(s, node) {
  const text = node.appendChild(el('div', 'text', '', { left: px(80), right: px(80), top: px(L.top), height: labelH + headH, gap: px(L.gap) }));
  if (L.label) text.append(hasLabel(s) ? label(s, px(L.label)) : el('div', '', logo(px(L.label))));
  const size = px(s.size || L.size);
  const h1 = s.head ? text.appendChild(txt('h1', '', s.head, { fontSize: size })) : null;
  if (h1) {
    let k = size;
    while (h1.offsetHeight > k * 1.06 * (L.lines + 0.4) && k > size * 0.8) h1.style.fontSize = (k -= 2) + 'px';
    if (h1.offsetHeight > k * 1.06 * (L.lines + 0.4)) issues.push(`"${s.head}" runs past ${L.lines} lines`);
  }
  const b = screen(node, s);
  if (!moving) return () => b.draw(0);
  const roll = h1 ? rolling(s, text, h1, px(14)) : () => {};
  return (t, first, before, after) => {
    // Inside a held screen, one scene meets the next edge to edge.
    const inside = held && !s.beside;
    const x = inside && after?.type !== 'end' ? pushed(s, t, b.w, b.w) : pushed(s, t, b.w);
    b.card.style.transform = x ? `translateX(${x}px)` : '';
    // A screen that doesn't slide away is gone on the cut.
    b.card.style.visibility = t >= s.dur && !s.leave.over ? 'hidden' : '';
    roll(t, before, after);
    b.draw(t);
  };
}

if (!moving) { scene(S.screen, root.appendChild(el('div', 'scene')))(); return; }
const run = sequence(scene);
if (!held) return run;
return (t) => {
  run(t);
  // The held screen steps aside for a pair of screens and leaves with the last scene.
  const list = S.scenes, k = Math.max(0, list.findLastIndex((s) => t >= s.t0 - 1e-6)), s = list[k], prev = list[k - 1];
  const away = (q) => !q || q.type === 'end' || !!q.beside, over = s.enter?.over ?? prev?.leave?.over ?? 0.4, u = glide((t - s.t0) / (over || 1));
  const d = (W + held.w) / 2 + W * 0.06;
  let x = 0, on = !away(s) || (!away(prev) && u < 1);
  if (away(s)) x = -d * u;
  else if (prev && away(prev)) x = d * (1 - u);
  held.style.display = on ? 'block' : 'none';
  held.style.transform = x ? `translateX(${x}px)` : '';
  for (const [q, card] of within) {
    card.style.display = q === s || (q === prev && u < 1 && over) ? 'block' : 'none';
    if (away(s) && q === prev) card.style.transform = '';
  }
};
};
