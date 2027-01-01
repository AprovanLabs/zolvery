// Shared by every layout: easing, elements, the board that shows footage, and the end card.
const root = document.getElementById('root');
const clamp = (x) => Math.max(0, Math.min(1, x));
const out = (x) => 1 - (1 - clamp(x)) ** 3;
const out5 = (x) => 1 - (1 - clamp(x)) ** 5;
const io = (x) => { x = clamp(x); return x < .5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2; };
const back = (x, c = 1.5) => { x = clamp(x); return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2; };
const lerp = (a, b, t) => a + (b - a) * t;
const el = (tag, cls, html, st = {}) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; for (const k in st) e.style[k] = typeof st[k] === 'number' ? st[k] + 'px' : st[k]; return e; };
const txt = (tag, cls, s, st) => { const e = el(tag, cls, null, st); e.textContent = s; return e; };
const put = (e, o, x = 0, y = 0, s = 1, r = 0, sk = 0) => {
  e.style.opacity = o; e.style.visibility = o <= 0.001 ? 'hidden' : 'visible';
  e.style.transform = `translate(${x}px,${y}px)${r || sk ? ` rotate(${r}deg) skewX(${sk}deg)` : ''} scale(${s})`;
};
const LAYOUTS = {};
let S, pending = [], issues = [], drawAll = () => {};

const logo = (size) => `<div class="logo" style="font-size:${size}px">${S.mark}<span>Zolvery</span></div>`;
const icon = (slug) => `<img src="/i/${slug}">`;
/** The label above a headline: a game's icon and name, a kicker, or a feature with an outlined badge. */
function label(s, size) {
  const st = size ? { fontSize: size } : {};
  if (s.tag) return el('div', 'beta', `${s.tag} <b>${s.badge ?? 'Beta'}</b>`, st);
  if (s.kicker) return el('div', 'gname kicker', `${s.kicker}${s.badge ? `<span class="badge">${s.badge}</span>` : ''}`, st);
  const e = el('div', 'gname', icon(s.slug) + '<span></span>', st);
  e.lastChild.textContent = s.name;
  return e;
}
const hasLabel = (s) => !!(s.tag || s.kicker || s.slug);

// ---- The board

const shape = (c) => { const [, , cw, ch] = c.crop || [0, 0, 1, 1]; return (c.w * cw) / (c.h * ch); };
const srcAt = (take, f) => `/w/takes/${take}/${String(f).padStart(5, '0')}.jpg`;

/** Source frame of a clip `t` seconds in, unrounded. seg is [[from, to, speed], ...]. */
function frameAt(c, t) {
  let f = t * 30 + 1e-6;
  for (const [a, b, sp] of c.seg) { const d = (b - a) / sp; if (f < d) return Math.max(a, Math.min(b, a + f * sp)); f -= d; }
  return c.seg.at(-1)[1];
}
function camAt(cam, t) {
  let c = { z: 1, x: .5, y: .5 };
  for (const k of cam) {
    if (t < k.t) break;
    const u = k.over <= 0 ? 1 : io((t - k.t) / k.over);
    c = { z: lerp(c.z, k.z, u), x: lerp(c.x, k.x, u), y: lerp(c.y, k.y, u) };
  }
  return c;
}
/** Size of a clip fitted inside maxW×maxH, with its optional inner margin `inset` (share of width). */
function fit(c, maxW, maxH) {
  const [, , cw, ch] = c.crop || [0, 0, 1, 1];
  const w0 = c.w * cw, h0 = c.h * ch, e = (c.inset || 0) * w0;
  const k = c.aspect ? Math.min(maxW / c.aspect, maxH) : Math.min(maxW / (w0 + 2 * e), maxH / (h0 + 2 * e));
  return c.aspect ? { w: k * c.aspect, h: k, e: 0 } : { w: (w0 + 2 * e) * k, h: (h0 + 2 * e) * k, e: e * k };
}
function edgeColor(img, c, box) {
  const [cx, cy] = c.crop || [0, 0];
  const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
  g.drawImage(img, cx * img.naturalWidth + 8, cy * img.naturalHeight + 8, 4, 4, 0, 0, 1, 1);
  const [r, gg, b] = g.getImageData(0, 0, 1, 1).data;
  box.style.background = `rgb(${r},${gg},${b})`;
}

/**
 * Shows a clip or still in a card of w×h at (x, y). Footage fills the card.
 * c.fx/c.fy anchor it (0-1), c.focus centers a point, c.cam moves a camera, c.ring outlines a region.
 */
function board(parent, c, { x = 0, y = 0, w, h, e = 0, radius = 24, shadow }) {
  const [cx, cy, cw, ch] = c.crop || [0, 0, 1, 1];
  const vw = w - 2 * e, vh = h - 2 * e, ar = shape(c);
  const iw = (ar > vw / vh ? vh * ar : vw), ih = iw / ar;
  const card = el('div', 'card', '', { left: x, top: y, width: w, height: h, borderRadius: c.round ? '50%' : (c.radius ?? radius) });
  if (shadow) card.style.boxShadow = shadow;
  if (c.bare) card.style.boxShadow = 'none';
  const view = el('div', 'view', '', { left: e, top: e, width: vw, height: vh });
  const cam = el('div', 'cam', '', { width: iw, height: ih });
  const img = el('img', '', null, { width: iw / cw, height: ih / ch, left: -(cx / cw) * iw, top: -(cy / ch) * ih });
  cam.append(img); view.append(cam); card.append(view); parent.append(card);
  const X = (u) => ((u - cx) / cw) * iw, Y = (v) => ((v - cy) / ch) * ih;
  const keep = (v, lo) => Math.min(0, Math.max(lo, v));
  let ox = (vw - iw) * (c.fx ?? .5), oy = (vh - ih) * (c.fy ?? .5);
  if (c.focus) { ox = keep(vw / 2 - c.focus[0] * iw, vw - iw); oy = keep(vh / 2 - c.focus[1] * ih, vh - ih); }
  cam.style.transform = `translate(${ox}px,${oy}px)`;

  const taps = (c.taps || []).map((p) => { const d = el('div', 'tap', '', { left: X(p.x), top: Y(p.y), display: 'none' }); cam.append(d); return { t: p.t, d }; });
  const finger = c.drags?.length ? cam.appendChild(el('div', 'finger', '', { display: 'none' })) : null;
  let ring;
  if (c.ring) { const [rx, ry, rw, rh] = c.ring; ring = cam.appendChild(el('div', 'ring', '', { left: X(rx) - 8, top: Y(ry) - 8, width: (rw / cw) * iw + 16, height: (rh / ch) * ih + 16 })); }
  const marks = c.voice?.length ? voiceMarks(cam, c.voice, ([bx, by, bw, bh]) => ({ x: X(bx), y: Y(by), w: (bw / cw) * iw, h: (bh / ch) * ih }), c.marks ?? Math.max(0.6, Math.min(1.25, Math.max(vw, vh) / 800)), { dark: c.dark, calm: c.calm }) : null;
  if (marks) {
    // Shadows may spill past the edge when the whole frame shows.
    if (!c.crop?.some((v, i) => v !== (i < 2 ? 0 : 1)) && !c.cam?.length && !c.round && iw - vw < 1 && ih - vh < 1) {
      card.style.overflow = view.style.overflow = 'visible'; img.style.borderRadius = e ? 0 : card.style.borderRadius;
    }
    const seen = {};
    pending.push(marks.tone((t) => { const src = c.src || srcAt(c.take, Math.floor(frameAt(c, t))); return (seen[src] ??= (async () => { const i = new Image(); i.src = src; await i.decode(); return i; })()); }).catch(() => {}));
  }
  const tapSize = Math.max(40, Math.min(60, Math.min(vw, vh) * 0.07));
  let cur = -1;
  const show = (src) => {
    const first = cur < 0;
    img.src = src;
    pending.push(img.decode().then(() => { if (first && c.inset) edgeColor(img, c, card); }).catch(() => console.error('missing frame ' + src)));
  };
  if (c.src) show(c.src);
  return { card, draw(t) {
    t = Math.max(0, t);
    const ff = c.src ? 0 : frameAt(c, t), f = Math.floor(ff);
    if (!c.src && f !== cur) { show(srcAt(c.take, f)); cur = f; }
    let z = 1;
    if (c.cam?.length) {
      const k = camAt(c.cam, t); z = k.z;
      cam.style.transform = `translate(${keep(vw / 2 - X(k.x) * z, vw - iw * z)}px,${keep(vh / 2 - Y(k.y) * z, vh - ih * z)}px) scale(${z})`;
    }
    for (const { t: t0, d } of taps) {
      const a = (t - t0) / 0.43;
      if (a < 0 || a > 1) { d.style.display = 'none'; continue; }
      d.style.display = 'block'; d.style.width = d.style.height = (tapSize * (1 + 0.9 * out(a))) / z + 'px'; d.style.opacity = 1 - a;
    }
    if (finger) {
      finger.style.display = 'none';
      for (const d of c.drags) {
        if (ff < d[0][0] || ff > d.at(-1)[0] + 3) continue;
        let p = d[0]; for (const q of d) { if (q[0] > ff) break; p = q; }
        Object.assign(finger.style, { display: 'block', left: X(p[1]) + 'px', top: Y(p[2]) + 'px', opacity: ff > d.at(-1)[0] ? 1 - (ff - d.at(-1)[0]) / 3 : 1 });
      }
    }
    marks?.(t);
    if (ring) { const a = out5((t - (c.ringAt ?? 0.5)) / 0.4); put(ring, a, 0, 0, 1.25 - 0.25 * a); }
  } };
}
/** Clips and HTML placed freely in a W×H box. */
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
/** A board centered in a W×H box. */
function centered(parent, c, W, H, pad, o = {}) {
  const F = c.cover ? { w: W, h: H, e: 0 } : fit(c, W - 2 * pad, H - 2 * pad);
  return board(parent, c, { ...F, x: (W - F.w) / 2, y: (H - F.h) / 2, ...o });
}

// ---- The end card

/** The closing card of every video: the logo draws on, then the lines rise in under it. */
function endcard(s, node) {
  const V = S.h > S.w, N = V && s.narrow;
  // Sizes are drawn for a 1080px short side.
  const e = el('div', 'end', '', { gap: V ? 44 : 36, paddingBottom: V && s.url !== false ? 200 : 0, zoom: String(Math.min(S.w, S.h) / 1080) }); node.append(e);
  const tag = hasLabel(s) ? label(s, N ? 54 : V ? 46 : 40) : null;
  const size = N ? 72 : V ? 76 : 68;
  const head = s.head ? el('h2', '', s.head, { fontSize: size, maxWidth: N ? 780 : V ? 900 : 1400, fontWeight: '750', lineHeight: N ? '1.1' : '1.04' }) : null;
  const parts = [
    el('div', '', logo(140)), tag, head,
    s.url === false ? null : el('div', 'pill', s.url || 'zolvery.com', { fontSize: V ? 60 : 52, marginTop: 8 }),
    el('div', 'muted', s.sub, { fontSize: V ? 40 : 36, fontWeight: '500', maxWidth: N ? 780 : V ? 960 : 900, lineHeight: '1.3', textWrap: 'balance' }),
    s.note ? txt('div', 'muted', s.note, { fontSize: V ? 26 : 22, fontWeight: '500', marginTop: -16, color: '#7a7a84' }) : null,
  ].filter(Boolean);
  if (N) parts.forEach((p) => (p.dataset.safe = 1));
  e.append(...parts);
  if (N) {
    // Long game names and lines shrink to stay clear of the button rail.
    if (tag) for (let k = 54; tag.offsetWidth > 780 && k > 34; k -= 2) tag.style.fontSize = k + 'px';
    if (head) for (let k = size; head.offsetHeight > k * 2.3 && k > 50; k -= 2) head.style.fontSize = k + 'px';
  }
  const z = e.querySelector('.z'), dot = e.querySelector('.dot'), r = +dot.getAttribute('r');
  z.style.strokeDasharray = '1 1';
  // Store badges fade in place. They never move or scale.
  const badges = S.stores ? [S.stores.badges, S.stores.credit].map((html) => e.appendChild(el('div', '', html).firstElementChild)) : [];
  return (t) => {
    t -= s.wait ?? 0;
    parts.forEach((p, k) => { const a = out5((t - 0.05 - k * 0.12) / 0.55); put(p, a, 0, (1 - a) * 36, k === 0 ? 0.92 + 0.08 * a : 1); });
    const dr = io((t - 0.1) / 0.5);
    z.style.strokeDashoffset = 1 - dr; z.style.opacity = dr > 0 ? 1 : 0;
    dot.setAttribute('r', Math.max(0, r * back((t - 0.52) / 0.3)));
    for (const b of badges) b.style.opacity = clamp((t - S.stores.at) / 0.4);
  };
}

/** Runs a list of scenes, each overlapping the next by its transition's tail or by `tail(k)` seconds. */
function sequence(make, tail) {
  const n = S.scenes.length;
  const list = S.scenes.map((s, k) => {
    const node = root.appendChild(el('div', 'scene'));
    return { s, node, draw: s.type === 'end' ? endcard(s, node) : make(s, node, k) };
  });
  return (t) => list.forEach(({ s, node, draw }, k) => {
    const lt = t - s.t0, vis = lt >= -1e-6 && (k === n - 1 || lt < s.dur + (s.leave ? s.leave.tail : tail(k === n - 2)));
    node.style.display = vis ? 'block' : 'none';
    if (vis) draw(Math.max(0, lt), k === 0, S.scenes[k - 1], S.scenes[k + 1]);
  });
}

// ---- Entry points

// Short-video apps cover the top tabs, the caption block, and the button rail on the right.
const SAFE = { top: 170, bottom: 1530, left: 80, right: 1000, rail: 930, railTop: 820 };

window.setup = async (spec) => {
  S = spec;
  root.className = 'l-' + S.layout;
  root.style.width = S.w + 'px'; root.style.height = S.h + 'px';
  await Promise.all([400, 500, 650, 800].map((w) => document.fonts.load(`${w} 40px Inter`)));
  drawAll = LAYOUTS[S.layout]() || drawAll;
  if (S.draft) root.append(txt('div', 'draft', S.draft, { fontSize: S.w * 0.05 }));
  if (S.safe && S.h > S.w) {
    const o = root.appendChild(el('div')); o.id = 'safe';
    for (const [x, y, w, h] of [[0, 0, 1080, SAFE.top], [0, SAFE.bottom, 1080, 1920 - SAFE.bottom], [SAFE.rail + 10, SAFE.railTop, 1080 - SAFE.rail - 10, SAFE.bottom - SAFE.railTop], [0, SAFE.top, 60, SAFE.bottom - SAFE.top]]) o.append(el('div', '', '', { left: x, top: y, width: w, height: h }));
  }
  await Promise.all([...pending, ...[...document.images].filter((i) => i.src).map((i) => i.decode().catch(() => console.error('missing image ' + i.src)))]);
  return issues;
};
window.draw = async (t) => {
  pending = [];
  drawAll(t);
  await Promise.all(pending);
  await new Promise((r) => requestAnimationFrame(() => r()));
};
/** Reports text marked data-safe that strays under an app's interface at this moment. */
window.audit = () => {
  const bad = [];
  for (const e of document.querySelectorAll('[data-safe]')) {
    if (e.style.visibility === 'hidden' || e.offsetParent === null || +getComputedStyle(e).opacity < 0.95) continue;
    let r = e.getBoundingClientRect();
    if (e.tagName === 'H1') { const g = document.createRange(); g.selectNodeContents(e); r = g.getBoundingClientRect(); }
    if (r.top < SAFE.top - 12 || r.bottom > SAFE.bottom + 12 || r.left < 56 || r.right > 1024 || (r.bottom > SAFE.railTop && r.right > SAFE.rail + 12))
      bad.push(`"${e.textContent || e.className}" at ${[r.left, r.top, r.right, r.bottom].map(Math.round)} is outside the safe area`);
  }
  return bad;
};
