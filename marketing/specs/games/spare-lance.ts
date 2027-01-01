import { video } from 'kit';
import { type Ev, type Shot, film, look } from './shared/cards';
import * as L from 'repo/games/spare-lance/rules';
import { timeline } from 'repo/games/spare-lance/timeline';

const MINE = { rounds: [[7, 1, 5], [4, 6, 8], [3, 9, 2]], spare: 10 };
const plan = (theirs: any, mine: any = MINE) => Object.assign((s: any, seat: number) => {
  const P = [mine, theirs];
  if (s.lineups.length < 2) return ['arrange', P[seat]];
  if (s.open) return ['spare', !seat];
  return ['play', P[seat].rounds[L.roundOf(s.fought.length)][s.fought.length % 3]];
}, { toString: () => JSON.stringify([theirs, mine]) });
const frames = (s: any) => timeline(s).length;
const cfg = {
  seeds: 40, crop: ['.z-seats', '.l-table', '.l-dock'], css: '.l-hint{display:none!important}',
  choose: plan({ rounds: [[6, 10, 3], [8, 9, 5], [7, 4, 2]], spare: 1 }),
  tap: (e: Ev) => (e.mv[0] === 'spare' ? '.l-answers .z-button' : `.l-hand [data-card="${e.mv[1]}"]`),
  gap: (e: Ev) => (e.seat ? 0.2 : 0.5 + 0.45 * (frames(e.b) - frames(e.a))),
};
const shot = film(cfg);
const plays = (e: Ev, k: number) => !e.seat && e.mv[0] === 'play' && e.a.fought.length === k;

const shots: Record<string, Shot> = {
  a: { rate: (e) => (plays(e, 0) ? e.b.fought[0].points : 0) },
  b: { from: 100, choose: plan({ rounds: [[10, 6, 3], [8, 9, 5], [7, 4, 2]], spare: 1 }, { rounds: [[1, 7, 5], [4, 6, 8], [3, 10, 2]], spare: 9 }), rate: (e) => (plays(e, 0) ? e.b.fought[0].points : 0) },
  c: { n: 2, win: true, from: 50, choose: plan({ rounds: [[6, 10, 3], [8, 2, 5], [7, 4, 1]], spare: 9 }), rate: (e) => (plays(e, 3) && e.b.open ? L.stake(e.a.prizes, e.a.fought) : 0) },
};

export default video({
  hook: 'Nine clashes and one card held back',
  caption: 'Split your cards across three rounds and save one to turn a loss around.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'The higher card takes the points' },
    { take: 'b', cap: 'Only the 1 can topple the 10' },
    { take: 'c', cap: 'Once a game, send in your spare' },
  ],
  find: { moments: look(cfg, shots) },
});
