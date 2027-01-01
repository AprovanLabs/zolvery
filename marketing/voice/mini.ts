// @ts-nocheck
// Mini mode played by voice. Choices come from `describeMini()`, moves go through `playMini()`,
// and every picture is the one `layMini()` and `drawPicture()` make for widgets.
import * as R from 'zolvery/runtime';
import { writeFileSync } from 'node:fs';
import { drawClear, drawPicture } from '../../apps/server/src/previews/scene';
import { SPAN } from '../../packages/kit/src/runtime/mini/check';
import { measure, Pen } from '../../packages/kit/src/runtime/mini/paint';
import { pickMove, reach } from '../../packages/kit/src/runtime/mini/select';
import { sim } from '../capture/sim';
import { config, NAMES } from '../capture/setup';
import { WORK, dir } from '../kit/env.mjs';
import { fromMini } from './describe.mjs';
import { LEGAL, legalTurn, rulesOf } from './legal';
import { pageTake } from './take';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clone = (v) => JSON.parse(JSON.stringify(v));

/**
 * One game in mini mode against computers.
 * seed, strength   the deal and how well opponents play
 * at, level        how many of the player's moves a bot makes first, and how well
 * line             moves of the player's to make first, in place of `at`
 * size             [w, h] of the layout in points
 * wording          'legal' takes shorter labels and paths from legalTurn() where it knows the move
 * reword           (choice, turn) => a shorter label, or fields to change
 * chrome           overrides for the names around the board
 */
export async function miniGame(slug, o = {}) {
  const s = sim(slug);
  if (!R.hasMiniView(s.rules)) throw new Error(`${slug} has no mini mode`);
  const { seed, day } = await config(slug, s.m, { seed: o.seed ?? 1 });
  const room = R.miniRoom(o.size);
  const first = await R.startMini(s.rules, s.m, { seed, day, strength: o.strength ?? 'easy', room: room.room });
  const setup = first.setup;
  const names = ['You', ...NAMES.slice(1)].slice(0, first.frame.seats);
  const chrome = { name: s.m.name, names, people: true, ...o.chrome };
  let now = { game: first.game, frame: first.frame };
  // Parts that take taps keep their room between turns, so the board holds still.
  const keep = new Set(), bare = new Map();
  const note = (f) => {
    for (const t of reach(f.shown, {}).used) keep.add(Math.floor(t / SPAN) * SPAN);
    // What each cell shows with no piece on it.
    f.shown.parts.forEach((p, i) => p.cells?.forEach?.((c, k) => { if (c && !pieceId(c)) bare.set(i * SPAN + k, c); }));
  };
  note(first.frame);

  const g = {
    slug, s, setup, room, chrome, bare,
    get frame() { return now.frame; },
    /** The layout of a frame, with `at`: where each target and fixture is drawn. */
    lay(f = now.frame) { const at = new Map(); return { ...R.layMini(f, setup, room, chrome, { at, keep }), at }; },
    words: (f = now.frame) => R.describeMini(f, { ...chrome, accent: setup.accent }),
    png: (l = g.lay(), k = 3) => drawPicture(l.marks, l.w, l.h, k),
    /** The frame with a selection half made. */
    holding: (held) => ({ ...now.frame, held }),

    async turn() {
      const d = g.words(), t = fromMini(d), sh = now.frame.shown;
      for (const m of t.moves) {
        const pick = sh.picks.find((p) => p.sets?.some((x) => same(pickMove(p, x.set)?.move, m.move)));
        if (pick) m.submit = pick.submit;
        const board = m.targets.every((x) => /grid|track/.test(sh.parts[Math.floor(x / SPAN)]?.kind));
        m.path = m.submit === undefined && board && m.targets.length > 1 ? m.targets : null;
      }
      let context = t.context;
      if (o.wording === 'legal' && LEGAL.includes(slug)) {
        const l = await legalTurn(s, slug, now.game.match);
        const cell = (x) => (typeof x === 'string' ? +/\d+/.exec(x)?.[0] : undefined);
        for (const m of t.moves) {
          const k = l.moves.find((x) => same(x.move, m.move));
          if (!k) continue;
          const extra = d.actions.find((a) => same(a.move, m.move))?.aliases ?? [];
          Object.assign(m, { label: k.label, done: k.done, about: k.about ?? [], text: extra.length ? `${k.text} (also called: ${extra.join(', ')})` : k.text });
          if (k.spots?.from) m.path = [k.spots.from, ...(k.spots.via ?? []), k.spots.to].map(cell);
        }
        if (l.context) context = `${d.status}. ${l.context}`;
      }
      for (const m of t.moves) {
        const r = o.reword?.(m, t, g);
        if (!r) continue;
        Object.assign(m, typeof r === 'string' ? { label: r } : r);
        m.text = `${m.label} (${m.text})`;
      }
      return { slug, game: s.m.name, source: 'mini', rules: rulesOf(slug), context, moves: t.moves };
    },

    /** Plays a move. Returns every moment on the way to the next turn, the last being that turn. */
    async play(move, watch = true) {
      const before = now.game.match;
      const next = await R.playMini(s.rules, s.m, now.game, move, room.room);
      if (next.feel) throw new Error(`${slug}: ${JSON.stringify(move)} was refused: ${next.frame.said ?? next.feel}`);
      const steps = [];
      if (watch) {
        const step = await s.rules.call('move', { match: before, seat: 0, move });
        let m = step.match;
        const seen = [{ seat: 0, move, match: m }];
        for (let i = 0; i < 60 && !m.result && !same(m, next.game.match); i++) {
          if (m.turn.includes(0)) {
            const auto = (await R.showMini(s.rules, s.m, m, 0, { room: room.room })).auto;
            if (!auto) break;
            m = await s.move(m, auto, 0); seen.push({ seat: 0, move: auto, match: m, auto: true });
          } else {
            const b = await R.playBot(s.rules, m);
            if (!b) break;
            m = b.match; seen.push({ ...b.played, match: m });
          }
        }
        if (same(m, next.game.match)) {
          for (const [i, x] of seen.entries()) {
            const last = i === seen.length - 1;
            const frame = last ? next.frame : R.miniFrame(s.m, x.match, 0, await R.showMini(s.rules, s.m, x.match, 0, { room: room.room }), {}, { still: true });
            steps.push({ ...x, frame });
          }
        } else {
          if (next.before) steps.push({ seat: 0, move, match: step.match, frame: next.before });
          steps.push({ seat: next.before ? 1 : 0, move, match: next.game.match, frame: next.frame });
        }
      }
      now = { game: next.game, frame: next.frame };
      note(next.frame);
      return steps;
    },
    /** Makes the player's next move with a bot, to reach a later moment. */
    async ahead(n = 1, level = o.level ?? 'medium') {
      for (let i = 0; i < n && !now.frame.over; i++) await g.play(await s.bot(now.game.match, 0, level), false);
    },
  };
  for (const m of o.line ?? []) await g.play(m, false);
  await g.ahead(o.at ?? 0);
  return g;
}

const mid = (r) => [r.x + r.w / 2, r.y + r.h / 2];
const grow = (r, d) => ({ x: r.x - d, y: r.y - d, w: r.w + 2 * d, h: r.h + 2 * d });
const faceId = (f) => f && (f.card ?? f.domino ?? f.label ?? f.art);
const pieceId = (c) => (c?.piece && !c.faint && !(c.piece.mark && c.piece.seat === undefined) ? JSON.stringify({ ...c.piece, a11y: undefined }) : null);
const countOf = (c) => (pieceId(c) ? c.count ?? 1 : 0);
const bounds = (m) => {
  if (m.box) return { x: m.box[0], y: m.box[1], w: m.box[2], h: m.box[3] };
  if (m.disc) return { x: m.disc[0] - m.disc[2], y: m.disc[1] - m.disc[2], w: m.disc[2] * 2, h: m.disc[2] * 2 };
  if (m.text) { const { x, y, size, text, align } = m.text, w = measure(text, size); return { x: align === 'left' ? x : align === 'right' ? x - w : x - w / 2, y: y - size / 2, w, h: size }; }
  const xs = m.paths.flatMap((p) => p.filter((_, i) => !(i % 2))), ys = m.paths.flatMap((p) => p.filter((_, i) => i % 2));
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};
const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
const union = (rs) => { const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y)); return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y }; };

/**
 * How to move from frame `a` to frame `b`: a picture without the moving things, and their flights.
 * `path` is the way the mover's piece takes, when known.
 */
function between(g, a, b, { path, thrown, cut }) {
  const under = clone(b), flies = [], bursts = [], sounds = [], holes = [];
  const L = g.lay(b), A = g.lay(a);
  const gained = (b.shown.scores ?? []).map((v, k) => v - (a.shown.scores?.[k] ?? v));
  const score = gained[b.me] > 0 && L.marks.find((m) => m.text && m.text.y > L.h - 44 && m.text.text === String(b.shown.scores[b.me]));
  let ms = 0;
  const add = (f) => { flies.push(f); ms = Math.max(ms, (f.delay ?? 0) + f.ms); };
  const sound = (n, force, at) => sounds.push([n, force, Math.max(0, at) / 1000]);
  const sprite = (r, draw, pad = 6) => { const p = new Pen(g.setup.art, g.setup.accent); draw(p, r); const q = grow(r, pad); return { src: cut(p.marks, q), w: q.w, h: q.h }; };
  /** Lifts what is drawn inside `r` out of the picture. */
  const lift = (r, pad = 4, from = L) => {
    const box = grow(r, pad), marks = from.marks.filter((m) => inside(bounds(m), box));
    if (from === L) holes.push(box);
    const q = marks.length ? grow(union(marks.map(bounds)), 3) : box;
    return { src: cut(marks, q), w: q.w, h: q.h, pts: [mid(q)] };
  };

  b.shown.parts.forEach((p, i) => {
    const j = a.shown.parts.findIndex((x) => x.id === p.id && x.kind === p.kind), q = a.shown.parts[j];
    if (!q) return;
    const u = under.shown.parts[i];
    if (p.kind === 'grid' || p.kind === 'track') {
      const lost = [], got = [];
      const R_ = (k) => L.at.get(i * SPAN + k);
      p.cells.forEach((c, k) => {
        if (!R_(k)) return;
        const o = q.cells[k], x = pieceId(o), y = pieceId(c);
        if (x === y) { const d = countOf(c) - countOf(o); if (d > 0) got.push({ k, id: y, c }); if (d < 0) lost.push({ k, id: x, c: o }); return; }
        if (x) lost.push({ k, id: x, c: o });
        if (y) got.push({ k, id: y, c });
      });
      if ((!got.length && !lost.length) || got.length > 4) return;
      const far = (m, n) => { const [x0, y0] = mid(R_(m)), [x1, y1] = mid(R_(n)); return Math.hypot(x1 - x0, y1 - y0); };
      const starts = (k) => (path?.[0] === i * SPAN + k ? 1 : 0), ends = (k) => (path?.at(-1) === i * SPAN + k ? 1 : 0);
      const taken = (k) => lost.some((f) => f.k === k);
      // The mover goes first, and what it knocks away follows.
      got.sort((m, n) => ends(n.k) - ends(m.k) || taken(n.k) - taken(m.k));
      const pairs = [];
      for (const t of got) {
        const from = lost.filter((f) => f.id === t.id && !f.used).sort((m, n) => starts(n.k) - starts(m.k) || far(m.k, t.k) - far(n.k, t.k))[0];
        if (from) { from.used = true; pairs.push({ from, to: t }); }
      }
      const hide = (k) => {
        const c = u.cells[k], o = q.cells[k];
        if (pieceId(o) === pieceId(c) && countOf(c) > 1) c.count = countOf(c) - 1;
        else {
          delete c.piece; delete c.count;
          const e = o && !pieceId(o) ? o : g.bare.get(i * SPAN + k);
          if (e?.piece) Object.assign(c, { piece: e.piece, faint: e.faint });
        }
      };
      const body = (c, r) => sprite(r, (pn, r) => pn.piece(c.piece, ...mid(r), Math.min(r.w, r.h)));
      let land = 0;
      pairs.forEach(({ from, to }, n) => {
        const r0 = R_(from.k), r1 = R_(to.k), back = n > 0 && pairs[0].to.k === from.k;
        const way = starts(from.k) && ends(to.k) && path.length > 2 ? path.map((t) => L.at.get(t)).filter(Boolean) : [r0, r1];
        const dur = back ? 480 : way.length > 2 ? 140 + 120 * (way.length - 1) : 400, delay = back ? land - 60 : 0;
        hide(to.k);
        add({ ...body(to.c, r1), pts: way.map(mid), ms: dur, delay, arc: back ? 40 : 10, lift: back ? 0.35 : 0.25, hop: way.length > 2, tilt: back ? 360 : 0, z: back ? 2 : 3 });
        if (!back) land = Math.max(land, dur);
        sound(back ? 'plop' : 'place', 0.85, delay + dur - 60);
      });
      for (const f of lost) {
        if (!got.some((t) => t.k === f.k)) continue;
        const r = R_(f.k), [x, y] = mid(r), at = Math.max(0, land - 90);
        bursts.push({ x, y, r: r.w / 2, delay: at });
        sound('smack', 0.9, at);
        if (!f.used) add({ ...body(f.c, r), kind: 'gone', pts: [mid(r)], ms: 320, delay: at, z: 2 });
      }
      for (const t of got) if (!pairs.some((x) => x.to === t)) { hide(t.k); add({ ...body(t.c, R_(t.k)), kind: 'pop', pts: [mid(R_(t.k))], ms: 300 }); sound('place', 0.7, 100); }
    }
    if (p.kind === 'table' && p.trick && q.trick) {
      const fresh = p.trick.filter((x) => !q.trick.some((y) => y.seat === x.seat && faceId(y.card) === faceId(x.card)));
      const hi = a.shown.parts.findIndex((x) => x.kind === 'hand'), hand = a.shown.parts[hi];
      for (const x of fresh) {
        const r = L.at.get(`play:${x.seat}`);
        if (!r) continue;
        u.trick = u.trick.filter((y) => y.seat !== x.seat);
        const k = x.seat === b.me && hand ? hand.cards.findIndex((c) => faceId(c) === faceId(x.card)) : -1;
        const h = k >= 0 ? A.at.get(`card:${hi * SPAN + k}`) : null, [cx, cy] = mid(r);
        add({ ...sprite(r, (pn, r) => pn.card(x.card, r)), pts: [h ? mid(h) : [cx - 30, cy - 110], [cx, cy]], k0: h ? h.h / r.h : 0.8, tilt: h ? -12 : 14, fade: !h, arc: 18, lift: 0.18, ms: 420 });
        sound('card', 0.95, 300);
        if (p.winner === x.seat) bursts.push({ x: cx, y: cy, r: r.w * 0.7, delay: 400 });
      }
      if (fresh.length) delete u.winner;
    }
    if (p.kind === 'dice' && p.dice.length && (thrown || (!same(p.dice, q.dice) && p.dim.length < p.dice.length))) {
      const wait = ms ? ms - 160 : 0;
      p.dice.forEach((_, k) => {
        const r = L.at.get(i * SPAN + k), was = A.at.get(j * SPAN + k);
        if (!r) return;
        // The last throw waits in place until the new one.
        if (wait && was && q.dice[k] !== undefined) add({ ...lift(was, 4, A), kind: 'wait', ms: wait + k * 40 });
        add({ ...lift(r), kind: 'tumble', spin: k % 2 ? -1 : 1, ms: 520, delay: wait + k * 40 });
      });
      const tot = L.at.get(`total:${i}`), old = A.at.get(`total:${j}`);
      if (wait && old && q.total !== undefined) add({ ...lift(old, 2, A), kind: 'wait', ms: wait });
      if (tot) add({ ...lift(tot, 2), kind: 'pop', ms: 300, delay: wait + 380 });
      sound('roll', 0.9, wait);
    }
    // Dice set aside for points drop into the score.
    else if (p.kind === 'dice' && score) q.dice.forEach((_, k) => {
      const was = A.at.get(j * SPAN + k);
      if (!was || q.dim.includes(k)) return;
      const f = lift(was, 4, A);
      add({ ...f, kind: 'sink', pts: [f.pts[0], mid(bounds(score))], ms: 420, delay: k * 70 });
      sound('place', 0.6, k * 70 + 380);
    });
    if (p.kind === 'stats') p.items.forEach((s, k) => {
      const r = L.at.get(`stat:${s.label}`);
      if (r && s.value !== undefined && s.value !== q.items[k]?.value) add({ ...lift(r, 2), kind: 'pop', ms: 340, delay: Math.max(0, ms - 200) });
    });
  });
  // A score that changed pops in the bar.
  if (score) {
    const f = lift(bounds(score), 1), at = Math.max(0, ms - 60);
    add({ ...f, kind: 'pop', ms: 380, delay: at });
    bursts.push({ x: f.pts[0][0], y: f.pts[0][1], delay: at, text: `+${gained[b.me]}` });
    sound('score', 0.85, at);
  }
  if (!flies.length) return null;
  const U = g.lay(under);
  const marks = U.marks.filter((m) => !holes.some((h) => inside(bounds(m), h)));
  return { under: { ...U, marks }, over: L, flies, bursts, sounds, ms };
}

/**
 * A compact desktop window around the picture.
 * desk    { w, h, x, y, html, css }: a larger page the window floats on, centered by default
 */
function miniWindow({ w, h }, { bar = 24, desk = {} } = {}) {
  const H0 = h + bar, W = desk.w ?? w, H = desk.h ?? H0;
  const x = Math.round(desk.x ?? (W - w) / 2), y = Math.round(desk.y ?? (H - H0) / 2);
  const html = `<style>
#desk{position:absolute;inset:0;overflow:hidden;background:#f1f1f4}
#win{position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${H0}px;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 0 0 1px rgba(24,24,27,.12),0 2px 5px rgba(24,24,27,.1),0 16px 36px rgba(24,24,27,.3)}
#bar{position:relative;height:${bar}px;display:flex;align-items:center;gap:5px;padding:0 10px;background:#f7f7f9;border-bottom:1px solid #ececf0}
#bar i{width:9px;height:9px;border-radius:50%;background:#d4d4da}
#bar .who{position:absolute;left:0;right:0;display:flex;justify-content:center;align-items:center;gap:6px;font-size:12px;font-weight:700;letter-spacing:-.02em;color:#27272a}
#bar img{width:14px;height:14px}
#mini{position:absolute;left:0;top:${bar}px;width:${w}px;height:${h}px}
${desk.css ?? ''}</style>
<div id="desk">${desk.html ?? ''}<div id="win"><div id="bar"><i></i><i></i><i></i><span class="who"><img src="/r/apps/web/src/app/logo.svg">Zolvery</span></div><div id="mini"></div></div></div>
<script src="/k/voice/mini-stage.js"></script>`;
  return { html, w: W, h: H, x, y: y + bar };
}

/**
 * A take of a game in mini mode, played by voice. Takes the options of miniGame() and pageTake().
 * frame   options for miniWindow()
 * hold    seconds each moment between turns stays up
 * steps   (steps, g) => the moments to show on the way to the next turn
 */
export function miniTake(name, slug, o = {}) {
  const room = R.miniRoom(o.size), win = miniWindow(room, o.frame), K = o.dpr ?? 2.5;
  let g, shown, n = 0;
  const folder = dir(`${WORK}/mini/${name}`);
  const save = (png) => { const f = `${n++}.png`; writeFileSync(`${folder}/${f}`, png); return `/w/mini/${name}/${f}`; };
  const pic = (l) => save(g.png(l, K));
  const cut = (marks, q) => save(drawClear(marks, [q.x, q.y, q.w, q.h], K));
  const box = (r, inset = 0) => r && { x: win.x + r.x + inset, y: win.y + r.y + inset, width: r.w - 2 * inset, height: r.h - 2 * inset };

  async function show(c, f, fade = 0) { await c.ev(([s, d]) => window.mini.show(s, d), [pic(g.lay(f)), fade]); shown = f; }
  async function go(c, step, path) {
    const thrown = /roll|throw/.test(step.move?.[0] ?? '');
    const mv = between(g, shown, step.frame, { path, thrown, cut: c.dry ? () => '' : cut });
    if (!mv) {
      await show(c, step.frame, 160);
      c.cue('tap', 0.7);
      return c.rec(0.2);
    }
    shown = step.frame;
    if (!c.dry) await c.ev((m) => window.mini.move(m), { under: pic(mv.under), over: pic(mv.over), flies: mv.flies, bursts: mv.bursts, ms: mv.ms });
    for (const [s, f, d] of mv.sounds) c.cue(s, f, 0, d);
    await c.rec(mv.ms / 1000 + 0.04);
  }

  return pageTake(name, {
    ...o, slug, w: win.w, h: win.h, dpr: K, html: win.html,
    setup: async (c) => {
      g = await miniGame(slug, o);
      await show(c, g.frame);
    },
    turn: () => g.turn(),
    spots: (m) => {
      const { at } = g.lay(), kind = (t) => g.frame.shown.parts[Math.floor(t / SPAN)]?.kind;
      // A card's area includes the room it lifts into.
      const fit = (t) => { const q = at.get(t); return q && kind(t) === 'hand' ? { ...q, y: q.y + 6, h: q.h - 6 } : q; };
      if (m.path) {
        const p = m.path.map(fit).filter(Boolean);
        if (p.length > 1) return { from: box(p[0], 1), via: p.slice(1, -1).map((q) => box(q)), to: box(p.at(-1), 1), round: kind(m.path[0]) === 'track' };
      }
      const list = [...(m.submit !== undefined ? [m.submit] : []), ...m.targets].map(fit).filter(Boolean).map((q) => box(q));
      return list.length ? { to: list[0], also: list.slice(1) } : null;
    },
    chosen: async (m, c) => { if (m.submit !== undefined) await show(c, g.holding({ ...g.frame.held, picked: m.targets }), 120); },
    dropped: async (m, c) => { if (m.submit !== undefined) await show(c, g.frame, 120); },
    play: async (m, c) => {
      const all = await g.play(m.move);
      const [first, ...rest] = o.steps ? o.steps(all, g) : all;
      await go(c, first, m.path);
      for (const s of rest) { await c.rec(o.hold ?? 0.35); c.mark('b' + c.n); await go(c, s); }
    },
  });
}
