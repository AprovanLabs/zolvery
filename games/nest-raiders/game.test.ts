import { describe, expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import {
  act,
  apply,
  emptyNest,
  HAND,
  legal,
  type Nest,
  outcome,
  over,
  type Play,
  playsOf,
  ROUNDS,
  type State,
  score,
  see,
  start,
  supply,
  TOP,
  turnOf,
  turnsLeft,
  type View,
} from './rules';
import summary from './summary';

const nest = (held: number[], height = 0, thorns = 0): Nest => ({ held, height, thorns });
const rng = () => chance('ab'.repeat(32));

function table(nests: Nest[], hand: string[]): State {
  const s = start(nests.length, rng());
  s.nests = nests;
  s.hands[0] = hand;
  return s;
}

describe('nest raiders', () => {
  it('scores hoards by height, and loose trinkets and thorns at one each', () => {
    expect(score(emptyNest())).toBe(0);
    expect(score(nest([3, 2, 0]))).toBe(7);
    expect(score(nest([3, 6, 1], 2, 1))).toBe(3 * 7 + 1 + 1);
    expect(score(nest([0, 0, 0], 4))).toBe(0);
  });

  it('deals four cards and one trinket each, hiding other hands', async () => {
    const m = await play(game, { seats: 3 });
    expect(m.manifest.shared).toBe(false);
    expect(m.turn).toEqual([0]);
    const v = await m.view(1);
    expect(v.hand).toEqual(m.state.hands[1]);
    expect(v.hand).toHaveLength(HAND);
    expect(Object.keys(v).sort()).toEqual(['hand', 'last', 'nests', 'turns']);
    expect((await m.view(null)).hand).toEqual([]);
    for (const n of v.nests) expect(score(n)).toBe(1);
    expect(await m.summary(summary)).toEqual({
      scores: [1, 1, 1],
      unit: 'points',
      note: `Round 1 of ${ROUNDS}`,
    });
  });

  it('stashes trinkets and finishes hoards', () => {
    const nests = [nest([2, 0, 0]), emptyNest()];
    expect(apply(nests, 0, { card: 'K2' }).hoard).toBe(true);
    expect(apply(nests, 0, { card: 'B1' }).hoard).toBe(false);
    expect(nests[0].held).toEqual([4, 1, 0]);
  });

  it('builds up to the top with twigs or any woven card', () => {
    const nests = [nest([0, 0, 0], TOP - 2), emptyNest()];
    expect(apply(nests, 0, { card: 'K1', weave: true }).built).toBe(1);
    expect(apply(nests, 0, { card: 'twigs' }).built).toBe(1);
    expect(nests[0]).toEqual(nest([0, 0, 0], TOP));
    expect(playsOf(nests, 0, 'twigs')).toEqual([]);
    expect(apply(nests, 0, { card: 'twigs', weave: true }).built).toBe(0);
  });

  it('raids only loose trinkets and built levels', () => {
    const nests = [nest([2, 0, 0]), nest([1, 3, 0], 2), nest([0, 0, 0])];
    expect(playsOf(nests, 0, 'snatch')).toEqual([{ card: 'snatch', at: 1, kind: 0 }]);
    expect(playsOf(nests, 0, 'topple')).toEqual([{ card: 'topple', at: 1 }]);
    expect(apply(nests, 0, { card: 'snatch', at: 1, kind: 0 }).hoard).toBe(true);
    apply(nests, 0, { card: 'topple', at: 1 });
    expect(nests[0]).toEqual(nest([3, 0, 0], 1));
    expect(nests[1]).toEqual(nest([0, 3, 0], 1));
  });

  it('stops one raid with each thorn', () => {
    const nests = [emptyNest(), nest([1, 0, 0], 1)];
    apply(nests, 1, { card: 'thorns' });
    apply(nests, 1, { card: 'thorns' });
    expect(playsOf(nests, 1, 'thorns')).toEqual([]);
    expect(apply(nests, 0, { card: 'snatch', at: 1, kind: 0 }).blocked).toBe(true);
    expect(apply(nests, 0, { card: 'topple', at: 1 }).blocked).toBe(true);
    expect(nests).toEqual([emptyNest(), nest([1, 0, 0], 1)]);
  });

  it('refuses bad moves', async () => {
    const m = await play(game);
    for (const bad of [null, 3, {}, { card: 'nope' }, { card: 7, weave: true }])
      expect(await m.refused(['play', bad])).toMatch(/hand/);
    const s = table([emptyNest(), nest([1, 0, 0])], ['snatch', 'topple']);
    const r = rng();
    expect(() => act(s, 0, { card: 'topple', at: 1 }, r)).toThrow(/built/);
    expect(() => act(s, 0, { card: 'snatch', at: 0, kind: 0 }, r)).toThrow(/loose/);
    expect(() => act(s, 0, { card: 'snatch', at: 1, kind: 2 }, r)).toThrow(/loose/);
    expect(() => act(s, 1, { card: 'snatch', weave: true }, r)).toThrow(/turn/);
  });

  it('gives everyone the same number of turns and reshuffles', () => {
    const r = rng();
    const s = start(4, r);
    expect(supply().length).toBeLessThan(4 * (ROUNDS + HAND));
    const taken = [0, 0, 0, 0];
    while (!over(s)) {
      const t = turnOf(s);
      expect(s.hands[t]).toHaveLength(HAND);
      expect(turnsLeft(s, t)).toBe(ROUNDS - taken[t]);
      act(s, t, { card: s.hands[t][0], weave: true }, r);
      taken[t]++;
    }
    expect(taken).toEqual([ROUNDS, ROUNDS, ROUNDS, ROUNDS]);
  });

  it('breaks ties by hoards, then trinkets', () => {
    const end = (a: Nest, b: Nest) => {
      const s = table([a, b], []);
      s.turns = 2 * ROUNDS;
      return outcome(s)!.winners;
    };
    expect(end(nest([3, 0, 0]), nest([1, 0, 0]))).toEqual([0]);
    expect(end(nest([2, 2, 0], 0, 1), nest([3, 0, 0]))).toEqual([1]);
    expect(end(nest([1, 0, 0], 0, 1), nest([1, 1, 0]))).toEqual([1]);
    expect(end(nest([1, 0, 0]), nest([0, 1, 0]))).toEqual([0, 1]);
  });
});

type Player = (v: View, seat: number, r: Random) => Play;
const bot =
  (s: Strength): Player =>
  (v, seat, r) =>
    choose(v, seat, s, r);

function share(a: Player, b: Player, games: number) {
  const r = chance('cd'.repeat(32));
  let won = 0;
  for (let g = 0; g < games; g++) {
    const s = start(2, r);
    const me = g % 2;
    while (!over(s)) {
      const t = turnOf(s);
      act(s, t, (t === me ? a : b)(see(s, t), t, r), r);
    }
    const w = outcome(s)!.winners;
    if (w.includes(me)) won += 1 / w.length;
  }
  return won / games;
}

describe('nest raiders bot', () => {
  it('finishes at every table size', async () => {
    for (const seats of [2, 3, 4]) {
      const m = await play(game, { seats });
      await m.autoplay(seats === 2 ? 'hard' : seats === 3 ? 'medium' : 'easy');
      expect(over(m.state)).toBe(true);
      expect(await m.summary(summary)).toEqual({
        scores: m.state.nests.map(score),
        unit: 'points',
      });
    }
  });

  it('takes the winning play on the last turn', () => {
    const s = table([nest([2, 3, 0], 1), nest([1, 0, 0])], ['B1', 'snatch', 'thorns', 'L1']);
    s.turns = 2 * ROUNDS - 2;
    for (const level of ['medium', 'hard'] as const)
      expect(choose(see(s, 0), 0, level, rng())).toEqual({ card: 'snatch', at: 1, kind: 0 });
  });

  it('leaves guarded nests alone when another rival is open', () => {
    const s = table(
      [nest([1, 0, 0]), nest([1, 0, 0], 0, 1), nest([1, 0, 0])],
      ['snatch', 'snatch', 'snatch', 'snatch'],
    );
    expect(choose(see(s, 0), 0, 'hard', rng())).toEqual({ card: 'snatch', at: 2, kind: 0 });
  });

  it('beats careless play', () => {
    const careless: Player = (v, seat, r) => r.pick(legal(v.nests, seat, v.hand));
    expect(share(bot('easy'), careless, 60)).toBeGreaterThan(0.75);
    expect(share(bot('hard'), bot('easy'), 120)).toBeGreaterThan(0.55);
  });
});
