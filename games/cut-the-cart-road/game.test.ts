import { describe, expect, it } from 'vitest';
import { territoryGraph } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { builds, cuts, groundOf, left, rides, TURNS } from './rules';
import summary from './summary';

/**
 * Two rows of five, 0–4 over 5–9. Homes are 0 and 9, villages 2 and 7.
 * 3 is mountains and a river runs between 1 and 6.
 */
async function field(more: object = {}) {
  const m = await play(game, { seed: 'field' });
  const cells = Array.from({ length: 10 }, (_, i) => i);
  const borders = cells.flatMap((i) => [
    ...(i % 5 < 4 ? [{ a: i, b: i + 1, kind: 'open' }] : []),
    ...(i < 5 ? [{ a: i, b: i + 5, kind: i === 1 ? 'river' : 'open' }] : []),
  ]);
  const road = cells.map((i) => (i === 0 ? 0 : i === 9 ? 1 : -1));
  Object.assign(m.state, {
    map: {
      shape: 'mainland',
      width: 500,
      height: 200,
      corners: [],
      territories: cells.map((i) => ({
        name: `T${i}`,
        at: [(i % 5) * 100 + 50, i < 5 ? 50 : 150],
        region: 0,
        terrain: i === 3 ? 'mountain' : 'plain',
        coast: true,
        pass: false,
        harbor: false,
        outline: [],
      })),
      borders,
      regions: [{ name: 'Field', territories: cells }],
    },
    homes: [0, 9],
    villages: [2, 7],
    road,
    riders: [0, 9],
    ...more,
  });
  return m;
}

const owned = (a: number[], b: number[]) =>
  Array.from({ length: 10 }, (_, i) => (a.includes(i) ? 0 : b.includes(i) ? 1 : -1));

describe('cut the cart road', () => {
  it('pairs homes and villages', async () => {
    const { map, homes, villages, scores } = (await play(game)).state;
    const sym = territoryGraph(map).symmetry!;
    expect(sym.twin(homes[0])).toBe(homes[1]);
    expect(villages).toHaveLength(6);
    for (const v of villages) expect(villages).toContain(sym.twin(v));
    expect(scores).toEqual([0, 1]);
  });

  it('builds beside its road and pays for villages', async () => {
    const m = await field({ road: owned([0, 1], [9]) });
    expect(await m.refused(['build', 7])).toMatch(/beside/);
    expect(await m.refused(['build', 1])).toMatch(/already/);
    expect(await m.refused(['build', 12])).toMatch(/Pick/);
    expect(await m.refused(['ride', 'x'])).toMatch(/Pick/);
    await m.move(['build', 2]);
    expect(m.state.scores).toEqual([1, 1]);
    expect(m.state.last?.earned).toBe(1);
    await m.move(['build', 8]);
    await m.move(['ride', 5]);
    expect(m.state.scores).toEqual([2, 1]);
    expect(left(m.state, 0)).toBe(12);
    expect(await m.summary(summary)).toMatchObject({ scores: [2, 1], note: 'Round 2 of 14' });
  });

  it('stops riders on mountains and charges for rivers', async () => {
    const m = await field({ riders: [1, 9] });
    const way = rides(groundOf(m.state), m.state, 0);
    expect(way.steps[6]).toBe(2);
    expect(way.steps[3]).toBe(2);
    expect(way.steps[4]).toBe(-1);
    expect(way.steps[9]).toBe(-1);
    expect(await m.refused(['ride', 4])).toMatch(/reach/);
    await m.move(['ride', 7]);
    expect(m.state.last?.path).toHaveLength(3);
  });

  it('cuts off road no longer joined to home', async () => {
    const m = await field({ road: owned([0], [9, 8, 7, 6, 5]), riders: [2, 9] });
    const g = groundOf(m.state);
    expect(rides(g, m.state, 0).steps[8]).toBe(-1);
    expect(cuts(g, m.state.road, 1, 7)).toEqual([7, 5, 6]);
    await m.move(['ride', 7]);
    expect(m.state.road).toEqual(owned([0], [9, 8]));
    expect(m.state.last?.cut).toEqual([7, 5, 6]);
  });

  it('keeps road that loops back home', async () => {
    const m = await field({ road: owned([0], [9, 8, 7, 4, 3, 2]) });
    expect(cuts(groundOf(m.state), m.state.road, 1, 8)).toEqual([8]);
  });

  it("won't build under the other rider", async () => {
    const m = await field({ riders: [0, 1] });
    expect(builds(groundOf(m.state), m.state, 0)).toEqual([5]);
    expect(await m.refused(['build', 1])).toMatch(/in the way/);
  });

  it('ends after 14 turns each and gives ties to the second player', async () => {
    const m = await field({ road: owned([0, 1, 2], [9]), made: TURNS - 2 });
    await m.move(['build', 5]);
    expect(m.result).toBeNull();
    await m.move(['build', 8]);
    expect(m.state.scores).toEqual([1, 1]);
    expect(m.result?.winners).toEqual([1]);
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 1, value: 1 }]);
  });

  it('takes the winning village at the end', async () => {
    const m = await field({ road: owned([0, 1], [9]), made: TURNS - 2, scores: [1, 1] });
    for (const level of ['medium', 'hard'] as const)
      expect(await m.bot(0, level)).toEqual(['build', 2]);
  });

  it('finishes a match', async () => {
    const m = await play(game, { seats: ['easy', 'easy'] });
    await m.autoplay('easy');
    expect(m.result).not.toBeNull();
    expect(m.state.made).toBe(TURNS);
  });
});
