import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { count, G, jumps, liftable, route, type State, start } from './board';
import { game } from './game';

/** A position after the opening, from rows: `x` for seat 0 and `o` for seat 1. */
function after(...rows: string[]) {
  const b = G.fill(0);
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++)
      b[G.at(r, c)] = row[c] === 'x' ? 1 : row[c] === 'o' ? 2 : 0;
  });
  return start(b, 0, [62, 63]);
}
const from = (state: State) => play<typeof game>({ ...game, setup: () => state });
const j = (a: string, b: string) => ({ from: G.parse(a), to: G.parse(b) });

describe('konane', () => {
  it('fills the board with alternating stones', async () => {
    const m = await play(game);
    expect(count(m.state.board, 0)).toBe(32);
    expect(count(m.state.board, 1)).toBe(32);
    for (const i of G.cells)
      for (const k of G.neighbors(i)) expect(m.state.board[k]).not.toBe(m.state.board[i]);
    expect(m.manifest.shared).toBe(true);
  });

  it('opens by lifting one stone each', async () => {
    const m = await play(game);
    expect(liftable(m.state).map(G.name).sort()).toEqual(['a8', 'd5', 'e4', 'h1']);
    expect(await m.refused(['lift', G.parse('b7')])).toMatch(/center or a corner/);
    expect(await m.refused(['lift', 'a8'])).toMatch(/center or a corner/);
    expect(await m.refused(['jump', j('a8', 'c8')])).toMatch(/Lift/);
    await m.move(['lift', G.parse('d5')]);
    expect(liftable(m.state).map(G.name).sort()).toEqual(['c5', 'd4', 'd6', 'e5']);
    expect(await m.refused(['lift', G.parse('c6')])).toMatch(/next to the gap/);
    await m.move(['lift', G.parse('e5')]);
    expect(await m.refused(['lift', G.parse('c5')])).toMatch(/already open/);
    expect(m.turn).toEqual([0]);
    expect(jumps(m.state.board, 0)).toHaveLength(3);
  });

  it('jumps straight over stones and may stop early', async () => {
    const s = after('xo.o.o.', '', '', 'xo.', '', '', 'ox.');
    expect(jumps(s.board, 0)).toEqual([j('a8', 'c8'), j('a8', 'e8'), j('a8', 'g8'), j('a5', 'c5')]);
    const m = await from(s);
    await m.move(['jump', j('a8', 'e8')]);
    expect(m.state.last).toEqual({ ...j('a8', 'e8'), taken: [1, 3] });
    expect(count(m.state.board, 1)).toBe(3);
    expect(m.turn).toEqual([1]);
  });

  it('refuses diagonal, turning, and empty moves', async () => {
    const m = await from(after('xo.', '.o.', '..', '', '', '', 'ox.'));
    expect(await m.refused(['jump', j('a8', 'c6')])).toMatch(/straight line/);
    expect(await m.refused(['jump', j('a8', 'a7')])).toMatch(/straight line/);
    expect(await m.refused(['jump', j('a8', 'e8')])).toMatch(/straight line/);
    expect(await m.refused(['jump', null])).toMatch(/Pick/);
    expect(await m.refused(['jump', { from: 0, to: 99 }])).toMatch(/Pick/);
  });

  it('follows jumps in every direction', () => {
    expect(route(j('a1', 'a5'))).toEqual(['a2', 'a3', 'a4', 'a5'].map(G.parse));
    expect(route(j('h8', 'f8'))).toEqual(['g8', 'f8'].map(G.parse));
    const s = after('..x', '..o', 'xo.ox', '..o', '..x');
    expect(jumps(s.board, 0)).toHaveLength(4);
  });

  it('wins by making the last jump', async () => {
    const m = await from(after('xo.', '', '', '......o'));
    await m.move(['jump', j('a8', 'c8')]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ seat: 0, value: 1 }]);
  });

  it('saves jumps when one is enough', async () => {
    // One long jump runs out of moves. Single jumps outlast the opponent.
    const m = await from(after('xo.o.', '', 'xo.', '', 'ox.', '', 'ox.'));
    for (const level of ['medium', 'hard'] as const)
      expect(await m.bot(0, level)).not.toEqual(['jump', j('a8', 'e8')]);
  });

  it('plays legal moves at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seed: level });
      for (let i = 0; i < 4; i++) await m.move((await m.bot(m.turn[0], level))!);
      expect(m.state.last).not.toBeNull();
    }
  });
});
