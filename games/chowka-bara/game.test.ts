import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { CENTER, courseOf, HOME, isInner, lastPath, ODDS, OUTER, routeFrom, stepsOf } from './race';
import summary from './summary';

const shells = (n: number) => [0, 1, 2, 3].map((i) => (n < 8 && i < n ? 1 : 0));

/** Two players with three pieces each. The second player's step `k` is the first's `k + 8`. */
async function arranged(at: number[], n: number, open = false) {
  const m = await play(game, { seats: 2 });
  Object.assign(m.state, { at, turn: 0, dice: shells(n), shut: [!open, true], passed: [] });
  m.match.turn = [0];
  return m;
}

describe('chowka bara', () => {
  it('counts shells, and eight for none', () => {
    expect([1, 2, 3, 4, 8].map((n) => stepsOf(shells(n)))).toEqual([1, 2, 3, 4, 8]);
    expect(ODDS.reduce((a, o) => a + o.p, 0)).toBeCloseTo(1);
  });

  it('lays out a route from every side', () => {
    const near = (a: number, b: number) =>
      Math.abs((a % 5) - (b % 5)) + Math.abs(Math.floor(a / 5) - Math.floor(b / 5));
    for (let side = 0; side < 4; side++) {
      const r = routeFrom(side);
      expect(new Set(r).size).toBe(HOME);
      for (let k = 1; k < HOME; k++) expect(near(r[k - 1], r[k])).toBe(1);
      expect(near(r[HOME - 1], CENTER)).toBe(1);
      expect(r.slice(OUTER).every(isInner)).toBe(true);
    }
    expect(routeFrom(0).slice(0, 2)).toEqual([22, 23]);
  });

  it('circles outside until a capture opens the inner ring', async () => {
    const m = await arranged([15, 1, 0, 11, 0, 0], 2);
    await m.move(['move', [0, 2, 0]]);
    expect(m.state.at[0]).toBe(1);
    expect(lastPath(m.state)).toEqual([21, 22, 23]);
    expect(m.state.turn).toBe(1);
    Object.assign(m.state, { turn: 0, dice: shells(2) });
    m.match.turn = [0];
    await m.move(['move', [0, 2, 0]]);
    expect(m.state.at[3]).toBe(0);
    expect(m.state.shut).toEqual([false, true]);
    expect(m.state.opened).toBe(true);
    expect(m.state.turn).toBe(0);
  });

  it('spares pieces on crossed squares', async () => {
    const m = await arranged([6, 0, 0, 0, 0, 0], 2);
    await m.move(['move', [0, 2, 0]]);
    expect(m.state.last?.hit).toEqual([]);
    expect(m.state.shut[0]).toBe(true);
  });

  it('throws again after four and eight', async () => {
    for (const n of [4, 8]) {
      const m = await arranged([0, 0, 0, 0, 0, 0], n);
      await m.move(['move', [0, n, 0]]);
      expect(m.state.turn).toBe(0);
    }
  });

  it('opens the ring when nobody is left outside', async () => {
    const m = await arranged([0, 0, 0, 17, 18, 19], 1);
    await m.move(['move', [0, 1, 0]]);
    expect(m.state.shut[0]).toBe(false);
  });

  it('refuses bad moves', async () => {
    const m = await arranged([0, 0, 0, 0, 0, 0], 2);
    expect(await m.refused(['move', [3, 2, 0]])).toMatch(/can't move/);
    expect(await m.refused(['move', [0, 3, 0]])).toMatch(/can't move/);
  });

  it('takes a capture', async () => {
    const m = await arranged([7, 1, 0, 1, 0, 0], 2);
    expect(await m.bot(0, 'hard')).toEqual(['move', [0, 2, 0]]);
  });

  it('ends when the last piece reaches the center', async () => {
    const m = await arranged([HOME, HOME, 22, 0, 0, 0], 2, true);
    await m.move(['move', [2, 2, 0]]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0 }]);
    expect((await m.summary(summary))?.scores).toEqual([3, 0]);
  });

  it('gives four players two pieces each', async () => {
    const m = await play(game, { seats: 4 });
    expect(m.state.at).toHaveLength(8);
    expect(courseOf(4, 2).owners).toBe(4);
    await m.move((await m.bot(0, 'hard'))!);
    expect(m.state.plies).toBe(1);
  });
});
