import { video, type Cap } from 'kit';
import { type Ev, type Shot, ev, press, film, look } from './shared/cards';
import * as W from 'repo/games/spool-and-loom/rules';

const card = (e: Ev, c: Cap) => c.loc('.z-hand .z-card').nth(e.a.hands[0].indexOf(e.mv[1]));
const cfg = {
  open: { h: 800, room: 520 }, seeds: 80, crop: ['.z-bar', '.sl-table', '.z-hand'],
  act: async (c: Cap, e: Ev) => press(c, card(e, c), 0.6),
  tap: card,
  gap: (e: Ev) => (e.seat ? 0.05 : 0.8),
};
const shot = film(cfg);
const cloth = (e: Ev) => W.clothOf(e.a.kept[0]);
const gain = (e: Ev) => W.gain(cloth(e), e.mv[1]);
const at = (e: Ev) => (e.seat ? -1 : e.a.kept[0].length);
const next = (e: Ev) => ev(e.r, e.i + 3);

const shots: Record<string, Shot> = {
  a: { n: 4, rate: (e) => ([1, 2, 3].includes(at(e)) ? 1 + gain(e) + gain(next(e)) + (W.isLoom(e.mv[1]) ? 2 : 0) : 0) },
  b: { n: 4, rate: (e) => ([6, 7, 8].includes(at(e)) && W.isLoom(e.mv[1]) ? gain(e) * 2 + gain(next(e)) : 0) },
  c: { back: 3, from: 100, win: true, tail: 1.2, rate: (e) => { if (!e.end) return 0; const s = W.scores(e.b.kept); return s[0] - Math.max(s[1], s[2]) + gain(e) + gain(ev(e.r, e.i - 3)); } },
};

export default video({
  hook: 'Keep one card and pass the rest along',
  caption: 'Everyone picks in secret at the same time. Thread without a matching loom scores nothing.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Take what your neighbor passed you' },
    { take: 'b', cap: 'Score your thread times your looms' },
    { take: 'c', cap: 'Finish two rounds with the top score' },
  ],
  find: { moments: look(cfg, shots) },
});
