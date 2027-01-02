import { video, type Cap } from 'kit';
import { openDice } from 'zolvery';
import { button, die, ev, onward, press, ready, send, span, table, type Ev, type Shot } from './shared/jan1-dice';
import * as T from 'repo/games/past-thirty/rules';

const cfg = {
  open: { count: 3 }, seeds: 150, max: 200,
  act: async (c: Cap, e: Ev, k: number) => {
    const [what, arg] = e.mv;
    if (what === 'give') {
      const who = c.loc('.z-rivals button').nth(arg - 1);
      await ready(c, who);
      await c.rec(0.5);
      await press(c, who, 0.8);
      return send(c, who, e, k);
    }
    if (what === 'keep') {
      const open = openDice(e.a.turn);
      if (open.length > 2) await press(c, button(c, /^Keep all/), 0.5);
      else for (const i of open) await press(c, die(c, i), 0.3);
      return send(c, '.z-reroll-go', e, k);
    }
    for (const i of arg) await press(c, die(c, i), 0.28);
    return send(c, '.z-reroll-go', e, k);
  },
  gap: (e: Ev) => (e.a.phase === 'climb' && e.b.phase === 'hunt' ? 1.3 : e.mv[0] === 'roll' ? 0.8 : 0.5),
};

const mine = (e: Ev) => !e.seat && e.a.turns > 0;
const same = (e: Ev) => (f: Ev) => f.a.turns === e.a.turns;
const picks = (e: Ev) => (e.mv[0] === 'roll' ? e.mv[1].length : 0);
const high = (e: Ev) => e.mv[1].every((i: number) => e.a.turn.dice[i] >= 5);

const shots: Record<string, Shot> = {
  // Keep high dice twice and climb.
  a: {
    n: 2, tail: 0.8,
    // Choose the last dice and rest on the total.
    post: async (c: Cap, M: any) => { for (const i of openDice(ev(M.r, M.at + 2).a.turn)) await press(c, die(c, i), 0.3); },
    rate: (e) => {
      const w = span(e, 3);
      if (!w.length || !mine(e) || e.a.phase !== 'climb' || e.a.turn.rolls !== 1) return 0;
      if (!w.slice(0, 2).every((f) => picks(f) >= 1 && picks(f) <= 2 && high(f) && f.b.phase === 'climb' && f.b.turn.dice.length)) return 0;
      if (picks(e) < 2 || w[2].mv[0] !== 'keep' || w[2].b.phase !== 'hunt') return 0;
      return w[2].b.target;
    },
  },
  // Stop at 33, then hunt threes.
  b: {
    rate: (e) => {
      if (!mine(e) || e.a.phase !== 'climb' || e.b.phase !== 'hunt' || e.b.target !== 3) return 0;
      if (e.mv[0] !== 'keep') return 0;
      const hunt = onward(ev(e.r, e.i + 1), (f) => f.a.phase === 'hunt' && f.b.phase === 'hunt');
      if (!hunt.length || T.hitsOf(hunt[0].b) < 2) return 0;
      const n = Math.min(2, hunt.length);
      return [T.hitsOf(hunt[n - 1].b) * 10 + n + (openDice(e.a.turn).length <= 3 ? 5 : 0), e.i, n + 1];
    },
  },
  // A big hunt, handed to a rival.
  c: {
    back: 1, tail: 1.2, win: true,
    rate: (e) => {
      if (!mine(e) || e.mv[0] !== 'give' || e.end || e.i < 2) return 0;
      const [x, y] = span(e, 2, -2);
      if (x.a.phase !== 'hunt' || y.a.phase !== 'hunt') return 0;
      const { points, hits } = e.b.last;
      const lead = e.a.tally.scores[e.mv[1]] <= e.a.tally.scores[0] ? 15 : 0;
      return hits >= 3 && T.hitsOf(x.a) === 0 && T.hitsOf(x.b) >= 2 ? points + lead : 0;
    },
  },
};

export default video({
  hook: 'Roll past 30 and hand out penalties',
  caption: 'Fall short of 30 and you take a penalty for each missing point. Two to five players can join.',
  ...table(cfg, shots, (e) => [e.a.phase, e.a.turn.dice, e.b.phase, e.b.turn.dice, e.b.target, e.b.tally.scores]),
  parts: [
    { take: 'a', cap: 'Keep high dice and roll the rest' },
    { take: 'b', cap: 'At 33, each 3 is 3 penalties for a rival' },
    { take: 'c', cap: 'Choose who takes the penalties' },
  ],
});
