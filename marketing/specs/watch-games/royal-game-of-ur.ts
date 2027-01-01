import { watchVideo, type WatchStep } from 'kit';
import * as U from 'repo/games/royal-game-of-ur/track';

const roll = (s: any) => s.dice.reduce((a: number, b: number) => a + b, 0);
const to = (e: WatchStep) => e.move[1] + roll(e.a);
const hit = (e: WatchStep) => U.isShared(to(e)) && e.a.sides[1][to(e)] > 0;
/** Lands on a rosette and throws again. */
const rose = (e: WatchStep) => U.isRosette(to(e)) && !e.after.before;
const on = (s: any) => s.sides.reduce((n: number, side: number[]) => n + side.slice(1, 15).reduce((a, b) => a + b, 0), 0);
const show = (e: WatchStep) => `${e.move[1]}>${to(e)}${hit(e) ? 'X' : rose(e) ? 'R' : ''}(${e.moves.length})`;
/** Two moves on offer keep the buttons in one row. */
const few = (w: WatchStep[]) => w.every((e) => e.moves.length === 2);
const opts = { seeds: 200, show };

export default watchVideo({
  hook: 'A 4,500-year-old board game on your wrist',
  caption: 'People were playing this race game in Mesopotamia 4,500 years ago. Now it fits on a watch.',
  mood: 'ancient',
  sound: (e, reply) => (!reply && hit(e) ? 'hit' : 'clack'),
  takes: {
    chain: { seed: 126, at: 48, n: 2, lead: 0.7, gap: 1.3, tail: 1.6 },
    hit: { seed: 62, at: 47, n: 2, lead: 0.7, gap: 1.1, tail: 1.8, hold: true },
    win: { seed: 166, at: 94, n: 2, lead: 0.7, gap: 1.2, tail: 1.7 },
  },
  parts: [
    { take: 'chain', cap: 'Land on a rosette to roll again' },
    { take: 'hit', cap: 'Land on a rival to send them back' },
    { take: 'win', cap: 'First to get all seven home wins' },
  ],
  find: {
    chain: (g) => g.search(2, (w) => (rose(w[0]) && !hit(w[0]) && !hit(w[1]) && few(w) && rose(w[1]) ? on(w[0].a) + (w[1].next === 2 ? 4 : 0) : 0), opts),
    hit: (g) => g.search(2, (w) => (rose(w[0]) && !hit(w[0]) && hit(w[1]) && few(w) ? on(w[0].a) : 0), opts),
    win: (g) => g.search(2, (w) => (w[1].won ? 1 + (rose(w[0]) ? 6 : 0) + w[0].a.sides[1][15] / 3 : 0), opts),
  },
});
