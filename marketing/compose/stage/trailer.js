// Trailer layout: a headline beside (wide) or above (vertical) one panel per scene.
// A scene shows one clip, a stack of `clips`, freely placed `layers`, or a `grid` of tiles.
LAYOUTS.trailer = () => {
function layers(parent, s, W, H) {
  const ls = s.layers.map((l) => {
    const [lx, ly, lw, lh] = l.rect, w = lw * W, h = lh * H;
    const box = el('div', 'layer', '', { left: lx * W, top: ly * H, width: w, height: h });
    parent.append(box);
    let b = null, bits = [];
    if (l.html) {
      const d = el('div', 'html' + (l.bare ? ' bare' : ''), l.html, { borderRadius: l.radius ?? 28 });
      if (l.zoomHtml) { d.style.zoom = l.zoomHtml; d.style.width = w / l.zoomHtml + 'px'; d.style.height = h / l.zoomHtml + 'px'; d.style.inset = 'auto'; }
      box.append(d);
      bits = [...d.querySelectorAll('[data-at]')];
    } else b = centered(box, l, w, h, 0);
    if (l.label) box.append(el('div', 'llab', l.label, { top: h + 18 }));
    return { l, box, b, bits };
  });
  return { card: parent, draw(t) {
    for (const { l, box, b, bits } of ls) {
      const at = l.at ?? 0, a = at <= 0 ? 1 : out5((t - at) / 0.5), q = l.until ? io((t - l.until) / 0.3) : 0;
      const [dx, dy] = l.from || [0, 60];
      box.style.opacity = clamp(a * 1.6) * (1 - q);
      box.style.transform = `translate(${(1 - a) * dx}px,${(1 - a) * dy}px) scale(${(l.pop ? 0.9 + 0.1 * a : 1)}) rotate(${l.rot || 0}deg)`;
      if (b) b.draw(t - Math.max(0, at));
      for (const e of bits) { const k = out5((t - +e.dataset.at) / 0.4); e.style.opacity = clamp(k * 1.5); e.style.transform = `translateY(${(1 - k) * 30}px) scale(${0.94 + 0.06 * k})`; }
    }
  } };
}
const quote = (s) => `<small>${s.quoteLabel ?? 'The prompt'}</small>“${s.quote}”`;
/** Shrinks a one-line caption that is too wide for the frame. */
function fitLine(e, max = 1000) { for (let k = parseFloat(getComputedStyle(e).fontSize); e.offsetWidth > max && k > 32; k -= 2) e.style.fontSize = k - 2 + 'px'; }

/** Stacks clips in a column. A clip marked `flex` gives up room first. */
function stack(parent, s, W, H, pad) {
  const gap = s.gap ?? 28, noteH = s.note ? 56 : 0, AW = W - 2 * pad;
  let top = 0;
  if (s.quote && S.h > S.w) { const q = parent.appendChild(el('div', 'pq', quote(s), { left: pad, width: AW, top: pad })); top = q.offsetHeight + gap; }
  const AH = H - 2 * pad - noteH - top, gaps = gap * (s.clips.length - 1);
  let ws = s.clips.map((c) => AW * (c.scale ?? 1));
  let total = s.clips.reduce((a, c, i) => a + ws[i] / shape(c), gaps);
  if (total > AH) {
    const flex = s.clips.findIndex((c) => c.flex);
    if (flex >= 0) ws[flex] -= (total - AH) * shape(s.clips[flex]);
    else ws = ws.map((w) => (w * (AH - gaps)) / (total - gaps));
    total = AH;
  }
  let y = top + (H - top - noteH - total) / 2;
  const items = s.clips.map((c, i) => {
    const w = ws[i], h = w / shape(c);
    const g = parent.appendChild(el('div', 'abs', '', { left: 0, top: 0, width: W, height: H }));
    const b = board(g, c, { x: (W - w) / 2, y, w, h, radius: 26 });
    y += h + gap;
    return { c, g, b };
  });
  if (s.note) parent.append(el('div', 'under', s.note, { left: 0, right: 0, top: y - gap + 24, fontSize: 30 }));
  return { card: parent, draw(t) {
    for (const { c, g, b } of items) {
      const d = c.at ?? 0;
      b.draw(t - d);
      if (d) { const a = out5((t - d) / 0.5); put(g, a, 0, (1 - a) * 50, 0.97 + 0.03 * a); }
    }
  } };
}
const content = (parent, s, W, H, pad) => (s.layers ? layers(parent, s, W, H) : s.clips ? stack(parent, s, W, H, pad) : centered(parent, s, W, H, pad));

const MIC = '<svg viewBox="0 0 24 24"><rect x="8.5" y="2.5" width="7" height="12" rx="3.5"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5"/></svg>';
/** The model's scores for one spoken line: a bar for each likely choice and what the app did. */
function scoreCard(parent, x) {
  if (x.local) return { e: parent.appendChild(txt('div', 'scores local', x.local)), fill() {} };
  const e = parent.appendChild(el('div', 'scores'));
  const top = e.appendChild(el('div', 'scores-top'));
  top.append(txt('b', '', x.title), txt('span', '', x.of));
  const bars = x.rows.map((r) => {
    const row = e.appendChild(el('div', 'score' + (r.on ? ' on' : '')));
    const name = row.appendChild(el('div', 'score-name'));
    name.append(txt('span', '', r.label), txt('b', '', r.text));
    return { p: r.p, bar: row.appendChild(el('i')).appendChild(el('i')) };
  });
  e.append(txt('div', 'verdict', x.verdict));
  return { e, fill(t) { bars.forEach(({ p, bar }, k) => { bar.style.width = `${Math.max(1.5, p * 100) * out5((t - k * 0.06) / 0.7)}%`; }); } };
}
/** A take of voice control: headlines and the spoken lines on the left, the app on the right. */
function spoken(s, node) {
  const m = 40, H = S.h - 2 * m, W = Math.round(H * shape(s));
  const panel = node.appendChild(el('div', 'panel', '', { left: S.w - W - m, top: m, width: W, height: H, borderRadius: 36, overflow: 'visible' }));
  const b = board(panel, s, { w: W, h: H, radius: 36, shadow: '0 0 0 2px #e4e4ea, 0 18px 50px rgba(24,24,27,.14)' });
  const left = s.scored ? 96 : 72, col = S.w - W - m - left - (s.scored ? 80 : 56);
  const text = node.appendChild(el('div', 'text', '', { left, top: s.scored ? 84 : 170, width: col, gap: 26 }));
  text.append(label(s, 38));
  const stackOf = text.appendChild(el('div', 'heads', '', { height: 200 }));
  const heads = [[0, s.head], ...(s.heads || [])].map(([at, str]) => ({ at, e: stackOf.appendChild(el('h1', 'abs', str, { left: 0, right: 0, top: 0, fontSize: s.size || 80 })) }));
  const lines = node.appendChild(el('div', 'said' + (s.scored ? ' scored' : ''), '', { left, top: 0, width: col, height: S.h }));
  const said = s.said.map((l) => {
    const e = lines.appendChild(el('div', 'line', MIC + '<span></span>'));
    e.lastChild.textContent = `“${l.text}”`;
    return { ...l, e, h: e.offsetHeight, card: l.scores && scoreCard(lines, l.scores) };
  });
  // With scores, the line sits under the headlines and its scores under the line.
  const tallest = Math.max(0, ...heads.map(({ e }) => e.offsetHeight));
  const lineAt = text.offsetTop + stackOf.offsetTop + tallest + 48;
  for (const l of said) if (l.card) {
    const cardAt = lineAt + l.h + 28;
    l.card.e.style.top = cardAt + 'px';
    if (cardAt + l.card.e.offsetHeight > S.h - 150) issues.push(`scores for "${l.text}" run into the logo`);
  }
  return (t, first, prev, next) => {
    const fin = next?.type === 'end';
    b.draw(t);
    if (s.leave) {
      // The screen slides through, and the words beside it trade places.
      const i = first ? 1 : out5((t - 0.12) / 0.45), o = clamp((t - s.dur) / (fin ? 0.25 : 0.18));
      const gone = t >= s.dur && !fin && !s.leave.over;
      put(panel, gone ? 0 : fin ? 1 - o : 1, fin ? 0 : pushed(s, t, W, W + m + 80));
      put(text, i * (1 - o), 0, (1 - i) * 24 - o * 16); put(lines, 1 - o);
    } else {
      const i = first ? 1 : out5(t / 0.5), o = clamp((t - s.dur + 0.25) / 0.25);
      put(panel, i * (1 - o)); put(text, i * (1 - o)); put(lines, i * (1 - o));
    }
    heads.forEach(({ at, e }, k) => {
      const next = heads[k + 1]?.at ?? Infinity;
      const a = k ? out5((t - at + 0.05) / 0.45) : 1, q = clamp((t - next + 0.25) / 0.2);
      put(e, a * (1 - q), 0, (1 - a) * 24 - q * 16);
    });
    said.forEach(({ t: at, at: got, e, h, card }, k) => {
      const a = out5((t - at + 0.05) / 0.3), n1 = said[k + 1], n2 = said[k + 2];
      if (s.scored) {
        const q = n1 ? clamp((t - n1.t + 0.3) / 0.22) : 0;
        put(e, a * (1 - q), 0, lineAt + (1 - a) * 20 - q * 12);
        if (card) { const c = out5((t - got) / 0.5); put(card.e, c * (1 - q), 0, (1 - c) * 28); card.fill(t - got); }
        return;
      }
      const up = n1 ? io((t - n1.t + 0.2) / 0.3) : 0, gone = n2 ? clamp((t - n2.t + 0.25) / 0.2) : 0;
      e.classList.toggle('past', up > 0.5);
      put(e, a * (1 - gone), 0, 800 - h + (1 - a) * 20 - up * ((n1?.h ?? 0) + 20), 1);
    });
  };
}

const tagOf = (s) => s && (s.tag || s.kicker || s.slug);
/**
 * With `transition: 'push'`, one panel stays put while its contents slide through and the
 * headline rolls. `parts` is [label, headline, ...lines] and `caps` the captions below.
 */
function pushing(s, panel, b, text, parts, caps) {
  const roll = rolling(s, text, parts[1], 10, true);
  return (t, first, prev, next) => {
    const fin = next?.type === 'end', gone = t >= s.dur;
    const o = fin ? io((t - s.dur) / 0.3) : 0;
    b.draw(t);
    // Only the arriving scene paints the panel, so the two read as one.
    panel.style.background = gone && !fin ? 'transparent' : s.tint || '#f1f1f4';
    put(panel, 1 - o, 0, 0, 1 - 0.04 * o);
    const z = 1 + (s.zoom ?? 0.025) * clamp(t / s.dur);
    b.card.style.transform = `translateX(${pushed(s, t, panel.offsetWidth, panel.offsetWidth)}px) scale(${z})`;
    roll(t, prev, next);
    parts.forEach((p, k) => {
      if (k === 1) return;
      const same = k === 0 && tagOf(prev) === tagOf(s), keep = k === 0 && !fin && tagOf(next) === tagOf(s);
      const a = first || same ? 1 : out5((t - 0.1 - k * 0.05) / 0.4), q = keep ? 0 : clamp((t - s.dur) / 0.18);
      put(p, gone && keep ? 0 : a * (1 - q), 0, (1 - a) * 24 - q * 16);
    });
    caps.forEach(({ at, c }, k) => {
      const end = caps[k + 1]?.at ?? s.dur;
      const a = first && at === 0 ? 1 : out5((t - at - (at ? 0 : 0.08)) / 0.35), q = clamp((t - end + 0.1) / 0.14);
      put(c, a * (1 - q), 0, (1 - a) * 24 - q * 10, 0.96 + 0.04 * a);
    });
  };
}

function game(s, node) {
  if (s.said) return spoken(s, node);
  const V = S.h > S.w;
  if (!V) {
    const P = s.wide ? { x: 700, y: 56, w: 1164, h: 968 } : { x: 800, y: 56, w: 1064, h: 968 };
    const panel = el('div', 'panel', '', { left: P.x, top: P.y, width: P.w, height: P.h, borderRadius: 48, background: s.tint || '#f1f1f4' });
    const inn = el('div', 'in'); panel.append(inn); node.append(panel);
    const b = content(inn, s, P.w, P.h, s.pad ?? 44);
    const text = el('div', 'text', '', { left: 110, top: 0, width: s.wide ? 540 : 620, height: 1000, justifyContent: 'center', gap: 30 });
    const parts = [label(s, 40), el('h1', '', s.head, { fontSize: s.size || 92 })];
    if (s.quote) parts.push(el('div', 'quote', quote(s), { fontSize: 42 }));
    if (s.sub) parts.push(el('div', 'sub muted', s.sub, { fontSize: 40 }));
    text.append(...parts); node.append(text);
    if (s.leave) return pushing(s, panel, b, text, parts, []);
    return (t, first, prev, next) => {
      const fin = next?.type === 'end';
      const i = first ? 1 : out5(t / 0.55), o = io((t - s.dur + 0.05) / (fin ? 0.32 : 0.35));
      b.draw(t);
      put(panel, clamp(i * 2.5) * (1 - o), (1 - i) * 160 - o * 120, 0, 0.96 + 0.04 * i - 0.03 * o);
      const z = 1 + (s.zoom ?? 0.035) * clamp(t / s.dur);
      b.card.style.transform = `translateX(${(1 - i) * 90}px) scale(${z})`;
      parts.forEach((p, k) => { const a = first ? 1 : out5((t - 0.08 - k * 0.07) / 0.5), q = fin ? clamp((t - s.dur + 0.22) / 0.2) : clamp(o * 1.6); put(p, a * (1 - q), 0, (1 - a) * 40 - (fin ? q * 24 : o * 30)); });
    };
  }
  const P = { x: 40, y: s.top ?? 490, w: 1000, h: s.ph || 980 };
  const panel = el('div', 'panel', '', { left: P.x, top: P.y, width: P.w, height: P.h, borderRadius: 48, background: s.tint || '#f1f1f4' });
  const inn = el('div', 'in'); panel.append(inn); node.append(panel);
  const b = content(inn, s, P.w, P.h, s.pad ?? 36);
  const text = el('div', 'text', '', { left: 70, right: 70, top: P.y - 320, height: 290, justifyContent: 'flex-end', alignItems: 'center', textAlign: 'center', gap: 22 });
  const parts = [label(s, 44), el('h1', '', s.head, { fontSize: s.size || 84 })];
  text.append(...parts); node.append(text);
  const caps = (s.caps || []).map(([at, str]) => { const c = el('div', 'cap', `<div>${str}</div>`, { top: P.y + P.h + 44 }); node.append(c); fitLine(c.firstChild); return { at, c }; });
  if (s.leave) return pushing(s, panel, b, text, parts, caps);
  return (t, first, prev, next) => {
    const key = (q, k) => (k === 0 && (q.tag || s.tag) ? q.tag : q.head);
    const i = first ? 1 : out5(t / 0.5), o = io((t - s.dur + 0.05) / 0.3);
    b.draw(t);
    put(panel, clamp(i * 2.5) * (1 - o), (1 - i) * 140 - o * 100);
    b.card.style.transform = `scale(${1 + (s.zoom ?? 0.025) * clamp(t / s.dur)})`;
    parts.forEach((p, k) => { const same = prev && key(prev, k) === key(s, k), keep = next && next.type !== 'end' && key(next, k) === key(s, k); const a = first || same ? 1 : out5((t - k * 0.07) / 0.5), q = keep ? 0 : next?.type === 'end' ? clamp((t - s.dur + 0.22) / 0.2) : clamp(o * 1.6); put(p, (same ? (t >= 0 ? 1 : 0) : a) * (1 - q), 0, (1 - a) * 30 - q * 20); if (keep && t >= s.dur) p.style.opacity = 0; });
    caps.forEach(({ at, c }, k) => {
      const end = caps[k + 1]?.at ?? s.dur;
      const a = first && at === 0 ? 1 : out5((t - at) / 0.35), q = clamp((t - end + 0.12) / 0.15);
      put(c, a * (1 - q), 0, (1 - a) * 24 - q * 10, 0.96 + 0.04 * a);
    });
  };
}
function grid(s, node) {
  const V = S.h > S.w;
  const head = el('h1', 'abs', s.head, { left: 0, right: 0, top: V ? 200 : 80, textAlign: 'center', fontSize: V ? 80 : 76 });
  node.append(head);
  const cols = s.cols || 3, rows = Math.ceil(s.tiles.length / cols), gap = 36;
  const tw = s.tw || 520, th = s.th || 330, lab = 64;
  const x0 = (S.w - (cols * tw + (cols - 1) * gap)) / 2, y0 = s.top ?? (V ? 380 : 220);
  const tiles = s.tiles.map((c, k) => {
    const t = el('div', 'tile', '', { left: x0 + (k % cols) * (tw + gap), top: y0 + Math.floor(k / cols) * (th + lab + 14), width: tw });
    const box = el('div', 'box', '', { height: th, background: c.tint || '#f1f1f4' });
    t.append(box, el('div', 'lab', c.name, { fontSize: s.lab || 34, marginTop: 14 }));
    node.append(t);
    return { t, b: c.layers ? layers(box, c, tw, th) : centered(box, c, tw, th, c.pad ?? 18, { radius: c.cover ? 0 : 14 }) };
  });
  return (t, first) => {
    const o = io((t - s.dur + 0.05) / 0.3);
    const a = first ? 1 : out5(t / 0.5); put(head, a * (1 - o), 0, (1 - a) * 30);
    tiles.forEach(({ t: e, b }, k) => { const d = first ? 0 : 0.1 + k * 0.09, i = first ? 1 : out5((t - d) / 0.55); b.draw(t - d); put(e, clamp(i * 1.8) * (1 - o), 0, (1 - i) * 70, 0.94 + 0.06 * i - 0.04 * o); });
  };
}
const run = sequence((s, node) => (s.type === 'grid' ? grid : game)(s, node), () => 0.32);
const bug = S.w > S.h ? root.appendChild(el('div', 'abs', logo(40), { left: S.scenes[0].scored ? 96 : S.scenes[0].said ? 72 : 110, bottom: 84 })) : null;
return (t) => {
  run(t);
  if (!bug) return;
  let v = 1;
  for (const s of S.scenes) if (s.type !== 'game') v = Math.min(v, Math.max(1 - clamp((t - s.t0 + 0.1) / 0.25), s.type === 'end' ? 0 : clamp((t - s.t0 - s.dur - 0.1) / 0.3)));
  bug.style.opacity = v;
};
};
