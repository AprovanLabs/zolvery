import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { courseOf, HOME, LAP, layoutOf, ODDS, QUARTER, race, routeFrom } from './race';
import summary from './summary';

/** Two pieces each. Pieces not given wait in harbor. */
async function arranged(sides: number[][], dice: number[]) {
  const m = await play(game, { seats: sides.length, settings: { pieces: '2' } });
  const at = sides.flatMap((l) => [l[0] ?? -1, l[1] ?? -1]);
  Object.assign(m.state, { at, turn: 0, dice, passed: [], spent: [] });
  m.match.turn = [0];
  return m;
}
/** The step of the second of two players on the first player's step `k`. */
const foe = (k: number) => (k + 2 * QUARTER) % (4 * QUARTER);

describe('uckers', () => {
  it('leads each route into its own lane', () => {
    const l = layoutOf(4);
    for (let q = 0; q < 4; q++) {
      const r = routeFrom(q);
      expect(new Set(r).size).toBe(HOME);
      for (let k = 1; k < HOME; k++) {
        const [a, b] = [l.at[r[k - 1]], l.at[r[k]]];
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1.5);
      }
    }
    expect(ODDS[5].p).toBeCloseTo(16 / 36);
  });

  it('launches with a six and rolls again', async () => {
    const m = await arranged([[], []], [6, 2]);
    expect(await m.refused(['move', [0, 2, 0]])).toMatch(/can't move/);
    await m.move(['move', [0, 6, 0]]);
    expect(m.state.at[0]).toBe(0);
    expect(race.counts(m.state)).toEqual([2]);
    await m.move(['move', [0, 2, 0]]);
    expect(m.state.at[0]).toBe(2);
    expect(m.state.last?.again).toBe(true);
  });

  it('splits dice or plays the total', async () => {
    const m = await arranged([[3, 10], []], [2, 3]);
    await m.move(['move', [0, 2, 0]]);
    expect(m.state.turn).toBe(0);
    await m.move(['move', [1, 3, 0]]);
    expect(m.state.at.slice(0, 2)).toEqual([5, 13]);
    expect(m.state.last?.again).toBe(false);
    const n = await arranged([[3, 10], []], [2, 3]);
    await n.move(['move', [0, 5, 0]]);
    expect(n.state.at[0]).toBe(8);
    expect(n.state.spent).toEqual([]);
  });

  it('sends a lone enemy back to harbor', async () => {
    const m = await arranged([[3], [foe(5)]], [2, 2]);
    await m.move(['move', [0, 2, 0]]);
    expect(m.state.at[2]).toBe(-1);
  });

  it('stops enemies at a barrier', async () => {
    const m = await arranged(
      [
        [3, 20],
        [foe(5), foe(5)],
      ],
      [2, 3],
    );
    expect(race.moves(m.state).every((x) => x.piece === 1)).toBe(true);
  });

  it('breaks a barrier with another', async () => {
    const m = await arranged(
      [
        [3, 3],
        [foe(5), foe(5)],
      ],
      [2, 3],
    );
    expect(await m.refused(['move', [0, 2, 0]])).toMatch(/can't move/);
    expect(await m.bot(0, 'hard')).toEqual(['move', [0, 2, 1]]);
    await m.move(['move', [0, 2, 1]]);
    expect(m.state.at).toEqual([5, 5, -1, -1]);
  });

  it('needs the exact count to get home', () => {
    const c = courseOf(2, 2);
    expect(c.try([HOME - 2, -1, -1, -1], 0, 3)).toBeNull();
    expect(c.inLane(0, LAP)).toBe(true);
  });

  it('ends when the last piece is home', async () => {
    const m = await arranged([[HOME, HOME - 2], []], [2, 3]);
    await m.move(['move', [1, 2, 0]]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0 }]);
    expect((await m.summary(summary))?.scores).toEqual([2, 0]);
  });

  it('keeps partners off one square and lets them help', async () => {
    const m = await arranged([[3], [], [foe(5)], []], [2, 3]);
    expect(await m.refused(['move', [0, 2, 0]])).toMatch(/can't move/);
    await m.move(['move', [0, 3, 0]]);
    const n = await arranged([[HOME, HOME], [], [HOME, HOME - 2], []], [2, 3]);
    expect(race.seat(n.state, 2)).toBe(2);
    await n.move(['move', [5, 2, 0]]);
    expect(n.result).toEqual({ winners: [0, 2] });
  });

  it('finds a move on a crowded board for four', async () => {
    const m = await play(game, { seats: 4, settings: { pieces: '4' } });
    m.state.at = [1, 1, 5, 9, 3, 6, 6, 14, 2, 7, 12, -1, 4, 8, 8, 20];
    Object.assign(m.state, { turn: 0, dice: [3, 4] });
    m.match.turn = [0];
    await m.move((await m.bot(0, 'hard'))!);
    expect(m.state.plies).toBe(1);
  });
});
