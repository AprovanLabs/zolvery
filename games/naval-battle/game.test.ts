import { describe, expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { aim } from './bot';
import {
  chart,
  checkFleet,
  FLEET,
  type Fleet,
  hull,
  nearest,
  randomFleet,
  sea,
  waters,
} from './fleet';
import { game } from './game';

// One ship per even row, along the left edge.
const ROWS: Fleet = FLEET.map((_, i) => ({ at: i * 20, down: false }));
const HULL = ROWS.flatMap((b, i) => hull(b, FLEET[i].length));
const WATER = sea.cells.filter((c) => !HULL.includes(c));

async function sailed() {
  const m = await play(game);
  await m.move(['deploy', ROWS], 0);
  await m.move(['deploy', ROWS], 1);
  return m;
}

describe('naval battle', () => {
  it('lets both seats place a fleet in either order', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(false);
    expect(m.turn).toEqual([0, 1]);
    expect(await m.refused(['fire', 0], 0)).toMatch(/placed/);
    await m.move(['deploy', ROWS], 1);
    expect(m.turn).toEqual([0]);
    expect(await m.refused(['deploy', ROWS], 1)).toMatch(/turn/);
    await m.move(['deploy', ROWS], 0);
    expect(m.turn).toEqual([0]);
    expect(await m.refused(['deploy', ROWS], 0)).toMatch(/sailed/);
  });

  it('refuses fleets that do not fit', async () => {
    const m = await play(game);
    const swap = (i: number, b: unknown) => ROWS.map((o, j) => (j === i ? b : o));
    expect(await m.refused(['deploy', ROWS.slice(1)])).toMatch(/five/);
    expect(await m.refused(['deploy', swap(0, null)])).toMatch(/Carrier/);
    expect(await m.refused(['deploy', swap(0, { at: 7, down: false })])).toMatch(/off the grid/);
    expect(await m.refused(['deploy', swap(4, { at: 95, down: true })])).toMatch(/off the grid/);
    expect(await m.refused(['deploy', swap(1, { at: 2, down: true })])).toMatch(/overlap/);
    // Ships may touch.
    await m.move(['deploy', FLEET.map((_, i) => ({ at: i * 10, down: false }))]);
  });

  it('alternates single shots and refuses repeats', async () => {
    const m = await sailed();
    expect(await m.refused(['fire', 100])).toMatch(/grid/);
    expect(await m.refused(['fire', '4'])).toMatch(/grid/);
    await m.move(['fire', 0]);
    expect(m.state.last).toEqual({ by: 0, at: 0, hit: true, sank: null });
    expect(m.turn).toEqual([1]);
    await m.move(['fire', 99]);
    expect(m.state.last).toEqual({ by: 1, at: 99, hit: false, sank: null });
    expect(await m.refused(['fire', 0])).toMatch(/a10/);
  });

  it('hides ships until they sink', async () => {
    const m = await sailed();
    expect((await m.view(0)).waters[0].ships).toEqual(ROWS);
    expect((await m.view(0)).waters[1].ships).toEqual([null, null, null, null, null]);
    expect((await m.view(null)).waters[0].ships).toEqual([null, null, null, null, null]);
    await m.move(['fire', 80]);
    expect((await m.view(0)).waters[1]).toMatchObject({
      hits: [80],
      ships: [null, null, null, null, null],
    });
    await m.move(['fire', 99]);
    await m.move(['fire', 81]);
    expect(m.state.last?.sank).toBe(4);
    expect((await m.view(0)).waters[1].ships).toEqual([null, null, null, null, ROWS[4]]);
  });

  it('gives the bot the same shot wherever hidden ships lie', async () => {
    const other = await play(game);
    await other.move(['deploy', ROWS], 0);
    await other.move(['deploy', FLEET.map((_, i) => ({ at: 9 - i, down: true }))], 1);
    const m = await sailed();
    for (const level of ['easy', 'medium', 'hard'] as const)
      expect(await other.bot(0, level)).toEqual(await m.bot(0, level));
  });

  it('ends when a fleet is sunk and reveals both', async () => {
    const m = await sailed();
    for (const [i, c] of HULL.entries()) {
      await m.move(['fire', c]);
      if (i < HULL.length - 1) await m.move(['fire', WATER[i]]);
    }
    expect(m.result).toEqual({ winners: [0] });
    expect((await m.view(1)).waters[0].ships).toEqual(ROWS);
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('deals legal fleets and finds room to turn a ship', () => {
    const random = chance('cd'.repeat(32));
    for (let i = 0; i < 20; i++) {
      const f = randomFleet(random);
      expect(checkFleet(f)).toEqual(f);
    }
    const tight = FLEET.map((_, i) => ({ at: i * 10, down: false }));
    const turned = nearest(tight, 0, { at: 0, down: true })!;
    expect(turned.down).toBe(true);
    expect(chart(tight.map((b, i) => (i ? b : turned))).filter((s) => s >= 0)).toHaveLength(17);
  });

  it('follows up hits', () => {
    const random = chance('ab'.repeat(32));
    for (const level of ['medium', 'hard'] as const) {
      expect([3]).toContain(aim(waters(ROWS, [0, 1, 2], true, false), level, random));
    }
    // A sunk ship draws no more fire.
    const done = waters(ROWS, [80, 81], true, false);
    expect(aim(done, 'hard', random)).toBeLessThan(70);
  });

  it('finishes a match at each strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: [level, level] });
      await m.autoplay(level);
      expect(m.result?.winners).toHaveLength(1);
    }
  });
});
