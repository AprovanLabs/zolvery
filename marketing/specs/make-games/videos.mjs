// The Make games trailer in two shapes. Times in `seg` are frames at 30 fps or take marks.
import { clip, img, place, box, meta, cropOf, prompt } from '../../compose/index.mjs';
import { HEADLINE, BUILDER, ACCESS, IDEAS } from './shared.mjs';

export const overview = HEADLINE;

const grid = ['grid', 0.035];
const tight = (take, radius = 36) => ({ crop: cropOf(meta(take), ['box', 0]), radius });
const ratio = (c) => { const [, , w, h] = c.crop ?? [0, 0, 1, 1]; return (c.w * w) / (c.h * h); };

/** A clip fitted inside mw×mh around (cx, cy). */
const fit = (W, H, c, cx, cy, mw, mh, o = {}) => place(W, H, c, cx, cy, Math.min(mh, mw / ratio(c)), { radius: 32, ...o });

/** One clip that gives way to another `at` seconds in. */
const swap = (W, H, a, b, at) => [fit(W, H, a, W / 2, H / 2, W - 120, H - 100, { until: at }), fit(W, H, b, W / 2, H / 2, W - 120, H - 100, { at: at + 0.1, pop: true })];

/** Two clips stacked, the second rising in over the lower edge of the first. */
function pair(W, H, a, b, { at, overlap = 0.12, shift = 90 }) {
  const pad = 40, mw = W - 2 * pad - shift;
  const ha = mw / ratio(a), hb = mw / ratio(b), total = ha + hb * (1 - overlap);
  const k = Math.min(1, (H - 2 * pad) / total), A = ha * k, B = hb * k, y = (H - total * k) / 2;
  return [place(W, H, a, W / 2 - shift / 2, y + A / 2, A, { radius: 32 }),
    place(W, H, b, W / 2 + shift / 2, y + total * k - B / 2, B, { radius: 32, at, pop: true })];
}

const idea = ([name, line], i) => `<div data-at="${0.2 + i * 0.3}" style="background:#fff;border-radius:28px;padding:26px 36px;box-shadow:0 2px 0 rgba(24,24,27,.06),0 12px 34px rgba(24,24,27,.12)">
  <div style="font-size:42px;font-weight:750;letter-spacing:-.03em">${name}</div>
  <div style="font-size:33px;font-weight:500;color:#5f5f68;letter-spacing:-.015em;line-height:1.28;margin-top:8px;text-wrap:balance">${line}</div></div>`;

function trailer(V) {
  const [W, H] = V ? [1000, 980] : [1064, 968];
  const ai = { tag: BUILDER };
  const phones = () => {
    const seg = [[6, 'end', 1.4]];
    const a = clip('mk-online-a', seg), b = clip('mk-online-b', seg);
    const h = Math.min(H - 150, (W - 110) / 2 / ratio(a));
    return [place(W, H, a, W * 0.26, H / 2 - 28, h, { label: "Maya's screen", radius: 30 }),
      place(W, H, b, W * 0.74, H / 2 - 28, h, { label: "Theo's screen", radius: 30 })];
  };
  const ideas = IDEAS.slice(0, 4);
  const scenes = [
    { beats: 6, ...ai, head: HEADLINE, sub: 'Describe an idea and Zolvery builds a game you can share.', cap: 'Start with one sentence', pad: 32, gap: 24,
      clips: [img('mk-typed', { scale: 0.74, radius: 32 }), clip('mk-yard', [[0, 'm4', 1.1]], { crop: grid, flex: true })] },
    { beats: 5, ...ai, head: 'Type the game you want', sub: 'Say who plays and what they do.', cap: 'Say what the players do',
      clips: [clip('mk-type', [[14, 'typed', 1.35], ['typed', 'end', 1.05]], tight('mk-type', 44))] },
    { beats: 5, ...ai, head: 'AI builds and tests it', sub: 'It usually takes about a minute.', cap: 'Usually about a minute', note: 'Waiting time sped up',
      clips: [clip('mk-build', [[0, 'end', 1.04]], { scale: 0.92, ...tight('mk-build', 40) })] },
    { beats: 6, head: 'Then play what it made', sub: 'Grab a treat and your cat can chase a dog home.', cap: 'Chase the dogs off the treats',
      ...clip('mk-yard', [['m1+6', 'end', 1.25]]) },
    { beats: 5, kicker: 'Private games', head: 'Keep it private and invite friends', sub: 'Up to 25 people can join with your link.', cap: 'Up to 25 people join by link',
      layers: [fit(W, H, img('mk-invites'), W / 2, H / 2, W - 110, H - 100)] },
    { beats: 6, kicker: 'Online multiplayer', head: 'Play each other online', sub: 'Live, or take up to three days a turn.', cap: 'Live or over a few days', layers: phones() },
    { beats: 5, kicker: 'Pass and play', head: 'Or share one screen', sub: 'The computer can fill in when you play alone.', cap: 'The computer can play too',
      ...clip('mk-pass', [[4, 'end', 1.4]]) },
    { beats: 8, kicker: 'Daily puzzles', head: 'Make a puzzle for every day', sub: 'Everyone gets the same one, with its own leaderboard.', caps: [[0, 'Same puzzle for everyone'], ['4b', 'With its own leaderboard']],
      layers: pair(W, H, clip('mk-bees', [[0, 'end', 1.1]], { crop: grid }), img('mk-board'), { at: 2, overlap: 0.34, shift: 240 }), cues: [[2, 'place', 0.8]] },
    { beats: 8, kicker: 'Player entries', head: 'Let players vote on each other’s answers', sub: 'Zolvery keeps each day’s entries and runs the vote.', caps: [[0, 'Everyone writes an answer'], ['4b', 'Then they pick a favorite']],
      layers: swap(W, H, img('mk-write'), clip('mk-vote', [[8, 'end', 1.1]]), 1.8), cues: [[1.9, 'tap', 0.7]] },
    { beats: 6, ...ai, head: 'Or ask for a card game', quote: prompt('ai-brimful'), cap: 'Don’t spill the cup', pad: 32, gap: 24,
      clips: [clip('mk-cup', [[8, 'end', 1.4]])] },
    { beats: 7, ...ai, head: 'A few ideas to start from', sub: 'Paste one in, or change it to suit your friends.', cap: 'Borrow one or invent your own',
      layers: [box(W, H, `<div style="height:100%;display:flex;flex-direction:column;justify-content:center;gap:22px">${ideas.map(idea).join('')}</div>`, 70, 30, W - 140, H - 60, { bare: true })],
      cues: ideas.map((_, i) => [0.2 + i * 0.3, 'knockLight', 0.7, i * 2]) },
  ];
  return {
    ...(V ? { w: 1080, h: 1920 } : { w: 1920, h: 1080 }),
    music: { style: 'marbles', seed: 'make-games', bpm: 120 },
    transition: 'push', taps: true, stores: 'off',
    caption: 'Describe a game, play it, and invite friends. Game making is in beta on the Zolvery website, by invitation.',
    scenes: scenes.map((s) => ({ pad: 40, zoom: 0.02, size: V ? 78 : 80, ...s })),
    end: { tag: BUILDER, head: 'What game would you make?', sub: `${ACCESS}.` },
  };
}

export const videos = {
  'make-games-trailer-vertical': () => trailer(true),
  'make-games-trailer-wide': () => trailer(false),
};
export const gifs = { 'make-games-demo': { from: 'make-games-trailer-wide', start: 3, length: 16 } };
