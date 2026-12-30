import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { choices, GOAL, g, HOMES, type State } from './rules';

/** A board of color 5 with seat 0 on color 0 to move and seat 1 on color 1. */
async function field(set: Record<number, number> = {}, owned: Record<number, number> = {}) {
  const tiles = g.fill(5);
  const owner = g.fill(-1);
  tiles[HOMES[0]] = 0;
  tiles[HOMES[1]] = 1;
  owner[HOMES[0]] = 0;
  owner[HOMES[1]] = 1;
  Object.assign(tiles, set);
  Object.assign(owner, owned);
  const counts = [0, 1].map((s) => owner.filter((o) => o === s).length);
  const state: State = { tiles, owner, held: [0, 1], counts, turn: 0, moves: 0, last: null };
  return play<typeof game>({ ...game, setup: () => state });
}

describe('color claim', () => {
  it('gives each player a corner in a different color', async () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const { state, manifest } = await play(game, { seed });
      expect(manifest.shared).toBe(true);
      expect(state.held[0]).not.toBe(state.held[1]);
      expect(HOMES.map((h) => state.owner[h])).toEqual([0, 1]);
      expect(choices(state).length).toBeGreaterThan(0);
    }
  });

  it('spreads through touching tiles of the chosen color', async () => {
    const m = await field({ 73: 2, 74: 2, 65: 2, 40: 2 });
    await m.move(['claim', 2]);
    expect(m.state.last?.took).toEqual([73, 74, 65]);
    expect(m.state.counts).toEqual([4, 1]);
    expect(m.state.tiles[HOMES[0]]).toBe(2);
    expect(m.state.owner[40]).toBe(-1);
    expect(m.turn).toEqual([1]);
  });

  it('refuses held colors and colors out of reach', async () => {
    const m = await field({ 73: 1 });
    expect(await m.refused(['claim', 0])).toMatch(/already hold/);
    expect(await m.refused(['claim', 1])).toMatch(/opponent holds/);
    expect(await m.refused(['claim', 3])).toMatch(/touches your patch/);
    expect(await m.refused(['claim', 9])).toMatch(/one of the colors/);
  });

  it('allows any free color when nothing can be taken', async () => {
    const m = await field({ 73: 1, 63: 1 });
    await m.move(['claim', 3]);
    expect(m.state.held).toEqual([3, 1]);
    expect(m.state.counts).toEqual([1, 1]);
  });

  it('awards tiles fenced off from the opponent', async () => {
    // Spreading around 73 walls it in.
    const m = await field({ 54: 2, 55: 2, 64: 2, 65: 2, 74: 2, 73: 3 }, { 63: 0 });
    await m.move(['claim', 2]);
    expect(m.state.last?.fenced).toEqual([73]);
    expect(m.state.counts[0]).toBe(8);
  });

  it('ends once a player holds more than half', async () => {
    const owned: Record<number, number> = {};
    for (let i = 81 - GOAL + 1; i < 81; i++) owned[i] = 0;
    const m = await field({}, owned);
    expect(m.state.counts[0]).toBe(GOAL - 1);
    await m.move(['claim', 5]);
    expect(m.result?.winners).toEqual([0]);
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('finishes at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: [level, 'easy'] });
      await m.autoplay(level);
      expect(m.result).not.toBeNull();
    }
  });

  it('takes the winning color', async () => {
    const owned: Record<number, number> = {};
    for (let i = 81 - GOAL + 2; i < 81; i++) owned[i] = 0;
    const m = await field({ 40: 2 }, owned);
    for (const level of ['medium', 'hard'] as const)
      expect(await m.bot(0, level)).toEqual(['claim', 5]);
  });
});
