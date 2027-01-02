import { video, type Cap } from 'kit';
import { button, die, ev, onward, press, send, table, type Ev, type Shot } from './shared/jan1-dice';
import * as Q from 'repo/games/4-2-1/rules';

const cfg = {
  open: { count: 3 }, seeds: 150, max: 200,
  act: async (c: Cap, e: Ev, k: number) => {
    if (e.mv[0] === 'stop') return send(c, button(c, 'Stop here'), e, k, 0.4);
    for (const i of [0, 1, 2]) if (e.a.turn.dice.length && e.mv[1].includes(i) !== !!e.a.turn.kept[i]) await press(c, die(c, i), 0.3);
    return send(c, '.z-reroll-go', e, k);
  },
  gap: (e: Ev) => (e.seat ? (e.mv[0] === 'roll' ? 0.6 : 0.3) : e.mv[0] === 'roll' ? 0.8 : 0.4),
};

const closed = (e: Ev) => e.b.tally.past.length > e.a.tally.past.length;
/** The moves left in the round that `e` is in. */
const rest = (e: Ev) => onward(e, (f) => f.a.tally.past.length === e.a.tally.past.length);
/** My moves left in this turn. */
const myTurn = (e: Ev) => onward(e, (f) => !f.seat && f.a.hands.length === e.a.hands.length && f.a.tally.past.length === e.a.tally.past.length);
const reroll = (e: Ev) => !e.seat && e.mv[0] === 'roll' && e.a.turn.dice.length > 0 && e.mv[1].length > 0;
const mid = (e: Ev) => e.a.tally.past.length > 0;

const shots: Record<string, Shot> = {
  // Keep dice and turn a plain roll into a good one.
  a: {
    seeds: 600, tail: 1.2,
    rate: (e) => {
      if (!reroll(e) || !mid(e) || Q.read(e.a.turn.dice).kind !== 'plain' || !e.a.hands.length || e.a.tally.scores[0] < 6) return 0;
      // Stop filming before the hand is handed in, while the dice are still bright.
      const w = myTurn(e), last = w[w.length - 1];
      if (w.length < 2 || last.mv[0] !== 'stop' || w.slice(0, -1).some((f) => !f.mv[1].length)) return 0;
      const { kind, worth } = Q.read(last.a.turn.dice);
      if (kind !== 'pair' && kind !== 'triple') return 0;
      if (Q.rankOf(last.a.turn.dice) <= Q.rankOf(Q.standing(e.a.hands).top.dice)) return 0;
      if (w.length === 3 && Q.read(e.b.turn.dice).kind !== 'plain') return 0;
      const back = e.a.turn.rolls === 1 && w.length === 2 ? 1 : 0;
      return [worth + (w.length === 3 ? 8 : 0) + (kind === 'pair' ? 3 : 0) + (e.mv[1].length === 2 ? 2 : 0), e.i - back, w.length - 1 + back];
    },
  },
  // Stop on the first roll, so everyone else gets one.
  b: {
    rate: (e) => {
      if (e.seat || !mid(e) || e.mv[0] !== 'stop' || e.a.hands.length || e.a.turn.rolls !== 1) return 0;
      const { kind, worth } = Q.read(e.a.turn.dice);
      const w = rest(e), last = w[w.length - 1];
      if (kind !== 'run' || w.length !== 3 || !closed(last) || last.end || last.b.last.winner !== 0) return 0;
      return [worth + (e.a.tally.scores[0] <= 12 ? 3 : 0) + (last.b.last.hands[2] && Q.read(last.b.last.hands[2].dice).kind === 'plain' ? 1 : 0), e.i, 3];
    },
    gap: (e: Ev) => (e.seat ? 1 : 0.8),
    lead: 0.6,
  },
  // Chase 4-2-1 and hand over eight tokens.
  c: {
    from: 540, seeds: 1, tail: 1.2,
    rate: (e) => {
      if (!closed(e) || e.b.last.winner !== 0 || e.b.last.moved !== 8) return 0;
      let j = e.i;
      while (j > 0 && (e.r.log[j].seat || e.r.log[j].move[0] !== 'roll')) j--;
      const hit = ev(e.r, j);
      if (!reroll(hit) || hit.mv[1].length !== 2) return 0;
      const after = e.i - j;
      if (after > 2) return 0;
      const before = ev(e.r, j - 1);
      const back = !after && reroll(before) && before.a.hands.length === hit.a.hands.length ? 1 : 0;
      return [1 + (e.end ? 10 : 0) + (e.won ? 5 : 0) + (mid(e) ? 3 : 0) + back * 30 - after, j - back, after + back + 1];
    },
  },
};

export default video({
  hook: 'Get rid of your tokens by winning rounds',
  caption: 'This French dice game is named after its best roll. Be the first to get rid of all your tokens.',
  ...table(cfg, shots, (e) => [e.a.turn.dice, e.a.turn.rolls + '/' + e.a.turn.limit, e.b.turn.dice, e.b.hands.map((h: any) => Q.short(h.dice)), e.b.tally.scores, closed(e) && e.b.last.moved]),
  parts: [
    { take: 'a', cap: 'Hold on to the dice you want' },
    { take: 'b', cap: 'Roll once and rivals get just one roll' },
    { take: 'c', cap: 'Roll 4-2-1 to pass on eight tokens' },
  ],
});
