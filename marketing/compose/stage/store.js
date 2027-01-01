// Store listing layout: a headline over one whole phone screen. It draws both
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

/** One phone screen fitted in the area. A stand-in draws a plain screen around a board or HTML. */
function screen(parent, c) {
  const ar = c.standIn ? 1206 / 2622 : shape(c);
  const h = Math.min(areaH, (W - px(L.side ?? 150)) / ar), w = h * ar;
  const box = { x: (W - w) / 2, y: areaY, w, h, radius: w * (L.round ?? 0.1) };
  const shadow = `0 0 0 ${px(3)}px rgba(24,24,27,.12),0 ${px(24)}px ${px(70)}px rgba(24,24,27,.18)`;
  if (!c.standIn) return board(parent, c, { ...box, shadow });
  const card = parent.appendChild(el('div', 'card mock', '', { left: box.x, top: box.y, width: w, height: h, borderRadius: box.radius, boxShadow: shadow }));
  const k = w / 402; // one point on a 402-point phone
  card.append(el('div', 'mock-bar', '<b>9:41</b><span></span>', { height: 62 * k, fontSize: 17 * k }));
  const body = card.appendChild(el('div', 'abs', '', { left: 0, top: 62 * k, width: w, height: h - 62 * k }));
  if (c.html) {
    body.append(el('div', 'mock-html', c.html, { width: 402, height: h / k - 62, transform: `scale(${k})` }));
    return { card, draw() {} };
  }
  const b = centered(body, c, w, h - 96 * k, c.cover ? 0 : 14 * k, { radius: c.cover ? 0 : 8 * k, shadow: 'none' });
  return { card, draw: b.draw };
}

function scene(s, node) {
  node.style.background = '#fff';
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
  // Apple asks for plain transitions in previews, so scenes only dissolve.
  return (t, first) => { node.style.opacity = first ? 1 : clamp(t / 0.3); b.draw(t); };
}

if (!moving) { scene(S.screen, root.appendChild(el('div', 'scene')))(0, true); return; }
const run = sequence(scene, (last) => (last ? 0.4 : 0.3));
const end = root.lastChild;
end.style.background = '#fff';
return (t) => { run(t); end.style.opacity = clamp((t - S.body) / 0.3); };
};
