// Hands-free feedback: the pill that shows what was heard and what will happen, and the
// highlights it puts on the board. Events come from compose/voice.mjs, in seconds.

const vIcon = (n) => `<svg class="vi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${S.icons[n] ?? S.icons.choose}</svg>`;
/** A transcript as the pill shows it: no closing period. */
const vWords = (s) => s.replace(/[.]+$/, '');
const V_OTHER = { cancel: ['x', 'Cancelled'], confirm: ['yes', 'Okay'], undo: ['undo', 'Undone'], help: ['q', 'Say a move'], pause: ['micoff', 'Paused'] };

/**
 * The pill, centered in a strip of `w`×`h` at (x, y) inside `parent`. `size` is its text size in px.
 * `idle` keeps a small "Listening" pill up between commands. `compact` drops the heard line and Cancel.
 * Returns { el, tallest, draw(t) }.
 */
function voicePill(parent, events, { x = 0, y = 0, w, h, size = 40, idle = true, compact = false, align = 'center' }) {
  const dock = parent.appendChild(el('div', 'v-dock', '', { left: x, top: y, width: w, height: h, fontSize: size }));
  const shell = dock.appendChild(el('div', 'v-pill'));
  const maxW = w;
  const faces = [];
  const row = (...kids) => { const r = el('div', 'v-row'); r.append(...kids.filter(Boolean)); return r; };
  const badge = (n, cls = '') => el('span', 'v-badge ' + cls, vIcon(n));
  const text = (a, b) => { const d = el('div', 'v-tx'); d.append(txt('b', '', a)); if (b && !compact) d.append(txt('span', '', `“${vWords(b)}”`)); return d; };
  const wave = () => el('span', 'v-wave', '<i></i>'.repeat(5));
  const chips = (opts) => { const d = el('div', 'v-opts'); opts.forEach((o, i) => { const c = d.appendChild(el('span', 'v-opt', `<em>${i + 1}</em>`)); c.append(txt('span', '', o.label)); }); return d; };

  /** One state of the pill from `t0` to `t1`. */
  function face(t0, t1, kind, body, o = {}) {
    const f = shell.appendChild(el('div', 'v-face v-' + kind));
    f.append(body);
    let k = 1;
    f.style.maxWidth = 'none';
    while (f.offsetWidth > maxW && k > 0.8) { k -= 0.04; f.style.fontSize = k + 'em'; }
    if (f.offsetWidth > maxW) { f.style.maxWidth = maxW + 'px'; f.classList.add('v-wrap'); }
    const it = { t0, t1, kind, f, w: f.offsetWidth, h: f.offsetHeight, ...o };
    faces.push(it);
    return it;
  }
  /** Words that arrive as they are spoken. The pill grows with them. */
  function hearing(u, t1, below) {
    const said = el('b', 'v-said'), wv = wave();
    const words = u.words.map(([wd], i) => { if (i) said.append(' '); return said.appendChild(txt('span', '', i === u.words.length - 1 ? vWords(wd) : wd)); });
    const top = row(wv, said);
    let body = top;
    if (below) { body = el('div', 'v-col'); body.append(top, below); }
    const it = face(u.t, t1, below ? 'ask' : 'hear', body, { u, below });
    const bars = [...wv.children];
    // Width after each word.
    const widths = words.map((_, i) => { words.forEach((s, j) => (s.style.display = j <= i ? '' : 'none')); return it.f.offsetWidth; });
    words.forEach((s) => (s.style.display = ''));
    const when = (i) => (i === 0 ? u.t : u.t + Math.max(0, u.words[i][1] - 0.03));
    const room = (i) => Math.max(u.t, when(i) - 0.08); // the pill makes room just before each word
    it.width = (t) => {
      let cur = widths[0];
      for (let i = 1; i < widths.length && t >= room(i); i++) cur = lerp(cur, widths[i], out((t - room(i)) / 0.14));
      return cur;
    };
    it.draw = (t) => {
      const lt = t - u.t, fr = Math.floor(lt * 30);
      words.forEach((s, i) => { const a = out((t - when(i)) / 0.12); s.style.opacity = a; s.style.transform = `translateY(${(1 - a) * 0.25}em)`; });
      bars.forEach((b, i) => {
        const v = lt < 0 ? 0 : u.level[Math.max(0, fr - Math.abs(i - 2))] ?? 0, shapeK = [0.55, 0.85, 1, 0.85, 0.55][i];
        const wob = 0.75 + 0.25 * Math.sin(lt * 17 + i * 2.1);
        b.style.transform = `scaleY(${0.16 + 0.84 * clamp(v * shapeK * wob * 1.25)})`;
      });
    };
    return it;
  }

  const rest = (t0, t1) => { if (idle && t1 - t0 > 0.01) face(t0, t1, 'idle', row(el('span', 'v-mic', vIcon('mic')), txt('span', '', 'Listening'))); };
  let free = -1e3;
  const byK = new Map(events.map((e) => [e.k, e]));
  for (const [i, e] of events.entries()) {
    const next = events[i + 1], q = e.answers !== undefined ? byK.get(e.answers) : null;
    const until = next ? Math.min(e.until, next.t) : e.until;
    if (e.t > free) rest(free, e.t);
    if (q) {
      const c = chips(q.options), pick = q.options.findIndex((o) => o.label === e.label);
      const it = hearing(e, e.at, c), base = it.draw;
      it.draw = (t) => { base(t); [...c.children].forEach((ch, j) => { const on = t > e.t + e.dur * 0.6 && pick >= 0; ch.classList.toggle('on', on && j === pick); ch.style.opacity = on && j !== pick ? 0.35 : 1; }); };
    } else hearing(e, e.at);

    if (e.status === 'go') {
      const ring = el('span', 'v-ring', `<svg class="v-arc" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" class="bg"/><circle cx="20" cy="20" r="18" class="fg" pathLength="1" stroke-dasharray="1 1"/></svg>${vIcon(e.icon)}`);
      const stopAt = e.cut ? e.cut.t : e.end;
      const cancel = compact ? null : txt('span', 'v-btn', 'Cancel');
      const arc = ring.querySelector('.fg');
      face(e.at, stopAt, 'go', row(ring, text(e.label, e.heard), cancel), { draw: (t) => { arc.style.strokeDashoffset = clamp((t - e.at) / e.span); } });
      if (e.cut) hearing(e.cut, e.cut.at);
      if (e.cut?.kind === 'cancel') face(e.end, until, 'miss', row(badge('x', 'dim'), text('Cancelled', e.cut.heard)));
      else {
        const b = badge('yes', 'ok'), p = b.querySelector('path');
        p.setAttribute('pathLength', 1); p.style.strokeDasharray = '1 1';
        face(e.end, until, 'done', row(b, text(e.done)), { draw: (t) => { p.style.strokeDashoffset = 1 - out((t - e.end - 0.06) / 0.3); b.style.transform = `scale(${0.6 + 0.4 * back((t - e.end) / 0.35, 2)})`; } });
      }
    } else if (e.status === 'ask') {
      const c = chips(e.options), body = el('div', 'v-col');
      body.append(row(badge('q'), text('Which one?', e.heard)), c);
      face(e.at, until, 'ask', body, { draw: (t) => [...c.children].forEach((ch, j) => { const a = (t - e.at - 0.1 - j * 0.09) / 0.35; put(ch, clamp(a * 2), 0, (1 - out5(a)) * size * 0.5, 0.85 + 0.15 * back(a)); }) });
    } else if (e.status === 'miss') face(e.at, until, 'miss', row(badge('x', 'dim'), text('That move isn’t available', e.heard)), { shake: true });
    else { const [n, l] = V_OTHER[e.status] ?? V_OTHER.confirm; face(e.at, until, 'miss', row(badge(n, 'dim'), text(l, e.heard))); }
    free = Math.max(free, until);
  }
  rest(free, 1e6);

  const MORPH = 0.34;
  const wOf = (f, t) => (f.width ? f.width(t) : f.w);
  /** Height of the tallest state. */
  const tallest = Math.max(0, ...faces.map((f) => f.h));
  return { el: dock, tallest, fit(H) { h = S.look?.pill?.h ?? H; dock.style.height = h + 'px'; }, draw(t) {
    let i = -1;
    for (let j = 0; j < faces.length; j++) if (t >= faces[j].t0 && t < faces[j].t1) i = j;
    const f = faces[i];
    if (!f) {
      // Without an idle pill, the last state shrinks away.
      const g = faces.findLast((g) => g.t1 <= t && t - g.t1 < 0.25);
      for (const g2 of faces) g2.f.style.display = g2 === g ? 'block' : 'none';
      if (!g) { shell.style.visibility = 'hidden'; return; }
      const a = io((t - g.t1) / 0.25);
      place(g.w, g.h, 1 - a, 1 - 0.1 * a, 0);
      g.f.style.opacity = 1; g.f.style.transform = 'translate(-50%,-50%)';
      return;
    }
    const prev = faces[i - 1] && Math.abs(faces[i - 1].t1 - f.t0) < 0.02 ? faces[i - 1] : null;
    const lt = t - f.t0, a = out5(lt / MORPH), grow = back(lt / MORPH, 1.1);
    const W = wOf(f, t), H = f.h;
    const shake = f.shake ? Math.sin(lt * 40) * size * 0.22 * (1 - clamp(lt / 0.4)) : 0;
    if (prev) place(lerp(wOf(prev, prev.t1), W, grow), lerp(prev.h, H, grow), 1, 1, shake);
    else place(W, H, clamp(lt / 0.15), 0.85 + 0.15 * back(lt / 0.35), shake);
    // The old state leaves before the new one arrives. Answering a question keeps its choices in place.
    const keep = prev && f.below, gone = prev ? clamp(lt / 0.07) : 1, come = prev ? clamp((lt - 0.07) / 0.14) : 1, rise = prev ? (1 - out5((lt - 0.07) / 0.3)) * size * 0.45 : 0;
    const lift = (r, o, y) => { r.style.opacity = o; r.style.transform = `translateY(${y}px)`; };
    for (const g of faces) {
      const r = g.kind === 'ask' ? g.f.querySelector('.v-row') : null;
      if (r) lift(r, 1, 0);
      if (g === f) {
        g.f.style.display = 'block'; g.f.style.opacity = keep ? 1 : come;
        g.f.style.transform = g.width && g.kind === 'hear' ? `translate(${-W / 2}px,-50%) translateY(${rise}px)` : `translate(-50%,-50%) translateY(${keep ? 0 : rise}px)`;
        if (keep) { lift(r, come, rise); g.below.style.visibility = gone < 1 ? 'hidden' : 'visible'; }
        g.draw?.(t);
      } else if (g === prev && gone < 1) {
        g.f.style.display = 'block'; g.f.style.opacity = keep ? 1 : 1 - gone;
        g.f.style.transform = `translate(${-wOf(g, g.t1) / 2}px,-50%) translateY(${keep ? 0 : -gone * size * 0.3}px)`;
        if (keep) lift(r, 1 - gone, -gone * size * 0.3);
      } else g.f.style.display = 'none';
    }
  } };
  function place(W, H, o, s, dx) {
    shell.style.visibility = 'visible';
    shell.style.width = W + 'px'; shell.style.height = H + 'px';
    const top = align === 'top' ? 0 : align === 'bottom' ? h - H : (h - H) / 2;
    shell.style.transform = `translate(${(w - W) / 2 + dx}px,${top}px) scale(${s})`;
    shell.style.opacity = o;
  }
}

/** Brightness (0-1) of the band just outside a 0-1 box of an image, where a highlight's shadow falls. */
function voiceTone(img, [bx, by, bw, bh]) {
  const N = 24, g = (voiceTone.g ??= Object.assign(document.createElement('canvas'), { width: N, height: N }).getContext('2d', { willReadFrequently: true }));
  const W = img.naturalWidth, H = img.naturalHeight, m = Math.min(bw * W, bh * H) * 0.3;
  const x0 = Math.max(0, bx * W - m), y0 = Math.max(0, by * H - m), x1 = Math.min(W, (bx + bw) * W + m), y1 = Math.min(H, (by + bh) * H + m);
  if (x1 - x0 < 1 || y1 - y0 < 1) return 1;
  g.clearRect(0, 0, N, N); g.drawImage(img, x0, y0, x1 - x0, y1 - y0, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N).data, ys = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = x0 + ((i + 0.5) / N) * (x1 - x0), y = y0 + ((j + 0.5) / N) * (y1 - y0), o = (j * N + i) * 4;
    if (x > bx * W && x < (bx + bw) * W && y > by * H && y < (by + bh) * H) continue;
    ys.push((0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]) / 255);
  }
  ys.sort((a, b) => a - b);
  return ys.length ? ys[ys.length >> 1] : 1; // the median ignores outlines and grid lines
}

/**
 * Highlights for the same events over footage: the pill's ink, with a soft shadow on every side.
 * `map(box)` turns a 0-1 box of the take into { x, y, w, h } pixels inside `parent`. `k` scales line widths.
 * `dark` (true or false) fixes the tone; otherwise draw.tone(at) reads it from the footage.
 * `calm` drops the pulse and scaling, as reduced motion would. Returns draw(t).
 */
function voiceMarks(parent, events, map, k = 1, { dark, calm = false } = {}) {
  const NS = 'http://www.w3.org/2000/svg';
  const layer = parent.appendChild(el('div', 'v-marks'));
  const u = 1.6 * k; // one CSS pixel of a phone, in pixels here
  layer.style.setProperty('--u', u + 'px');
  const items = [], tones = [];
  const mid = (b) => [b.x + b.w / 2, b.y + b.h / 2];
  const radius = (b, round) => (round ? Math.min(b.w, b.h) / 2 : Math.min(Math.min(b.w, b.h) * 0.2, 14 * u));
  const tone = (e, boxes, t) => {
    const set = (on) => e.classList.toggle('v-dark', !!on);
    if (dark !== undefined) set(dark);
    else tones.push(async (at) => { const img = await at(Math.max(0, t)); set(boxes.reduce((s, b) => s + voiceTone(img, b), 0) / boxes.length < 0.45); });
  };

  function mark(box, cls, t0, t1, { round, n, burst, lag = 0 } = {}) {
    const b = map(box), e = 1.5 * u;
    // Small targets get a tighter shadow and large ones a wider one.
    const s = Math.max(0.7, Math.min(1.4, Math.min(b.w, b.h) / (44 * u)));
    const at = { left: b.x - e, top: b.y - e, width: b.w + 2 * e, height: b.h + 2 * e, borderRadius: radius(b, round) + e };
    const d = layer.appendChild(el('div', 'v-mark ' + cls, '<i class="v-glow"></i><i class="v-edge"></i>', at));
    d.style.setProperty('--s', s * u + 'px');
    const glow = d.firstChild;
    const inset = round ? 0.12 : 0.04, num = n ? layer.appendChild(txt('div', 'v-num', n, { left: Math.max(15 * u, b.x + b.w * inset), top: Math.max(15 * u, b.y + b.h * inset) })) : null;
    const wave = burst && !calm ? layer.appendChild(el('div', 'v-burst', '', at)) : null;
    if (wave) wave.style.setProperty('--s', s * u + 'px');
    tone(d, [box], t0); if (wave) tone(wave, [box], t0);
    items.push((t) => {
      if (wave) {
        const w = (t - t1) / 0.5;
        wave.style.display = w >= 0 && w < 1 ? 'block' : 'none';
        if (w >= 0 && w < 1) { const g = 14 * s * u * out(w); wave.style.opacity = 1 - w; Object.assign(wave.style, { left: at.left - g + 'px', top: at.top - g + 'px', width: at.width + 2 * g + 'px', height: at.height + 2 * g + 'px', borderRadius: at.borderRadius + g + 'px' }); }
      }
      const lt = t - t0 - lag, vis = lt >= 0 && t < t1 + 0.2;
      d.style.display = vis ? 'block' : 'none';
      if (num) num.style.display = vis ? 'grid' : 'none';
      if (!vis) return;
      const a = calm ? 1 : out5(lt / 0.4), q = clamp((t - t1) / 0.2);
      // A gentle pulse every 1.2 seconds, starting at full strength.
      glow.style.opacity = calm ? 1 : 0.8 + 0.2 * Math.cos((lt / 1.2) * 2 * Math.PI);
      d.style.opacity = clamp(lt / 0.2) * (1 - q);
      d.style.transform = `scale(${1.12 - 0.12 * a})`;
      if (num) { num.style.opacity = clamp(lt / 0.12) * (1 - q); num.style.transform = `translate(-50%,-50%) scale(${calm ? 1 : back((lt - 0.05) / 0.35, 1.6)})`; }
    });
  }
  /** An arrow from the piece to where it lands. */
  function path(s, t0, t1) {
    const pts = [s.from, ...(s.via ?? []), s.to].map((b) => mid(map(b)));
    const A = map(s.from), Z = map(s.to), ra = Math.min(A.w, A.h) * 0.42, rz = Math.min(Z.w, Z.h) * 0.42;
    const trim = (p, q, r) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, u = Math.min(r, L * 0.4) / L; return [lerp(p[0], q[0], u), lerp(p[1], q[1], u)]; };
    const dist = Math.hypot(pts.at(-1)[0] - pts[0][0], pts.at(-1)[1] - pts[0][1]);
    if (dist < ra + rz + 10 * k) return;
    pts[0] = trim(pts[0], pts[1], ra); pts[pts.length - 1] = trim(pts.at(-1), pts.at(-2), rz);
    let d, end = pts.at(-1), before = pts.at(-2);
    const [p0, pz] = [pts[0], pts.at(-1)];
    const straight = pts.every((p) => Math.abs((pz[0] - p0[0]) * (p[1] - p0[1]) - (pz[1] - p0[1]) * (p[0] - p0[0])) / (dist || 1) < 6);
    if (straight) {
      // A gentle arc.
      const [p, q] = [p0, pz], dx = q[0] - p[0], dy = q[1] - p[1], bend = 0.16 * (dx >= 0 ? -1 : 1);
      before = [(p[0] + q[0]) / 2 - dy * bend, (p[1] + q[1]) / 2 + dx * bend];
      d = `M${p} Q${before} ${q}`;
    } else {
      // Rounded corners through the waypoints.
      d = 'M' + pts[0];
      for (let i = 1; i < pts.length - 1; i++) {
        const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
        d += ` L${lerp(b[0], a[0], 0.3)},${lerp(b[1], a[1], 0.3)} Q${b} ${lerp(b[0], c[0], 0.3)},${lerp(b[1], c[1], 0.3)}`;
      }
      d += ' L' + end;
    }
    const ang = Math.atan2(end[1] - before[1], end[0] - before[0]), hl = 11 * u;
    const head = `M${end[0] - hl * Math.cos(ang - 0.65)},${end[1] - hl * Math.sin(ang - 0.65)} L${end} L${end[0] - hl * Math.cos(ang + 0.65)},${end[1] - hl * Math.sin(ang + 0.65)}`;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'v-path');
    svg.innerHTML = ['halo', 'ink'].map((c) => `<g class="${c}"><path class="ln" d="${d}" pathLength="1" stroke-dasharray="1 1"/><path class="hd" d="${head}"/></g>`).join('');
    layer.prepend(svg);
    tone(svg, [s.from, ...(s.via ?? []), s.to], t0);
    const lns = svg.querySelectorAll('.ln'), hds = svg.querySelectorAll('.hd');
    items.push((t) => {
      const lt = t - t0 - 0.1, vis = lt >= 0 && t < t1 + 0.2;
      svg.style.display = vis ? 'block' : 'none';
      if (!vis) return;
      const a = calm ? 1 : io(lt / 0.4);
      svg.style.opacity = (calm ? clamp(lt / 0.2) : 1) * (1 - clamp((t - t1) / 0.2));
      lns.forEach((l) => (l.style.strokeDashoffset = 1 - a));
      hds.forEach((h) => (h.style.opacity = clamp((a - 0.85) / 0.15)));
    });
  }

  events.forEach((e, i) => {
    const next = events[i + 1];
    if (e.status === 'go' && e.spots) {
      const s = e.spots, played = e.cut?.kind !== 'cancel', t1 = e.end;
      if (s.from) mark(s.from, 'from', e.at, t1, { round: s.round });
      if (s.to) mark(s.to, s.from ? 'to' : 'from', e.at, t1, { round: s.round, burst: played, lag: s.from ? 0.3 : 0 });
      for (const b of s.also ?? []) mark(b, 'from', e.at, t1, { round: s.round, burst: played, lag: 0.06 });
      if (s.from && s.to) path(s, e.at, t1);
    }
    if (e.status === 'ask') {
      const spot = (o) => o.spots && (o.spots.from ?? o.spots.to);
      // Choices that start from one piece are numbered where they land.
      const keys = e.options.map((o) => String(spot(o)));
      e.options.forEach((o, j) => {
        if (!spot(o)) return;
        const shared = keys.filter((x) => x === keys[j]).length > 1;
        const b = (shared ? o.spots.to : null) ?? spot(o);
        const chosen = next?.answers === e.k && next.label === o.label;
        mark(b, 'from', e.at, chosen ? next.at : e.until, { round: o.spots.round, n: j + 1, lag: 0.1 + j * 0.09 });
      });
    }
  });
  const draw = (t) => { for (const f of items) f(t); };
  /** Reads whether each highlight sits on something dark. `at(t)` resolves to the whole frame shown at t. */
  draw.tone = (at) => Promise.all(tones.map((f) => f(at)));
  return draw;
}

/** One pill for every scene or layer that has commands. `S.look.pill` moves or restyles it. */
function voiceTrack(parent, scenes, o) {
  const all = [];
  const shift = (e, d, k) => ({ ...e, k: `${k}:${e.k}`, answers: e.answers === undefined ? undefined : `${k}:${e.answers}`, t: e.t + d, at: e.at + d, end: e.end + d, until: e.until + d,
    cut: e.cut && { ...e.cut, t: e.cut.t + d, at: e.cut.at + d } });
  scenes.forEach((s, k) => [s, ...(s.layers ?? [])].forEach((c, j) => {
    for (const e of c.voice || []) {
      const v = shift(e, s.t0 + Math.max(0, c.at ?? 0), `${k}.${j}`), z = s.t0 + s.dur;
      if (v.t >= z) continue;
      v.at = Math.min(v.at, z); v.end = Math.min(v.end, z); v.until = Math.min(v.until, z);
      if (v.cut) v.cut.at = Math.min(v.cut.at, z);
      all.push(v);
    }
  }));
  if (S.look?.pill === false) return null;
  all.sort((a, b) => a.t - b.t);
  // Across a cut, the last answer holds until the next line, so the pill never blinks.
  const last = scenes.at(-1), fin = last ? last.t0 + last.dur : 0;
  all.forEach((e, i) => {
    const n = all[i + 1];
    if (n ? n.k.split(':')[0] !== e.k.split(':')[0] && n.t - e.until < 1 : fin - e.until < 1) e.until = n ? n.t : 1e3;
  });
  return voicePill(parent, all, { ...o, ...(S.look?.pill ?? {}) });
}
