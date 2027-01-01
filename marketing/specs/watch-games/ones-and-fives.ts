import { watchVideo, type WatchStep } from 'kit';
import * as F from 'repo/games/ones-and-fives/rules';

const worth = (s: F.State, m: any) => F.score(m[1].map((i: number) => s.dice[i]));
const pick = (s: F.State, moves: any[], kind: string) => moves.filter((m) => m[0] === kind).reduce((a, b) => (worth(s, b) > worth(s, a) ? b : a));
/** Keeps every scoring die and rolls on until the turn is worth 600. */
const choose = (s: F.State, moves: any[]) => {
  const bank = pick(s, moves, 'bank');
  return s.pot + worth(s, bank) >= 600 || s.rolls >= F.MAX_ROLLS ? bank : pick(s, moves, 'roll');
};
const show = (e: WatchStep) => `r${e.a.round}.${e.a.rolls} [${e.a.dice.join('')}] ${e.move[0]} ${e.mid.dice.length ? e.mid.pot : e.mid.last.bust ? 'BUST ' + e.mid.last.lost : 'banked ' + e.mid.last.banked}`;
const one = (w: WatchStep[]) => w.every((e) => e.a.round === w[0].a.round);
const opts = { seeds: 600, pick: choose, show };

export default watchVideo({
  hook: 'A push-your-luck dice game on your wrist',
  caption: 'Ones and fives score. Keep them and roll the rest, or bank your points before a bad roll wipes them out.',
  choose,
  sound: (e, reply) => (reply ? 'roll' : e.move[0] === 'bank' ? 'coins' : e.mid.dice.length ? 'roll' : 'thud'),
  takes: {
    a: { seed: 464, n: 3, lead: 0.6, gap: 0.9, tail: 1.1, hold: true },
    b: { seed: 56, at: 5, n: 2, lead: 0.8, gap: 1.2, tail: 1.6, hold: true },
    c: { seed: 205, at: 9, n: 2, lead: 0.7, gap: 1, wait: 0.7, tail: 1.4 },
  },
  parts: [
    { take: 'a', cap: 'Keep scoring dice and roll the rest' },
    { take: 'b', cap: 'A scoreless roll costs you the turn' },
    { take: 'c', cap: 'Bank your points to keep them' },
  ],
  find: {
    start: (g) => g.search(3, (w) => (w[0].i === 0 && one(w) && w[2].move[0] === 'bank' && w[0].move[1].length <= 3 && w[1].move[1].length <= 3 && w[2].a.dice.length >= 2 ? w[2].mid.last.banked : 0), opts),
    bust: (g) => g.search(2, (w) => (one(w) && w[0].a.rolls === 2 && w[1].mid.last?.bust && !w[1].mid.dice.length && w[1].mid.last.dice.length >= 2 && w[0].a.dice.length >= 3 && w[1].a.dice.length >= 3 ? w[1].mid.last.lost : 0), opts),
    win: (g) => g.search(2, (w) => (one(w) && w[1].won && w[0].a.rolls >= 2 && w[0].a.dice.length >= 3 ? w[1].mid.last.banked : 0), opts),
  },
});
