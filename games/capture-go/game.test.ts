import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { group, limit, type State, shape, start } from './board';
import { game } from './game';

const { g, near } = shape(7);
const at = (n: string) => g.parse(n);

/** A 7 × 7 position from lists of points. */
function pos(black: string, white: string, more: Partial<State> = {}): State {
  const s = start(7, 1, false);
  for (const n of black.split(' ').filter(Boolean)) s.board[at(n)] = 1;
  for (const n of white.split(' ').filter(Boolean)) s.board[at(n)] = 2;
  return { ...s, ...more };
}
const from = (state: State) => play<typeof game>({ ...game, setup: () => state });

describe('capture go', () => {
  it('starts on an empty board with black to move', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(true);
    expect(m.state.board).toHaveLength(49);
    expect(m.turn).toEqual([0]);
    await m.move(['place', at('d4')]);
    expect(m.state.board[at('d4')]).toBe(1);
    expect(await m.refused(['place', at('d4')])).toMatch(/taken/);
    expect(await m.refused(['place', 49])).toMatch(/Pick a point/);
    const big = await play(game, { settings: { board: 'large', goal: 'three', opening: 'cross' } });
    expect(big.state.board).toHaveLength(81);
    expect(big.state.board.filter(Boolean)).toHaveLength(4);
    expect(big.state.goal).toBe(3);
  });

  it('shares liberties along lines only', () => {
    const s = pos('d4 e4 f5', 'd5');
    const grp = group(near, s.board, at('d4'));
    expect(grp.stones).toHaveLength(2);
    expect(grp.libs).toHaveLength(5);
  });

  it('wins with the first capture', async () => {
    const m = await from(pos('b1', 'a1'));
    await m.move(['place', at('a2')]);
    expect(m.state.board[at('a1')]).toBe(0);
    expect(m.result?.winners).toEqual([0]);
    expect(await m.entries()).toMatchObject([{ seat: 0, value: 1 }]);
  });

  it('counts every stone of a captured group', async () => {
    const m = await from(pos('a2 b2 f7', 'a1 b1 g7', { goal: 3 }));
    await m.move(['place', at('c1')]);
    expect(m.state.taken).toEqual([2, 0]);
    expect(m.state.lost).toHaveLength(2);
    expect(m.result).toBeNull();
    await m.move(['place', at('d4')]);
    await m.move(['place', at('g6')]);
    expect(m.result?.winners).toEqual([0]);
  });

  it('refuses suicide but allows a move that captures', async () => {
    const m = await from(pos('', 'b1 a2', { goal: 3 }));
    expect(await m.refused(['place', at('a1')])).toMatch(/no liberties/);
    const n = await from(pos('c1 b2', 'b1 a2', { goal: 3 }));
    await n.move(['place', at('a1')]);
    expect(n.state.board[at('b1')]).toBe(0);
    expect(n.state.board[at('a1')]).toBe(1);
  });

  it('forbids taking a ko straight back', async () => {
    // White holds c4. Black takes it from d4.
    const m = await from(pos('c5 c3 b4', 'c4 d5 d3 e4', { goal: 3 }));
    await m.move(['place', at('d4')]);
    expect(m.state.ko).toBe(at('c4'));
    expect(await m.refused(['place', at('c4')])).toMatch(/elsewhere/);
    await m.move(['place', at('g7')]);
    await m.move(['place', at('a1')]);
    await m.move(['place', at('c4')]);
    expect(m.state.taken).toEqual([1, 1]);
  });

  it('ends after two passes or the move limit', async () => {
    const m = await play(game);
    await m.move(['pass']);
    await m.move(['pass']);
    expect(m.result?.winners).toEqual([]);
    const n = await from(pos('d4', 'e5', { goal: 3, taken: [0, 2], moves: limit(7) - 1 }));
    await n.move(['place', at('a1')]);
    expect(n.result?.winners).toEqual([1]);
  });

  it('takes a capture and saves a threatened stone', async () => {
    const m = await from(pos('c4 d5 e4', 'd4 g1'));
    expect(await m.bot(0, 'hard')).toEqual(['place', at('d3')]);
    const n = await from(pos('d4', 'c4 d5 e4', { turn: 0 }));
    expect(await n.bot(0, 'hard')).toEqual(['place', at('d3')]);
    expect(await n.bot(0, 'medium')).toEqual(['place', at('d3')]);
  });

  it('finishes games between bots', async () => {
    const m = await play(game, { settings: { opening: 'cross' } });
    await m.autoplay('easy');
    expect(m.result).not.toBeNull();
  });
});
