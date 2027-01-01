import { describe, expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import {
  BOWLS,
  COMBO,
  drop,
  fill,
  OTHER,
  outcome,
  over,
  PILE_MAX,
  rowHope,
  rowScore,
  SAME,
  type State,
  start,
  type Take,
  TURNS,
  take,
  total,
  turnOf,
  turnsLeft,
  VARIED,
} from './rules';
import summary from './summary';

async function set() {
  const m = await play(game);
  m.state.bowls = [
    [2, 1, 1],
    [0, 3, 1],
    [1, 0, 3],
    [2, 2, 0],
    [1, 1, 1],
  ];
  return m;
}
const go = (from: number, shape: number, col: number): ['take', Take] => [
  'take',
  { from, shape, col },
];

describe('pebble pantry', () => {
  it('seats two to four', async () => {
    for (const seats of [2, 3, 4]) {
      const m = await play(game, { seats });
      expect(m.manifest.shared).toBe(true);
      expect(m.state.racks).toHaveLength(seats);
      expect(m.state.bowls).toHaveLength(BOWLS + 1);
      expect([...m.state.bowls[BOWLS]].sort()).toEqual([0, 2, 3]);
      expect(m.turn).toEqual([0]);
    }
  });

  it('never fills a bowl with one shape', () => {
    const r = chance('ab'.repeat(32));
    for (let i = 0; i < 100; i++) {
      const bowls = fill(BOWLS, r);
      expect(bowls).toHaveLength(BOWLS);
      for (const b of bowls) {
        expect(total(b)).toBe(4);
        expect(Math.max(...b)).toBeLessThan(4);
      }
    }
  });

  it('spills the rest of a bowl into the pile', async () => {
    const m = await set();
    await m.move(go(0, 0, 2));
    expect(m.state.bowls[0]).toEqual([0, 0, 0]);
    expect(m.state.bowls[BOWLS]).toEqual([1, 2, 2]);
    expect(m.state.racks[0][2]).toEqual([0, 0]);
    await m.move(go(BOWLS, 1, 0));
    expect(m.state.bowls[BOWLS]).toEqual([1, 0, 2]);
    expect(m.state.racks[1][0]).toEqual([1, 1]);
    expect(turnsLeft(m.state, 0)).toBe(TURNS - 1);
    expect(await m.summary(summary)).toMatchObject({ scores: [0, 0], note: `Turn 2 of ${TURNS}` });
  });

  it('holds at most three of a shape in the pile', async () => {
    const m = await set();
    m.state.bowls[BOWLS] = [0, 2, 0];
    await m.move(go(1, 2, 0));
    expect(m.state.bowls[BOWLS]).toEqual([0, PILE_MAX, 0]);
  });

  it('refuses bad moves', async () => {
    const m = await set();
    expect(await m.refused(go(1, 0, 0))).toMatch(/gone/);
    expect(await m.refused(go(9, 0, 0))).toMatch(/Pick/);
    expect(await m.refused(go(0, 3, 0))).toMatch(/Pick/);
    expect(await m.refused(go(0, 0, 4))).toMatch(/column/);
    expect(await m.refused(['take', null])).toMatch(/Pick/);
    expect(await m.refused(go(0, 0, 0), 1)).toMatch(/turn/);
    m.state.racks[0][0] = [0, 0, 0, 0];
    expect(await m.refused(go(0, 0, 0))).toMatch(/full/);
  });

  it('scores rows by their shapes', () => {
    expect(rowScore([2, 2, 2, 2])).toBe(SAME);
    expect(rowScore([0, 1, 2, 2])).toBe(VARIED);
    expect(rowScore([0, 1, 1, 0])).toBe(OTHER);
    expect(rowHope([1, 1])).toBe(SAME);
    expect(rowHope([1, 0, 0])).toBe(VARIED);
  });

  it('clears full rows and charges for spills', async () => {
    const m = await set();
    m.state.racks[0] = [[1, 0, 2], [1, 1], [1, 2], []];
    await m.move(go(1, 1, 3));
    expect(m.state.last!.rows).toEqual([
      [1, 1, 1, 1],
      [0, 1, 2, 1],
    ]);
    expect(m.state.scores[0]).toBe(SAME + VARIED + COMBO);
    expect(m.state.racks[0]).toEqual([[2], [], [], [1]]);
    const d = drop([[0, 0, 0], [], [], []], 0, 1, 3);
    expect(d.spilled).toBe(2);
    expect(d.gain).toBe(-2);
  });

  it('refills once the last bowl empties and ends after the last turn', async () => {
    const m = await set();
    m.state.bowls = [
      [2, 1, 1],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
      [1, 0, 0],
    ];
    await m.move(go(BOWLS, 0, 0));
    expect(m.state.last!.refilled).toBe(false);
    await m.move(go(0, 1, 0));
    expect(m.state.last!.refilled).toBe(true);
    for (const b of m.state.bowls.slice(0, BOWLS)) expect(total(b)).toBe(4);
    expect(m.state.bowls[BOWLS]).toEqual([2, 0, 1]);
    m.state.moves = TURNS * 2 - 1;
    m.state.scores = [5, 9];
    await m.move(go(BOWLS, 0, 0));
    expect(m.result).toEqual({ winners: [1] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 1, value: 1 }]);
  });

  it('breaks ties by the pebbles left over', async () => {
    const m = await set();
    const s = m.state;
    s.moves = TURNS * 2;
    s.scores = [8, 8];
    expect(outcome(s)).toEqual({ winners: [0, 1] });
    s.racks[0][0] = [1, 2];
    expect(outcome(s)).toEqual({ winners: [1], label: 'Tied on 8, won with fewer pebbles left' });
  });
});

type Player = (s: State, seat: number, r: Random) => Take;
const bot =
  (level: Strength): Player =>
  (s, seat, r) =>
    choose(s, seat, level, r);
const any: Player = (s, seat, r) => {
  const all: Take[] = [];
  s.bowls.forEach((b, from) => {
    b.forEach((c, shape) => {
      if (c)
        s.racks[seat].forEach((col, i) => {
          if (col.length < 4) all.push({ from, shape, col: i });
        });
    });
  });
  return r.pick(all);
};

function share(a: Player, b: Player, seats: number, games: number) {
  const r = chance('cd'.repeat(32));
  let won = 0;
  for (let g = 0; g < games; g++) {
    const s = start(seats, r);
    const me = g % seats;
    while (!over(s)) {
      const t = turnOf(s);
      take(s, t, (t === me ? a : b)(s, t, r), r);
    }
    if (outcome(s)!.winners.includes(me)) won++;
  }
  return won / games;
}

describe('pebble pantry bot', () => {
  it('finishes at every table size', async () => {
    for (const seats of [2, 3, 4]) {
      const m = await play(game, { seats });
      // A whole match of searching takes long in the sandbox.
      await m.autoplay(seats === 4 ? 'hard' : 'medium');
      expect(m.state.moves).toBe(TURNS * seats);
    }
  });

  it('completes a row of one shape', async () => {
    const m = await set();
    m.state.moves = (TURNS - 1) * 2;
    m.state.racks[0] = [[2], [2], [2], []];
    expect(await m.bot(0, 'hard')).toMatchObject(['take', { shape: 2, col: 3 }]);
  });

  it('beats random play', () => {
    expect(share(bot('easy'), any, 2, 20)).toBeGreaterThan(0.8);
    expect(share(bot('medium'), any, 4, 8)).toBeGreaterThan(0.7);
  });

  it('plays harder at bigger tables', () => {
    expect(share(bot('hard'), bot('medium'), 3, 24)).toBeGreaterThan(0.45);
    expect(share(bot('hard'), bot('medium'), 4, 24)).toBeGreaterThan(0.35);
  });
});
