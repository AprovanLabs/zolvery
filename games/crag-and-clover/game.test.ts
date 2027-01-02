import { describe, expect, it } from 'vitest';
import { territoryGraph } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { CRAG, HILL, MEADOW } from './land';
import { left, scores, TURNS } from './rules';
import summary from './summary';

/** Six territories in a row. */
async function line(height: number[], owner: number[], made = 0) {
  const m = await play(game, { seed: 'line' });
  const cells = height.map((_, i) => i);
  Object.assign(m.state, {
    map: {
      shape: 'mainland',
      width: 600,
      height: 100,
      corners: [],
      territories: cells.map((i) => ({
        name: `T${i}`,
        at: [i * 100 + 50, 50],
        region: 0,
        terrain: 'plain',
        coast: true,
        pass: false,
        harbor: false,
        outline: [],
      })),
      borders: cells.slice(1).map((i) => ({ a: i - 1, b: i, kind: 'open' })),
      regions: [{ name: 'Row', territories: cells }],
    },
    height,
    owner,
    made,
    turn: made & 1,
  });
  return m;
}

const FLAT = [MEADOW, MEADOW, MEADOW, MEADOW, MEADOW, MEADOW];

describe('crag and clover', () => {
  it('gives both players matching land', async () => {
    const { map, height, owner } = (await play(game)).state;
    const sym = territoryGraph(map).symmetry!;
    expect(height).toHaveLength(28);
    expect([MEADOW, HILL, CRAG].map((h) => height.filter((v) => v === h).length)).toEqual([
      10, 10, 8,
    ]);
    expect(height).toEqual(height.map((_, i) => height[sym.twin(i)]));
    const a = owner.indexOf(0);
    expect(sym.twin(a)).toBe(owner.indexOf(1));
    expect(height[a]).toBe(HILL);
  });

  it('claims within two steps and refuses the rest', async () => {
    const m = await line(FLAT, [0, -1, -1, -1, -1, 1]);
    expect(await m.refused(['claim', 3])).toMatch(/two steps/);
    expect(await m.refused(['claim', 5])).toMatch(/taken/);
    expect(await m.refused(['claim', 9])).toMatch(/Pick/);
    expect(await m.refused(['claim', '1'])).toMatch(/Pick/);
    expect(await m.refused(['claim', 4], 1)).toMatch(/turn/);
    await m.move(['claim', 2]);
    expect(m.turn).toEqual([1]);
    expect([left(m.state, 0), left(m.state, 1)]).toEqual([10, 11]);
    expect(await m.summary(summary)).toMatchObject({ scores: [6, 3], note: 'Round 1 of 11' });
  });

  it('takes lower land from above', async () => {
    const m = await line([HILL, CRAG, MEADOW, HILL, MEADOW, MEADOW], [0, -1, 1, -1, -1, 1]);
    await m.move(['claim', 1]);
    expect(m.state.owner).toEqual([0, 0, 0, -1, -1, 1]);
    expect(m.state.last?.took).toEqual([2]);
    expect(scores(m.state)).toEqual([6, 3]);
  });

  it('leaves higher land alone and takes level land touched twice', async () => {
    const m = await line([MEADOW, MEADOW, MEADOW, CRAG, MEADOW, MEADOW], [0, 1, -1, 1, -1, 1]);
    await m.move(['claim', 2]);
    expect(m.state.owner).toEqual([0, 0, 0, 1, -1, 1]);
  });

  it('passes for a player with no move', async () => {
    const m = await line([MEADOW, MEADOW, MEADOW, CRAG, MEADOW, MEADOW], [-1, -1, 0, -1, 1, 0]);
    await m.move(['claim', 3]);
    expect(m.state.owner).toEqual([-1, -1, 0, 0, 0, 0]);
    expect(m.state.last?.passed).toBe(1);
    expect(m.turn).toEqual([0]);
    expect(m.state.made).toBe(2);
  });

  it('ends after 11 turns each and gives ties to the first player', async () => {
    const m = await line(
      [CRAG, CRAG, CRAG, HILL, MEADOW, MEADOW],
      [0, -1, -1, -1, -1, 1],
      TURNS - 2,
    );
    await m.move(['claim', 1]);
    expect(m.result).toBeNull();
    expect(m.state.made).toBe(TURNS - 1);
    await m.move(['claim', 4]);
    expect(m.result?.winners).toEqual([1]);
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 1, value: 1 }]);

    const t = await line(
      [MEADOW, HILL, MEADOW, MEADOW, HILL, MEADOW],
      [0, -1, -1, -1, -1, 1],
      TURNS - 2,
    );
    await t.move(['claim', 1]);
    await t.move(['claim', 4]);
    expect(t.result?.winners).toEqual([0]);
  });

  it('finds the winning claim at the end', async () => {
    // Claiming the crag takes the meadow and wins. Anything else loses.
    const m = await line(
      [MEADOW, MEADOW, MEADOW, CRAG, MEADOW, MEADOW],
      [-1, -1, 1, -1, 0, -1],
      TURNS - 2,
    );
    await m.move(['claim', 5]);
    for (const level of ['medium', 'hard'] as const)
      expect(await m.bot(1, level)).toEqual(['claim', 3]);
  });

  it('finishes a match', async () => {
    const m = await play(game, { seats: ['easy', 'easy'] });
    await m.autoplay('easy');
    expect(m.result).not.toBeNull();
    expect(m.state.made).toBe(TURNS);
  });
});
