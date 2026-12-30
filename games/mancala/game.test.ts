import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { sow } from './pits';

/** A match arranged at a given position. */
async function at(ring: number[], turn = 0) {
  const m = await play(game);
  m.state.ring = ring;
  m.state.turn = turn;
  m.match.turn = [turn];
  return m;
}

const total = (ring: number[]) => ring.reduce((a, b) => a + b, 0);

describe('mancala', () => {
  it('sows counterclockwise and passes the turn', async () => {
    const m = await play(game);
    expect(total(m.state.ring)).toBe(48);
    await m.move(['sow', 0]);
    expect(m.state.ring.slice(0, 7)).toEqual([0, 5, 5, 5, 5, 4, 0]);
    expect(m.turn).toEqual([1]);
  });

  it('gives another turn for landing in the store', async () => {
    const m = await play(game);
    await m.move(['sow', 2]);
    expect(m.turn).toEqual([0]);
    await m.move(['sow', 0]);
    await m.move(['sow', 9]);
    expect(m.turn).toEqual([1]);
  });

  it('visits every pit and skips only the other store', () => {
    const a = [1, 0, 0, 0, 9, 0, 0, 1, 1, 1, 1, 1, 1, 0];
    expect(sow(a, 0, 4).end).toBe(0);
    expect(a).toEqual([2, 0, 0, 0, 0, 1, 1, 2, 2, 2, 2, 2, 2, 0]);
    const b = [1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 0, 9, 0, 0];
    expect(sow(b, 1, 11).end).toBe(7);
    expect(b).toEqual([2, 2, 2, 2, 2, 2, 0, 2, 0, 0, 0, 0, 1, 1]);
  });

  it('captures across from an empty pit of its own', async () => {
    const m = await at([1, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 5, 1, 0]);
    await m.move(['sow', 0]);
    expect(m.state.ring.slice(0, 7)).toEqual([0, 0, 2, 0, 0, 0, 6]);
    expect(m.state.ring[11]).toBe(0);
    expect(m.state.last).toMatchObject({ end: 1, captured: 6 });
    expect(m.turn).toEqual([1]);
  });

  it('does not capture when the far pit is empty or the pit is not its own', () => {
    const a = [1, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    expect(sow(a, 0, 0).captured).toBe(0);
    expect(a[1]).toBe(1);
    const b = [1, 0, 0, 0, 3, 2, 0, 0, 1, 0, 0, 0, 0, 0];
    expect(sow(b, 0, 5).captured).toBe(0);
    expect(b[7]).toBe(1);
  });

  it('captures after a full lap', () => {
    const a = [13, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0];
    expect(sow(a, 0, 0)).toMatchObject({ end: 0, captured: 4 });
  });

  it('sweeps the rest home when either row empties', async () => {
    const m = await at([0, 0, 0, 0, 0, 1, 20, 3, 0, 0, 0, 0, 0, 24]);
    await m.move(['sow', 5]);
    expect(m.result).toEqual({ winners: [1] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 1, value: 1 }]);
    expect(await m.refused(['sow', 7])).toMatch(/over/);

    // A capture that empties the other row.
    const c = await at([1, 0, 4, 0, 0, 0, 20, 0, 0, 0, 0, 3, 0, 20]);
    await c.move(['sow', 0]);
    expect(c.result).toEqual({ winners: [0] });

    const d = await at([0, 0, 0, 0, 0, 1, 23, 4, 0, 0, 0, 0, 0, 20]);
    await d.move(['sow', 5]);
    expect(d.result).toEqual({ winners: [] });
  });

  it('refuses bad sows', async () => {
    const m = await play(game);
    expect(await m.refused(['sow', 7])).toMatch(/other side/);
    expect(await m.refused(['sow', 6])).toMatch(/store/);
    expect(await m.refused(['sow', 14])).toMatch(/Pick/);
    expect(await m.refused(['sow', '1'])).toMatch(/Pick/);
    await m.move(['sow', 2]);
    expect(await m.refused(['sow', 2])).toMatch(/empty/);
  });

  it('finishes at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: [level, 'easy'] });
      await m.autoplay(level);
      expect(total(m.state.ring)).toBe(48);
    }
  });

  it('takes a big capture', async () => {
    const m = await at([1, 0, 0, 2, 0, 2, 5, 0, 0, 2, 0, 9, 0, 5]);
    expect(await m.bot(0, 'hard')).toEqual(['sow', 0]);
  });
});
