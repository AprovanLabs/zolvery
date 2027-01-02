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
      // `move` carries a layer to another center and size: { at, x, y, k, over }, in pixels of the panel.
      const m = l.move, u = m ? io((t - m.at) / (m.over ?? 0.6)) : 0;
      const mx = m ? (m.x - (l.rect[0] + l.rect[2] / 2) * W) * u : 0, my = m ? (m.y - (l.rect[1] + l.rect[3] / 2) * H) * u : 0;
      box.style.opacity = clamp(a * 1.6) * (1 - q);
      box.style.transform = `translate(${(1 - a) * dx + mx}px,${(1 - a) * dy + my}px) scale(${(l.pop ? 0.9 + 0.1 * a : 1) * (m ? lerp(1, m.k ?? 1, u) : 1)}) rotate(${l.rot || 0}deg)`;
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
/** A take of voice control: headlines and the spoken lines on the left, the app on the right. */
function spoken(s, node) {
  const m = 40, H = S.h - 2 * m, W = Math.round(H * shape(s));
  const panel = node.appendChild(el('div', 'panel', '', { left: S.w - W - m, top: m, width: W, height: H, borderRadius: 36, overflow: 'visible' }));
  const b = board(panel, s, { w: W, h: H, radius: 36, shadow: '0 0 0 2px #e4e4ea, 0 18px 50px rgba(24,24,27,.14)' });
  const left = 72, col = S.w - W - m - left - 56;
  const text = node.appendChild(el('div', 'text', '', { left, top: 170, width: col, gap: 26 }));
  text.append(label(s, 38));
  const stackOf = text.appendChild(el('div', 'heads', '', { height: 200 }));
  const heads = [[0, s.head], ...(s.heads || [])].map(([at, str]) => ({ at, e: stackOf.appendChild(el('h1', 'abs', str, { left: 0, right: 0, top: 0, fontSize: s.size || 80 })) }));
  const lines = node.appendChild(el('div', 'said', '', { left, top: 0, width: col, height: S.h }));
  const said = s.said.map((l) => {
    const e = lines.appendChild(el('div', 'line', MIC + '<span></span>'));
    e.lastChild.textContent = `“${l.text}”`;
    return { ...l, e, h: e.offsetHeight };
  });
  return (t, first) => {
    const i = first ? 1 : out5(t / 0.5), o = clamp((t - s.dur + 0.25) / 0.25);
    b.draw(t);
    put(panel, i * (1 - o)); put(text, i * (1 - o)); put(lines, i * (1 - o));
    heads.forEach(({ at, e }, k) => {
      const next = heads[k + 1]?.at ?? Infinity;
      const a = k ? out5((t - at + 0.05) / 0.45) : 1, q = clamp((t - next + 0.25) / 0.2);
      put(e, a * (1 - q), 0, (1 - a) * 24 - q * 16);
    });
    said.forEach(({ t: at, e, h }, k) => {
      const a = out5((t - at + 0.05) / 0.3), n1 = said[k + 1], n2 = said[k + 2];
      const up = n1 ? io((t - n1.t + 0.2) / 0.3) : 0, gone = n2 ? clamp((t - n2.t + 0.25) / 0.2) : 0;
      e.classList.toggle('past', up > 0.5);
      put(e, a * (1 - gone), 0, 800 - h + (1 - a) * 20 - up * ((n1?.h ?? 0) + 20), 1);
    });
  };
}

const tagOf = (s) => s && (s.tag || s.kicker || s.slug);
/**
 * With `transition: 'glide'`, one panel stays put. The last scene's contents glide off to the left
 * as the next one's arrive from the right, and text that changes lifts away and rises in.
 * Lines and captions that the next scene repeats stay where they are.
 * `parts` is [label, headline, ...lines] and `caps` the captions that take turns.
 */
function gliding(s, panel, inner, text, parts, caps, b) {
  // Anchored at the top, so the label holds still whatever the headline's length.
  Object.assign(text.style, { justifyContent: 'flex-start', height: 'auto', top: S.w > S.h ? '290px' : `${panel.offsetTop - 290}px` });
  const line = (q, k) => q && [tagOf(q), q.head, q.quote ?? q.sub][k];
  const lines = (q) => q && (S.w > S.h ? q.subs : q.caps);
  return (t, first, prev, next) => {
    const fin = next?.type === 'end', gone = t >= s.dur, over = s.leave.over || 0.4, into = s.enter?.over || over;
    const far = panel.offsetWidth * 0.3;
    const a = first ? 1 : glide(t / into), q = fin ? 0 : clamp((t - s.dur) / (over * 0.75)), o = fin ? io((t - s.dur) / 0.3) : 0;
    b.draw(t);
    // Only the arriving scene paints the panel, so the two read as one.
    panel.style.background = gone && !fin ? 'transparent' : s.tint || '#f1f1f4';
    put(panel, 1 - o, 0, 0, 1 - 0.04 * o);
    put(inner, clamp(first ? 1 : t / (into * 0.5)) * (1 - clamp(q * 1.3)), (1 - a) * far - glide((t - s.dur) / over) * far, 0, 1 + (s.zoom ?? 0.02) * clamp(t / s.dur));
    const swap = (e, i, x, rise = 26) => put(e, clamp(i * 1.4) * (1 - x), 0, (1 - i) * rise - x * rise * 0.7);
    parts.forEach((p, k) => {
      const same = !first && line(prev, k) === line(s, k), keep = !fin && line(next, k) === line(s, k);
      swap(p, gone && keep ? 0 : first || same ? 1 : out5((t - 0.08 - k * 0.04) / 0.42), clamp((t - s.dur) / 0.14));
    });
    caps.forEach(({ at, c, words }, k) => {
      const end = caps[k + 1]?.at;
      const same = !first && at === 0 && lines(prev)?.at(-1)?.[1] === words, keep = end === undefined && !fin && lines(next)?.[0]?.[1] === words;
      const i = gone && keep ? 0 : (first || same) && at === 0 ? 1 : out5((t - at - (at ? 0 : 0.12)) / 0.4);
      swap(c, i, clamp((t - (end === undefined ? s.dur : end - 0.14)) / 0.14), 18);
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
    // `subs` are lines that take turns under the headline, timed like captions. They need a transition.
    const subs = (s.subs || []).map(([at, str]) => { const c = el('div', 'sub muted', str, { gridArea: '1 / 1', fontSize: 40 }); return { at, c, words: str }; });
    text.append(...parts); node.append(text);
    if (subs.length) text.appendChild(el('div', '', '', { display: 'grid' })).append(...subs.map((x) => x.c));
    if (s.leave) return gliding(s, panel, inn, text, parts, subs, b);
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
  const caps = (s.caps || []).map(([at, str]) => { const c = el('div', 'cap', `<div>${str}</div>`, { top: P.y + P.h + 44 }); node.append(c); fitLine(c.firstChild); return { at, c, words: str }; });
  if (s.leave) return gliding(s, panel, inn, text, parts, caps, b);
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
const bug = S.w > S.h ? root.appendChild(el('div', 'abs', logo(40), { left: S.scenes[0].said ? 72 : 110, bottom: 84 })) : null;
return (t) => {
  run(t);
  if (!bug) return;
  let v = 1;
  for (const s of S.scenes) if (s.type !== 'game') v = Math.min(v, Math.max(1 - clamp((t - s.t0 + 0.1) / 0.25), s.type === 'end' ? 0 : clamp((t - s.t0 - s.dur - 0.1) / 0.3)));
  bug.style.opacity = v;
};
};
