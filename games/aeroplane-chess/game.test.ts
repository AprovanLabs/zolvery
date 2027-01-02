import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import {
  colorOf,
  courseOf,
  crossed,
  FLIGHT,
  flew,
  HOME,
  LANDING,
  LAP,
  leapsFrom,
  routeFrom,
} from './race';
import summary from './summary';

/** Two players with three planes each. Planes not given wait in the hangar. */
async function arranged(mine: number[], theirs: number[], die: number) {
  const m = await play(game, { seats: 2 });
  const fill = (l: number[]) => [0, 1, 2].map((i) => l[i] ?? -1);
  Object.assign(m.state, { at: [...fill(mine), ...fill(theirs)], turn: 0, dice: [die] });
  m.state.passed = [];
  m.match.turn = [0];
  return m;
}
/** The step of the second of two players on the first player's step `k`. */
const foe = (k: number) => (k + 18) % 36;

describe('aeroplane chess', () => {
  it('leaps between squares of one color', () => {
    for (let q = 0; q < 4; q++) {
      const r = routeFrom(q);
      expect(r).toHaveLength(HOME);
      for (let k = 0; k < HOME; k++) {
        const leaps = leapsFrom(k);
        if (!leaps) continue;
        for (const j of [k, ...leaps]) {
          expect(j).toBeLessThan(LAP);
          expect(colorOf(r[j])).toBe(q);
        }
      }
      expect(routeFrom((q + 2) % 4)).toContain(crossed(q));
    }
  });

  it('launches on five or six and rolls again after six', async () => {
    const m = await arranged([], [], 6);
    await m.move(['move', [0, 6, 0]]);
    expect(m.state.at[0]).toBe(0);
    expect(m.state.last?.again).toBe(true);
    const n = await arranged([], [], 5);
    await n.move(['move', [0, 5, 0]]);
    expect(n.state.last?.again).toBe(false);
    expect(courseOf(2, 3).try([-1, -1, -1, -1, -1, -1], 0, 4)).toBeNull();
  });

  it('leaps four ahead and captures at both ends', async () => {
    const m = await arranged([0], [foe(3), foe(7)], 3);
    await m.move(['move', [0, 3, 0]]);
    expect(m.state.at[0]).toBe(7);
    expect(m.state.at.slice(3, 5)).toEqual([-1, -1]);
  });

  it('flies across and knocks down a plane in the lane below', async () => {
    const m = await arranged([9], [HOME - 2, HOME - 3], 2);
    await m.move(['move', [0, 2, 0]]);
    expect(m.state.at[0]).toBe(LANDING + 4);
    expect(m.state.at.slice(3, 5)).toEqual([-1, HOME - 3]);
    expect(flew(m.state.last!.land, m.state.last!.to)).toBe(true);
  });

  it('leaps once before a flight', async () => {
    const m = await arranged([5], [], 2);
    await m.move(['move', [0, 2, 0]]);
    expect(m.state.at[0]).toBe(LANDING);
    expect(flew(7, LANDING)).toBe(true);
    expect(flew(FLIGHT, FLIGHT)).toBe(false);
  });

  it('takes a capture', async () => {
    const m = await arranged([24, 12], [foe(26), foe(26)], 2);
    expect(await m.bot(0, 'hard')).toEqual(['move', [0, 2, 0]]);
  });

  it('refuses bad moves', async () => {
    const m = await arranged([1], [1], 2);
    expect(await m.refused(['move', [3, 2, 0]])).toMatch(/can't move/);
    expect(await m.refused(['move', [1, 2, 0]])).toMatch(/can't move/);
  });

  it('ends when the last plane reaches the center', async () => {
    const m = await arranged([HOME, HOME, HOME - 1], [], 4);
    await m.move(['move', [2, 4, 0]]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0 }]);
    expect((await m.summary(summary))?.scores).toEqual([3, 0]);
  });

  it('gives four players two planes each', async () => {
    const m = await play(game, { seats: 4 });
    expect(m.state.at).toHaveLength(8);
    m.state.at = [2, 9, 4, 12, 6, 20, 1, 25];
    Object.assign(m.state, { turn: 0, dice: [3] });
    m.match.turn = [0];
    await m.move((await m.bot(0, 'hard'))!);
    expect(m.state.plies).toBe(1);
  });
});
