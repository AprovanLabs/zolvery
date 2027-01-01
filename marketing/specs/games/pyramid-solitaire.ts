import { video, type Cap } from 'kit';
import { type Ev, type Shot, press, film, look, win } from './shared/cards';
import * as P from 'repo/games/pyramid-solitaire/rules';

const at = (e: Ev, p: number) => `[data-card="${P.face(P.cardAt(e.a, p))}"]`;
const cfg = {
  open: { settings: { level: 'easy' } }, seeds: 60, crop: ['.py-table'], gap: (e: Ev) => (e.mv[0] === 'draw' ? 0.4 : 0.55),
  choose: (s: any) => { const m = P.planned(s); return !m ? null : m[0] === P.DRAW ? ['draw'] : ['play', m]; },
  tap: (e: Ev) => (e.mv[0] === 'draw' ? '.py-foot .z-pile' : at(e, e.mv[1].at(-1))),
  act: async (c: Cap, e: Ev) => { if (e.mv[1]?.length === 2) await press(c, at(e, e.mv[1][0]), 0.4); },
};
const shot = film(cfg);
const pair = (e: Ev) => e.mv[1]?.length === 2, king = (e: Ev) => e.mv[1]?.length === 1;
const vals = (e: Ev) => e.mv[1].map((p: number) => P.value(P.cardAt(e.a, p))).sort((x: number, y: number) => x - y).join('+');

const shots: Record<string, Shot> = {
  // Three pairs in a row, opening with a five and an eight.
  a: { n: 3, rate: (e) => { const w = win(e, 3); return w.length === 3 && P.left(e.a) > 16 && w.every(pair) && vals(e) === '5+8' ? 1 + w.filter((f) => f.mv[1].every((p: number) => p < 28)).length : 0; } },
  // Kings go alone.
  b: { n: 4, gap: 0.6, rate: (e) => { const w = win(e, 4); return w.length === 4 && king(e) && e.mv[1][0] < 28 && P.left(e.a) > 10 && w.every((f) => f.mv[0] === 'play') ? w.filter(king).length : 0; } },
  // Clear the top of the pyramid.
  c: { back: 3, tail: 1.3, gap: 0.4, rate: (e) => (e.end && e.r.log.slice(e.i - 3).every((l: any) => l.move[0] === 'play') ? 1 + (pair(e) ? 1 : 0) : 0) },
};

export default video({
  hook: 'Clear the pyramid with pairs that make 13',
  caption: 'Match a queen with an ace or a five with an eight. Every deal can be cleared.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Pair a five with an eight' },
    { take: 'b', cap: 'Kings count 13 and go by themselves' },
    { take: 'c', cap: 'Take the top card to win' },
  ],
  find: { moments: look(cfg, shots) },
});
