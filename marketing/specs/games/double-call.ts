import { video, type Cap } from 'kit';
import { type Ev, type Shot, press, film, look } from './shared/cards';
import * as D from 'repo/games/double-call/rules';

const other = (c: string) => (c === 'low' ? 'high' : 'low');
/** Answers the rival's hidden pick so each round shows one idea. */
const choose = (s: any, seat: number, i: number, bot: any) => {
  if (seat) return bot();
  const them = s.picks[0].vote;
  const left = D.left(s.rounds, 0), n = s.rounds.length, side = D.sideOf(them.card);
  const safe = left.filter((c) => D.sideOf(c) !== them.call), open = left.filter((c) => D.sideOf(c) === them.call);
  const card = n === 1 ? open[0] ?? left[0] : n === 3 ? safe.at(-1) ?? left[0] : n === 5 ? safe[0] ?? left[0] : left[left.length > 6 ? 1 : 2];
  return ['pick', { card, call: n === 2 || n === 4 ? other(side) : side }];
};
const cfg = {
  seeds: 40, choose, crop: ['.z-seats', '.d-table', '.d-calls'], css: '.d-hint{display:none!important}', gap: (e: Ev) => (e.seat ? 0.05 : 1.8), lead: 0.3,
  act: async (c: Cap, e: Ev) => { await press(c, `.d-hand [data-card="${e.mv[1].card}"]`, 0.8); },
  tap: (e: Ev) => `.d-call[aria-label^="Call ${e.mv[1].call}"]`,
};
const shot = film(cfg);
const at = (n: number, f: (a: any, b: any, r: any) => number) => (e: Ev) => {
  if (e.seat || e.b.rounds.length !== n + 1) return 0;
  const r = e.b.rounds[n];
  return f(D.settle(r, 0), D.settle(r, 1), r);
};

const shots: Record<string, Shot> = {
  // Call the rival's card.
  a: { rate: at(1, (a, b) => (a.caught && b.caught ? 1 : 0)) },
  // Slip a high card past them.
  b: { rate: at(3, (a, b) => (!a.caught && a.points >= 7 ? a.points : 0)) },
  // Win the last round.
  c: { win: true, rate: at(5, (a, b) => (b.caught ? 1 + (a.caught ? 0 : 1) : 0)) },
};

export default video({
  hook: 'Guess whether your rival hid high or low',
  caption: 'A two-player bluffing game over six rounds. You each have cards 1 to 8 and can play each one once.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Call their card right for 4 points' },
    { take: 'b', cap: 'If they miss, you score your card' },
    { take: 'c', cap: 'The higher score after six rounds wins' },
  ],
  find: { moments: look(cfg, shots) },
});
