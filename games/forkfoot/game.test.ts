import { describe, expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { type Fork, forkCourse, walks } from './forks';
import { game } from './game';
import summary from './summary';
import { choices, FORKS, LIMIT, opening, type Sides, valleyOf } from './valley';

// Long way 1-8 with inns on 2 and 6, short way 9-13 with mud on 10 and 12, then fork 14.
const FORK: Fork = {
  long: { length: 8, marks: [1, 5] },
  short: { length: 5, marks: [1, 3] },
  shape: [50, 50, 50, 50],
};
const COURSE = [FORK, FORK, FORK];
const V = valleyOf(COURSE);

async function arranged(sides: Sides, roll: number) {
  const m = await play(game, { seats: sides.length });
  Object.assign(m.state, { forks: COURSE, sides, turn: 0, dice: [roll], passed: [], last: null });
  m.match.turn = [0];
  return m;
}
const go = (from: number, to: number): ['move', { from: number; to: number }] => [
  'move',
  { from, to },
];

describe('forkfoot', () => {
  it('opens with a roll and refuses bad moves', async () => {
    const m = await play(game);
    expect(m.state.dice).toHaveLength(1);
    expect(m.state.forks).toHaveLength(FORKS);
    expect(await m.refused(['roll'])).toMatch(/Play the dice/);
    expect(await m.refused(['move', null])).toMatch(/Pick a traveler/);
    expect(await m.refused(go(0, 99))).toMatch(/can't reach/);
    expect(await m.refused(go(3, 4))).toMatch(/can't reach/);
    const s = await m.summary(summary);
    expect(s?.scores).toEqual([0, 0]);
    expect(s?.board?.rows).toBeLessThanOrEqual(20);
  });

  it('offers both ways at a fork and passes the turn', async () => {
    expect(choices(V, opening(2), 0, 1).map((c) => [c.to, c.way])).toEqual([
      [1, 1],
      [9, 2],
    ]);
    const m = await arranged(opening(2), 1);
    await m.move(go(0, 9));
    expect(m.state.sides[0]).toEqual([9, 0]);
    expect(m.state.turn).toBe(1);
  });

  it('rolls again after an inn', async () => {
    const m = await arranged(opening(2), 2);
    await m.move(go(0, 2));
    expect(m.state.turn).toBe(0);
    expect(m.state.dice).toHaveLength(1);
  });

  it('keeps travelers out of mud', async () => {
    const m = await arranged(opening(2), 2);
    expect(await m.refused(go(0, 10))).toMatch(/mud/);
    expect(
      choices(
        V,
        [
          [9, V.end],
          [0, 0],
        ],
        0,
        1,
      ),
    ).toEqual([]);
  });

  it('sends a rival back to the start', async () => {
    const m = await arranged(
      [
        [0, 0],
        [3, 0],
      ],
      3,
    );
    await m.move(go(0, 3));
    expect(m.state.sides).toEqual([
      [3, 0],
      [0, 0],
    ]);
    expect(m.state.last?.hit).toBe(1);
  });

  it('never lands on its own traveler', async () => {
    const m = await arranged(
      [
        [0, 3],
        [0, 0],
      ],
      3,
    );
    expect(await m.refused(go(0, 3))).toMatch(/other traveler/);
  });

  it('walks on past the next fork', async () => {
    expect(walks(V, 13, 2)).toEqual([
      [14, 15],
      [14, 23],
    ]);
    expect(walks(V, 0, 6).filter((p) => p.at(-1) === 14)).toHaveLength(1);
  });

  it('wins when both travelers reach the top', async () => {
    const m = await arranged(
      [
        [V.end - 1, V.end],
        [0, 0],
      ],
      6,
    );
    expect(await m.bot(0, 'hard')).toEqual(go(V.end - 1, V.end));
    expect(await m.bot(0, 'medium')).toEqual(go(V.end - 1, V.end));
    await m.move(go(V.end - 1, V.end));
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0 }]);
  });

  it('stops at the move limit', async () => {
    const m = await arranged(
      [
        [0, 0],
        [20, 0],
      ],
      1,
    );
    m.state.moves = LIMIT - 1;
    await m.move(go(0, 1));
    expect(m.result).toEqual({ winners: [1] });
  });

  it('falls back when no marks fit', () => {
    const made = forkCourse(chance('ab'.repeat(32)), {
      count: 2,
      lengths: [[3, 2]],
      marks: [3, 2],
      fallback: FORK,
    });
    expect(made).toEqual([FORK, FORK]);
  });

  it('finishes games for two and four', async () => {
    for (const seats of [2, 4]) {
      const m = await play(game, { seats });
      expect(m.state.sides).toHaveLength(seats);
      await m.autoplay('medium');
      expect(m.result?.winners).toHaveLength(1);
    }
  });
});
