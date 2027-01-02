import { video, type Cap } from 'kit';
import { button, press, send, span, table, type Ev, type Shot } from './shared/jan1-dice';
import * as M from 'repo/games/meyer/rules';

const group = (v: number) => (v === 21 ? '21' : M.isPair(v) ? 'Pairs' : v > 60 ? '60s' : v > 50 ? '50s' : '31–43');
const choice = (c: Cap, label: string, v: string | number) => c.loc(`.z-choice[aria-label="${label}"] button`).filter({ hasText: new RegExp(`^${v}$`) });

const cfg = {
  open: { count: 2 }, seeds: 200, max: 200, crop: ['.z-seats', '.z-controls'],
  act: async (c: Cap, e: Ev, k: number) => {
    const [what, v] = e.mv;
    if (what === 'roll') return send(c, '.z-reroll-go', e, k);
    if (what === 'lift') return send(c, button(c, 'Lift cup'), e, k);
    const open = M.above(e.a.claim?.value ?? null), has = M.rollOf(e.a.dice);
    let now = open.includes(has) ? has : open[0];
    if (group(now) !== group(v)) {
      await press(c, choice(c, 'Kind of roll', group(v)), 0.35);
      now = group(has) === group(v) && open.includes(has) ? has : open.find((x) => group(x) === group(v))!;
    }
    if (now !== v) await press(c, choice(c, 'Claim', v), 0.3);
    return send(c, button(c, /^Claim/), e, k, v === 44 ? 0.6 : 0.2);
  },
  gap: (e: Ev) => (e.mv[0] === 'roll' ? (e.seat ? 0.45 : 1) : e.mv[0] === 'claim' ? (e.seat ? 1 : 0.6) : 0.6),
};

const real = (s: any) => M.rollOf(s.dice);
const lied = (e: Ev) => e.mv[0] === 'lift' && e.b.past[e.b.past.length - 1].lied;
const is = (w: Ev[], ...names: string[]) => w.length === names.length && w.every((f, i) => f.mv[0] === names[i]);

/** I claim a pair over a weak roll, and my rival believes it. */
const bluff = async (s: any, seat: number, _: number, bot: any) => {
  if (!seat && s.holding && !s.blind && s.claim && M.rankOf(s.claim.value) <= M.rankOf(61) && M.rankOf(real(s)) < M.rankOf(51)) return ['claim', 44];
  if (seat && !s.holding && s.claim?.value === 44 && s.claim.seat === 0) return ['roll'];
  if (seat && s.holding && s.claim?.value === 44 && M.rankOf(real(s)) < M.rankOf(55)) return ['claim', 55];
  return bot();
};

const shots: Record<string, Shot> = {
  // Believe a claim, roll better, and say so.
  a: {
    n: 4, seeds: 400,
    gap: (e: Ev) => (e.seat ? 0.45 : 1),
    rate: (e) => {
      const w = span(e, 4);
      if (e.seat || !e.a.claim || !is(w, 'roll', 'claim', 'roll', 'claim') || e.a.past.length < 1 || e.a.claim.blind || w[3].mv[1] === 21 || M.isPair(w[3].mv[1])) return 0;
      const was = e.a.claim.value, now = w[1].mv[1];
      return now === real(e.b) && now !== 21 && !M.isPair(now) && M.rankOf(now) - M.rankOf(was) >= 2 ? M.rankOf(now) - M.rankOf(was) : 0;
    },
  },
  // A weak roll passed off as double fours.
  b: {
    n: 4, choose: bluff, seeds: 40,
    gap: (e: Ev) => (e.seat ? 0.4 : 0.9),
    rate: (e) => {
      const w = span(e, 4);
      if (e.seat || !e.a.claim || !is(w, 'roll', 'claim', 'roll', 'claim') || w[1].mv[1] !== 44 || e.a.past.length < 1) return 0;
      return M.rankOf(real(e.b)) < 5 ? 10 - M.rankOf(real(e.b)) : 0;
    },
  },
  // Catch a rival's bluff on their last life.
  c: {
    back: 2, win: true, tail: 1.3, crop: ['.z-seats', '.z-status'], extra: 66,
    rate: (e) => {
      if (e.seat || !e.end || !lied(e) || e.b.tally.scores[1] !== 0) return 0;
      const w = span(e, 3, -2);
      if (!is(w, 'roll', 'claim', 'lift') || !w[0].a.claim) return 0;
      const v = e.a.claim.value;
      return 1 + (M.rankOf(v) - M.rankOf(real(e.a))) + e.b.tally.scores[0] * 3 + (M.isPair(v) ? 30 : 0);
    },
  },
};

export default video({
  hook: 'Lie about the dice hidden under your cup',
  caption: 'A 2 and a 1 is called Meyer and beats every other roll, even double sixes. Up to six people can play.',
  mood: 'sneaky',
  ...table(cfg, shots, (e) => [e.a.claim?.value, e.a.dice, e.b.dice, e.b.tally.scores]),
  parts: [
    { take: 'a', cap: 'Each claim has to beat the last' },
    { take: 'b', cap: 'Bluff when your roll falls short' },
    { take: 'c', cap: 'Lift the cup to catch a bluff' },
  ],
});
