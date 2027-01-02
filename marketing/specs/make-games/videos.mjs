// The Make games trailer in two shapes. A sentence becomes a game, friends are invited and play it
// online, a daily puzzle follows, and a few other concepts flash by. Times in `seg` are frames at
// 30 fps or take marks. The music's sections follow these scenes, so keep the total at 64 beats.
import { clip, img, place, box, meta, cropOf } from '../../compose/index.mjs';
import { HEADLINE, BUILDER, ACCESS, CONCEPTS } from './shared.mjs';

export const overview = HEADLINE;
/** Seconds into the trailer for its picture on the overview, once the game has arrived. */
export const poster = 4;

const BEAT = 60 / 112;
const tight = (take) => cropOf(meta(take), ['box', 0]);
/** Seconds into a take at which a mark falls. */
const when = (take, mark) => meta(take).marks[mark] / 30;
const ratio = (c) => { const [, , w, h] = c.crop ?? [0, 0, 1, 1]; return (c.w * w) / (c.h * h); };
/** A clip fitted inside mw×mh around (cx, cy). */
const fit = (W, H, c, cx, cy, mw, mh, o = {}) => place(W, H, c, cx, cy, Math.min(mh, mw / ratio(c)), { radius: 32, ...o });
const words = (html, size, o = '') => `<div style="height:100%;display:flex;align-items:center;justify-content:center;text-align:center;font-size:${size}px;font-weight:650;letter-spacing:-.02em;${o}">${html}</div>`;
const chip = (t) => `<span style="background:#fff;color:#3059d4;border:3px solid #3059d4;border-radius:999px;padding:10px 30px;font-size:40px;font-weight:700;letter-spacing:-.02em;white-space:nowrap">${t}</span>`;

/** The sentence is finished in the builder, which then makes room for the game it built. */
function making(W, H, shown) {
  const type = clip('mk-type', [[0, 'end', when('mk-type', 'build') / (shown - 0.25)]], { crop: tight('mk-type') });
  const game = clip('mk-try', [['m0-24', 'end', 1]], { crop: ['grid', 0.02] });
  const big = W - 140, small = 640, gap = 28, th = small / ratio(type);
  const gh = Math.min(H - 64 - th - gap, W - 100), y = (H - th - gap - gh) / 2;
  return {
    layers: [
      place(W, H, type, W / 2, H / 2, big / ratio(type), { radius: 44, move: { at: shown - 0.15, x: W / 2, y: y + th / 2, k: small / big, over: 0.5 } }),
      place(W, H, game, W / 2, y + th + gap + gh / 2, gh, { radius: 30, at: shown + 0.2, pop: true, from: [0, 90] }),
    ],
    cues: [[shown + 0.25, 'clack', 0.7], [shown + 0.33, 'tok', 0.6, 4]],
  };
}

/** The link is copied, then three friends join one by one. */
function inviting(W, H) {
  const m = meta('mk-copy'), cut = m.regions.list.y - 0.02;
  const top = clip('mk-copy', undefined, { crop: [0, 0.012, 1, cut - 0.012] });
  const rows = [0, 1, 2].map((i) => { const r = m.regions['row' + i]; return clip('mk-copy', [[0, 0]], { crop: [r.x - 0.02, r.y, r.w + 0.04, r.h] }); });
  const gap = 16, lead = 28, unit = 1 / ratio(top) + 3 / ratio(rows[0]);
  const w = Math.min(W - 160, (H - 110 - lead - 2 * gap) / unit), th = w / ratio(top), rh = w / ratio(rows[0]);
  const y = (H - unit * w - lead - 2 * gap) / 2, at = (i) => when('mk-copy', 'copy') + 0.6 + i * BEAT;
  return {
    layers: [
      place(W, H, top, W / 2, H / 2, th, { radius: 32, move: { at: at(0) - 0.3, x: W / 2, y: y + th / 2, over: 0.5 } }),
      ...rows.map((c, i) => place(W, H, c, W / 2, y + th + lead + i * (rh + gap) + rh / 2, rh, { radius: 26, at: at(i), from: [0, 36], pop: true })),
    ],
    cues: rows.map((_, i) => [at(i), 'tok', 0.6, i * 3]),
  };
}

/** The same match on two screens. The friend's slides in beside yours. */
function together(W, H) {
  const seg = [['m0-18', 'end', 1]];
  const a = clip('mk-online-a', seg), b = clip('mk-online-b', seg, { mute: true });
  const gap = 28, h = Math.min(H - 170, (W - 64 - gap) / 2 / ratio(a)), w = h * ratio(a), y = H / 2 - 30;
  return [
    place(W, H, a, W / 2 - (w + gap) / 2, y, h, { label: 'You', radius: 28 }),
    place(W, H, b, W / 2 + (w + gap) / 2, y, h, { label: 'Your friend', radius: 28, at: 0.2, from: [160, 0] }),
  ];
}

/** Today's garden, tomorrow's beside it, then today's leaderboard. */
function daily(W, H, next, scores) {
  const crop = ['grid', 0.02];
  const a = clip('mk-bees', [[6, 'end', 1]], { crop }), b = clip('mk-bees2', [[6, 'end', 1]], { crop });
  const board = img('mk-board', { crop: [0.01, 0.03, 0.98, 0.72] });
  const big = Math.min(W, H) - 200, gap = 32, small = (W - 140 - gap) / 2, k = small / big;
  const bh = Math.min(H - small - 190, 800 / ratio(board)), y0 = (H - small - 84 - bh) / 2, cy = y0 + small / 2;
  const xa = W / 2 - (small + gap) / 2, xb = W / 2 + (small + gap) / 2;
  const label = (t, x, at) => box(W, H, words(t, 36), x - small / 2, y0 + small + 12, small, 50, { bare: true, at, from: [0, 20] });
  return {
    layers: [
      place(W, H, a, W / 2, H / 2, big, { radius: 36, move: { at: next, x: xa, y: cy, k, over: 0.6 } }),
      place(W, H, b, xb, cy, small, { radius: 22, at: next + 0.25, from: [120, 0] }),
      label('Today', xa, next + 0.4), label('Tomorrow', xb, next + 0.5),
      place(W, H, board, W / 2, y0 + small + 84 + bh / 2, bh, { radius: 28, at: scores, from: [0, 80], pop: true }),
    ],
    cues: [[next + 0.25, 'slide', 0.4], [scores, 'place', 0.8]],
  };
}

/** One concept: its game in play, a few words, and its tags. */
function concept(W, H, [take, line, tags]) {
  const c = clip(take, [[4, 'end', 1]]), room = H - 290, h = Math.min(room, (W - 140) / ratio(c)), y = (H - h - 210) / 2;
  return [place(W, H, c, W / 2, y + h / 2, h, { radius: 32 }),
    box(W, H, `<div style="display:flex;flex-direction:column;align-items:center;gap:24px">
      <div style="font-size:56px;font-weight:750;letter-spacing:-.03em;line-height:1.1;white-space:nowrap">${line}</div>
      <div data-at="0.3" style="display:flex;gap:18px">${tags.map(chip).join('')}</div></div>`, 30, y + h + 40, W - 60, 170, { bare: true })];
}

function trailer(V) {
  const [W, H] = V ? [1000, 980] : [1064, 968];
  /** Lines under the headline: [beat, wide line, vertical caption]. */
  const say = (...l) => (V ? { caps: l.map(([b, , c]) => [`${b}b`, c]) } : { subs: l.map(([b, s]) => [`${b}b`, s]) });
  const scenes = [
    { beats: 13, head: 'Make a game from one sentence', gain: 0.85, ...(V ? {} : { size: 72 }), ...making(W, H, 4 * BEAT),
      ...say([0, 'Describe it and let AI build it in about a minute.', 'Let AI build it in about a minute'], [7, 'Grab a treat, then chase a dog home.', 'Grab a treat, then chase a dog']) },
    { beats: 8, head: 'Invite your friends', ...inviting(W, H),
      ...say([0, 'Keep it private and let up to 25 people in with a link.', 'Share a private link']) },
    { beats: 11, head: 'Play each other online', layers: together(W, H),
      ...say([0, 'Play live, or take up to three days a turn.', 'Play live or over a few days']) },
    { beats: 14, head: 'Or make a daily puzzle', ...daily(W, H, 5 * BEAT, 7 * BEAT),
      ...say([0, 'Give everyone the same new puzzle each day.', 'Give everyone the same puzzle'], [8, 'See who did best on the leaderboard.', 'Check the daily leaderboard']) },
    ...CONCEPTS.map((c, i) => ({ beats: 6, ...(i ? { enter: 'flash' } : {}), head: 'Make the game you want to play', gain: 0.8,
      ...say([0, 'Start with a single prompt.', 'Start with a single prompt']), layers: concept(W, H, c) })),
  ];
  return {
    ...(V ? { w: 1080, h: 1920 } : { w: 1920, h: 1080 }),
    music: 'game-night',
    transition: 'glide', taps: true, stores: 'off', often: true,
    caption: 'Make a game from one sentence, invite your friends, and play online. Game making is in beta on the Zolvery website, by invitation.',
    scenes: scenes.map((s) => ({ tag: BUILDER, zoom: 0.02, size: V ? 80 : 76, ...s })),
    end: { tag: BUILDER, head: 'What will you make?', sub: `${ACCESS}.` },
  };
}

export const videos = {
  'make-games-trailer-vertical': () => trailer(true),
  'make-games-trailer-wide': () => trailer(false),
};
// The whole story at the trailer's own pace.
export const gifs = { 'make-games-demo': { from: 'make-games-trailer-wide', body: true, speed: 1 } };
