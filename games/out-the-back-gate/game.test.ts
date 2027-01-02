import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { g, pack, readBars, readWay, slide, writeBars, writeWay } from './yard';

// Crate b blocks the cart and crate c blocks b. Three moves out.
const SMALL = '...../bbbc./.A.c./.A.../...../.....';
const at = (name: string) => g.parse(name);
const C_DOWN = pack([2, at('d3')]);
const B_RIGHT = pack([1, at('c5')]);

describe('out the back gate', () => {
  it('reads and writes yards', () => {
    const bars = readBars(SMALL);
    expect(bars).toEqual([
      { at: at('b4'), len: 2, across: false },
      { at: at('a5'), len: 3, across: true },
      { at: at('d5'), len: 2, across: false },
    ]);
    expect(writeBars(bars)).toBe(SMALL);
    const way = [C_DOWN, B_RIGHT, 0];
    expect(readWay(writeWay(way))).toEqual(way);
  });

  it('refuses yards that make no sense', () => {
    expect(() => readBars('abc')).toThrow(/six rows/);
    expect(() => readBars('...../...../...../...../...../.....')).toThrow(/needs a cart/);
    expect(() => readBars('..A../..A../...../...../...../.....')).toThrow(/away from the gate/);
    expect(() => readBars('..b../..b../..A../..A../...../.....')).toThrow(/column of the cart/);
    expect(() => readBars('b..../...../..A../..A../...../.....')).toThrow(/straight bar/);
    expect(() => readBars('cc.../...../..A../..A../...../.....')).toThrow(/in order/);
  });

  it('solves an uploaded yard and checks a given answer', async () => {
    const t = await play(game, { content: SMALL });
    expect(t.state.par).toBe(3);
    await expect(play(game, { content: `${SMALL}=A!` })).rejects.toThrow(/solve/);
    const given = await play(game, { content: `${SMALL}=${writeWay([C_DOWN, B_RIGHT, 0])}` });
    expect(given.state.solution).toEqual([C_DOWN, B_RIGHT, 0]);
  });

  it('refuses moves through other blocks and sideways', async () => {
    const t = await play(game, { content: SMALL });
    for (const bad of [0, -1, pack([0, at('c4')]), pack([1, at('b5')]), pack([9, 3]), 31])
      await t.refused(['step', [[0, [bad]]]]);
    await t.refused(['finish']);
  });

  it('counts several slides of one block as one move', () => {
    const y = { board: SMALL, par: 3 };
    const once = slide(y, [], [2, at('d4')]);
    expect(slide(y, once, [2, at('d3')])).toEqual([C_DOWN]);
    expect(slide(y, once, [2, at('d5')])).toEqual([]);
    expect(slide(y, [C_DOWN, B_RIGHT, pack([0, at('b5')])], [0, -1])).toEqual([C_DOWN, B_RIGHT, 0]);
  });

  it('ends at once in the fewest moves', async () => {
    const t = await play(game, { daily: true, seed: 'a' });
    expect(await t.view(0)).not.toHaveProperty('solution');
    await t.move(['step', [[0, t.state.solution]]]);
    expect(t.result?.label).toBe(`Out in ${t.state.par} moves, the fewest possible`);
    expect(await t.entries()).toMatchObject([{ board: 'today', value: t.state.par }]);
  });

  it('waits after a longer way out', async () => {
    const t = await play(game, { content: SMALL });
    await t.move(['step', [[0, [pack([0, at('b3')]), C_DOWN, B_RIGHT, 0]]]]);
    expect(t.result).toBeNull();
    await t.move(['finish']);
    expect(t.result?.label).toBe('Out in 4 moves');
  });

  it('hints the way out', async () => {
    const t = await play(game, { content: SMALL });
    await t.move(['hint']);
    expect(t.state.steps).toEqual(t.state.solution.slice(0, 1));
    await t.move(['hint']);
    await t.move(['hint']);
    expect(t.result?.winners).toEqual([0]);
  });

  it('lets a bot out', async () => {
    const t = await play(game, { daily: false, settings: { level: 'hard' } });
    await t.autoplay();
    expect(t.result?.winners).toEqual([0]);
  });
});
