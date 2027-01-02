import { video, type Cap } from 'kit';
import { sumDice } from 'zolvery';
import { button, ev, press, send, span, table, type Ev, type Shot } from './shared/jan1-dice';

const cfg = {
  open: { count: 2, room: 760 }, seeds: 300, crop: ['.b-box', '.z-actions'],
  act: async (c: Cap, e: Ev, k: number) => {
    if (e.mv[0] === 'roll') return send(c, button(c, /^Roll/), e, k);
    for (const n of e.mv[1]) await press(c, c.loc('.b-tile').nth(n - 1), 0.35);
    return send(c, button(c, /^Shut/), e, k, 0.25);
  },
  gap: (e: Ev) => (e.mv[0] === 'roll' ? 0.8 : 0.3),
};

const ended = (e: Ev) => e.b.turns > e.a.turns;
const shuts = (e: Ev, n: number) => e.mv[0] === 'shut' && e.mv[1].length === n && !ended(e);
/** Moves of one of my turns, with scores already on the board. */
const turn = (e: Ev, n: number) => {
  const w = span(e, n);
  return w.length && e.a.turns > 0 && e.a.rolls > 0 && w.every((f) => !f.seat && f.a.turns === e.a.turns) ? w : null;
};

const shots: Record<string, Shot> = {
  // Roll 9 and shut 4 and 5, then once more.
  a: {
    n: 4,
    choose: (s: any, seat: number, _: number, bot: any) => (!seat && sumDice(s.dice) === 9 && s.open.includes(4) && s.open.includes(5) ? ['shut', [4, 5]] : bot()),
    rate: (e) => {
      const w = turn(e, 4);
      if (!w || ended(w[3]) || !shuts(e, 2) || String(e.mv[1]) !== '4,5' || !shuts(w[2], 1) || w[2].mv[1][0] < 7) return 0;
      return e.a.open.length >= 6 && e.a.open.length <= 8 ? 1 + (e.a.tally.scores[0] < e.a.tally.scores[1] ? 10 : 0) + (e.a.dice[0] !== 4 && e.a.dice[0] !== 5 ? 5 : 0) : 0;
    },
  },
  // The last two-dice roll leaves six or fewer, then one die.
  b: {
    n: 2, tail: 0.8,
    // Choose the tile that matches the single die.
    post: async (c: Cap, M: any) => { await press(c, c.loc('.b-tile').nth(ev(M.r, M.at + 2).mv[1][0] - 1), 0.3); },
    rate: (e) => {
      const w = turn(e, 3);
      if (!w || e.mv[0] !== 'shut' || e.a.dice.length !== 2 || e.mv[1].length > 2 || sumDice(e.a.dice) === 9) return 0;
      return sumDice(e.b.open) <= 6 && shuts(w[2], 1) && e.b.open.length === 2 ? 1 + sumDice(e.b.open) + (e.a.tally.scores[0] < e.a.tally.scores[1] ? 10 : 0) : 0;
    },
  },
  // Shut the last tiles of the box.
  c: {
    back: 2, tail: 1.4, seeds: 600,
    rate: (e) => {
      if (e.seat || e.mv[0] !== 'shut' || !ended(e) || e.i < 3 || !e.a.turns) return 0;
      const w = turn(ev(e.r, e.i - 2), 3);
      if (!w || w[0].mv[0] !== 'shut' || w[0].mv[1].length > 2 || e.mv[1].length > 2) return 0;
      return 1 + (e.a.tally.scores[0] <= e.a.tally.scores[1] ? 10 : 0) + (e.won ? 5 : 0) + (e.end ? 3 : 0) + (e.mv[1].length === 1 ? 1 : 0) + (e.a.dice.length === 1 ? 2 : 0);
    },
  },
};

export default video({
  hook: 'Flip down tiles that add up to your roll',
  caption: 'Every tile left standing counts against you. Play alone, with up to three friends, or in a daily game.',
  ...table(cfg, shots, (e) => [e.a.dice, e.a.open, e.b.tally.scores, e.end]),
  parts: [
    { take: 'a', cap: 'For a 9, you can shut 4 and 5' },
    { take: 'b', cap: 'Only low tiles left? Roll one die' },
    { take: 'c', cap: 'Shut every tile for a perfect round' },
  ],
});
