import { describe, expect, it } from 'vitest';
import { bestOf, type Random, type Strength, without } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import {
  clothOf,
  gain,
  HAND,
  isLoom,
  keep,
  kindOf,
  nextSeat,
  outcome,
  over,
  PICKS,
  scores,
  see,
  start,
  supply,
  threadOf,
  total,
  type View,
  type Weave,
} from './rules';
import summary from './summary';

type Player = (v: View, seat: number, r: Random) => Weave;
const bot =
  (s: Strength): Player =>
  (v, seat, r) =>
    choose(v, seat, s, r);
const greedy: Player = (v, seat, r) => {
  const c = clothOf(v.kept[seat]);
  return bestOf(v.hand, (x) => gain(c, x), r)!;
};
const careless: Player = (v, _, r) => r.pick(v.hand);

function simulate(players: Player[], r: Random) {
  const s = start(players.length, r);
  while (!over(s)) {
    const picks = players.map((p, i) => p(see(s, i), i, r));
    picks.forEach((c, i) => {
      keep(s, i, c, r);
    });
  }
  return scores(s.kept);
}

/** The share of games `a` wins against a table of `b`, moving around the seats. */
function share(a: Player, b: Player, seats: number, games: number) {
  const r = chance('cd'.repeat(32));
  let won = 0;
  for (let g = 0; g < games; g++) {
    const me = g % seats;
    const all = simulate(
      Array.from({ length: seats }, (_, i) => (i === me ? a : b)),
      r,
    );
    const top = Math.max(...all);
    if (all[me] === top) won += 1 / all.filter((x) => x === top).length;
  }
  return won / games;
}

describe('spool and loom', () => {
  it('scores thread times looms for each kind', () => {
    const cloth = clothOf(['W3', 'W3', 'W2', 'WX', 'WX', 'L3', 'SX']);
    expect(cloth).toEqual([8, 3, 0, 2, 0, 1]);
    expect(total(cloth)).toBe(16);
    expect(gain(cloth, 'W2')).toBe(4);
    expect(gain(cloth, 'WX')).toBe(8);
    expect(gain(cloth, 'LX')).toBe(3);
  });

  it('deals bigger spools and twice the looms in the second round', () => {
    for (const n of [3, 4, 5])
      for (const round of [0, 1]) {
        const cards = supply(n, round, 1);
        expect(cards).toHaveLength(n * HAND);
        expect(cards.filter(isLoom)).toHaveLength(n * (round + 1));
        for (const c of cards.filter((x) => !isLoom(x)))
          expect([round + 1, round + 2]).toContain(threadOf(c));
        const per = [0, 1, 2].map((k) => cards.filter((c) => kindOf(c) === k).length);
        expect(Math.max(...per) - Math.min(...per)).toBeLessThanOrEqual(1);
      }
  });

  it('hides hands and choices until everyone has chosen', async () => {
    const m = await play(game, { seats: 4 });
    expect(m.manifest.shared).toBe(false);
    expect(m.turn).toEqual([0, 1, 2, 3]);
    const before = m.state.hands;
    await m.move(['keep', before[1][0]], 1);
    expect(m.turn).toEqual([0, 2, 3]);
    expect((await m.view(1)).mine).toBe(before[1][0]);
    const other = await m.view(0);
    expect(other).toEqual({
      hand: before[0],
      kept: [[], [], [], []],
      mine: null,
      ready: [false, true, false, false],
    });
    expect((await m.view(null)).hand).toEqual([]);
    await m.refused(['keep', before[1][1]], 1);
    for (const s of [0, 2, 3]) await m.move(['keep', before[s][0]], s);
    for (const s of [0, 1, 2, 3]) {
      expect(m.state.kept[s]).toEqual([before[s][0]]);
      expect(m.state.hands[(s + 1) % 4]).toEqual(without(before[s], before[s][0]));
    }
  });

  it('refuses cards that are not in hand', async () => {
    const m = await play(game);
    for (const bad of ['W3', 'nope', 3, null])
      expect(await m.refused(['keep', bad])).toMatch(/hand/);
  });

  it('gives away the last card and passes back the other way', async () => {
    const m = await play(game, { seats: 3 });
    expect(await m.summary(summary)).toEqual({
      scores: [0, 0, 0],
      unit: 'points',
      note: 'Round 1 of 2',
    });
    const round = async () => {
      for (let i = 0; i < HAND - 1; i++)
        for (const s of [0, 1, 2]) await m.move(['keep', m.state.hands[s][0]], s);
    };
    await round();
    expect(m.state.kept.map((k) => k.length)).toEqual([6, 6, 6]);
    expect(m.state.hands[0]).toHaveLength(6);
    expect((await m.summary(summary))?.note).toBe('Round 2 of 2');
    const before = m.state.hands;
    for (const s of [0, 1, 2]) await m.move(['keep', before[s][0]], s);
    expect(nextSeat(0, 3, 1)).toBe(2);
    expect(m.state.hands[2]).toEqual(without(before[0], before[0][0]));
    await m.autoplay();
    expect(m.state.kept.every((k) => k.length === PICKS)).toBe(true);
    const all = scores(m.state.kept);
    expect(all[m.result!.winners[0]]).toBe(Math.max(...all));
    expect(await m.summary(summary)).toEqual({ scores: all, unit: 'points' });
  });

  it('shares a tied win', () => {
    const s = start(3, chance('ab'.repeat(32)));
    const full = (c: Weave[]) => [...c, ...Array(PICKS - c.length).fill('L1')];
    s.kept = [full(['W2', 'WX']), full(['S2', 'SX']), full([])];
    expect(outcome(s)).toEqual({ winners: [0, 1] });
  });
});

describe('spool and loom bot', () => {
  it('finishes at every table size', async () => {
    for (const seats of [3, 4, 5]) {
      const m = await play(game, { seats });
      await m.autoplay(seats === 4 ? 'medium' : 'easy');
      expect(over(m.state)).toBe(true);
    }
  });

  it('ignores hidden choices', async () => {
    const moves = [];
    for (const i of [0, 5]) {
      const m = await play(game);
      await m.move(['keep', m.state.hands[1][i]], 1);
      moves.push(await m.bot(0, 'hard'));
    }
    expect(moves[0]).toEqual(moves[1]);
  });

  it('takes the points on offer at the end', () => {
    const r = chance('ab'.repeat(32));
    const s = start(3, r);
    while (s.kept[0].length < PICKS - 2) for (const i of [0, 1, 2]) keep(s, i, s.hands[i][0], r);
    s.kept[0] = ['W3', 'W3', 'WX', 'WX', 'W2', 'W2', 'W2', 'W2', 'W2', 'W2'];
    s.hands[0] = ['L2', 'WX'];
    expect(choose(see(s, 0), 0, 'hard', r)).toBe('WX');
    expect(choose(see(s, 0), 0, 'medium', r)).toBe('WX');
  });

  it('beats careless and short-sighted play', () => {
    expect(share(bot('easy'), careless, 3, 80)).toBeGreaterThan(0.6);
    expect(share(bot('medium'), bot('easy'), 3, 80)).toBeGreaterThan(0.45);
    expect(share(bot('medium'), greedy, 4, 100)).toBeGreaterThan(0.33);
    expect(share(bot('hard'), greedy, 3, 12)).toBeGreaterThan(0.45);
  });
});
