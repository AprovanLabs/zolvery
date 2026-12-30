import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { grow, plan, targets, walk } from './field';
import { game } from './game';

/** A field with only the given crops. */
async function at(start: number, crops: Record<number, number>) {
  const m = await play(game);
  m.state.at = start;
  m.state.crops = Array.from({ length: 25 }, (_, i) => crops[i] ?? 0);
  return m;
}

describe('slow harvest', () => {
  it('plants the same mix in every field', async () => {
    const m = await play(game);
    const { crops, at: start, par } = m.state;
    expect(crops).toHaveLength(25);
    expect(crops[start]).toBe(0);
    expect([0, 1, 2, 3].map((v) => crops.filter((c) => c === v).length)).toEqual([4, 7, 7, 7]);
    expect(par).toBeGreaterThan(25);
    expect((await play(game)).state.crops).toEqual(crops);
    expect((await play(game, { seed: 'other' })).state.crops).not.toEqual(crops);
  });

  it('picks the crop it lands on and doubles those it passes', async () => {
    const m = await at(0, { 1: 2, 3: 3, 4: 1, 5: 2 });
    await m.move(['go', 4]);
    const w = walk(m.state, m.state.path);
    expect(w.score).toBe(1);
    expect(w.at).toBe(4);
    expect(w.crops.slice(0, 6)).toEqual([0, 4, 0, 6, 0, 2]);
  });

  it('stops growing at 16', () => {
    expect([1, 3, 6, 8, 12, 16].map(grow)).toEqual([2, 6, 12, 16, 16, 16]);
  });

  it('refuses bad moves', async () => {
    const m = await at(0, { 1: 2, 6: 3, 10: 1 });
    expect(await m.refused(['go', 6])).toMatch(/straight/);
    expect(await m.refused(['go', 2])).toMatch(/Nothing grows/);
    expect(await m.refused(['go', 0])).toMatch(/Nothing grows/);
    expect(await m.refused(['go', 25])).toMatch(/Pick/);
    expect(await m.refused(['go', '1'])).toMatch(/Pick/);
    expect(await m.refused(['undo'])).toMatch(/undo/);
    expect(await m.refused(['clear'])).toMatch(/undo/);
    expect(await m.refused(['bank'])).toMatch(/all your moves/);
  });

  it('undoes and clears moves', async () => {
    const m = await at(0, { 1: 2, 6: 3 });
    await m.move(['go', 1]);
    await m.move(['go', 6]);
    await m.move(['undo']);
    expect(m.state.path).toEqual([1]);
    await m.move(['clear']);
    expect(m.state.path).toEqual([]);
  });

  it('banks when no crop is in reach', async () => {
    const m = await at(0, { 1: 2, 2: 3, 24: 1 });
    await m.move(['go', 2]);
    await m.move(['go', 1]);
    await m.move(['bank']);
    expect(m.result).toEqual({ winners: [0], label: 'Harvested 7 points' });
  });

  it('allows eight moves', async () => {
    const m = await play(game);
    for (let i = 0; i < 8; i++) await m.move((await m.bot())!);
    const rest = targets(walk(m.state, m.state.path));
    expect(await m.refused(['go', rest[0] ?? 0])).toMatch(/No moves/);
    await m.move(['bank']);
    expect(m.result).not.toBeNull();
  });

  it('ranks only the daily field', async () => {
    const m = await play(game, { daily: true });
    await m.autoplay('hard');
    const score = walk(m.state, m.state.path).score;
    expect(score).toBeGreaterThan(25);
    expect(await m.entries()).toMatchObject([{ board: 'today', value: score }]);
    const p = await play(game, { daily: false });
    await p.autoplay('easy');
    expect(await p.entries()).toEqual([]);
  });

  it('grows a crop before picking it', () => {
    const crops = Array(25).fill(0);
    crops[1] = 3;
    crops[2] = 1;
    expect(plan({ crops, at: 0 }, 2, 4)).toEqual({ score: 7, first: 2 });
  });
});
