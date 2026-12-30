import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import {
  advance,
  canMove,
  count,
  flips,
  G,
  moves,
  opening,
  place,
  type State,
  start,
} from './board';
import { game } from './game';

/** A board from rows, top first: `x` for seat 0 and `o` for seat 1. */
function board(...rows: string[]) {
  const b = G.fill(0);
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++)
      b[G.at(r, c)] = row[c] === 'x' ? 1 : row[c] === 'o' ? 2 : 0;
  });
  return b;
}
const from = (state: State) => play<typeof game>({ ...game, setup: () => state });

function perft(b: number[], seat: number, depth: number): number {
  if (depth === 0) return 1;
  const list = moves(b, seat);
  if (!list.length) return canMove(b, 1 - seat) ? perft(b, 1 - seat, depth - 1) : 1;
  let n = 0;
  for (const at of list) {
    const c = b.slice();
    place(c, at, seat);
    n += perft(c, 1 - seat, depth - 1);
  }
  return n;
}

describe('reversi', () => {
  it('starts with four discs and four moves', async () => {
    const m = await play(game);
    expect(count(m.state.board, 0)).toBe(2);
    expect(count(m.state.board, 1)).toBe(2);
    expect(moves(m.state.board, 0)).toHaveLength(4);
    expect(m.turn).toEqual([0]);
    expect(m.manifest.shared).toBe(true);
  });

  it('matches the known move counts from the opening', () => {
    expect([1, 2, 3, 4].map((d) => perft(opening(), 0, d))).toEqual([4, 12, 56, 244]);
  });

  it('flips trapped discs and refuses other moves', async () => {
    const m = await play(game);
    expect(await m.refused(['place', 64])).toMatch(/on the board/);
    expect(await m.refused(['place', 'd3'])).toMatch(/on the board/);
    expect(await m.refused(['place', G.parse('d5')])).toMatch(/taken/);
    expect(await m.refused(['place', G.parse('a1')])).toMatch(/flip/);
    expect(await m.refused(['place', G.parse('d6')], 1)).toMatch(/turn/);
    await m.move(['place', G.parse('d6')]);
    expect(count(m.state.board, 0)).toBe(4);
    expect(m.state.last).toEqual({ seat: 0, at: G.parse('d6'), flipped: [G.parse('d5')] });
    expect(m.turn).toEqual([1]);
  });

  it('flips every trapped line at once', () => {
    const b = board('x.x.x', '.ooo.', 'xo.ox', '.ooo.', 'x.x.x');
    expect(flips(b, G.at(2, 2), 0)).toHaveLength(8);
    // A line that ends in a gap or at the edge traps nothing.
    expect(flips(board('oo.o.x'), 2, 0)).toEqual([]);
    expect(flips(board('.ooox'), 0, 0)).toEqual([1, 2, 3]);
  });

  it('skips a player with no move', async () => {
    const m = await from(start(board('.ox', 'o', 'x', '', 'xo.')));
    await m.move(['place', 0]);
    expect(m.state.passed).toBe(1);
    expect(m.turn).toEqual([0]);
    await m.move(['place', G.at(4, 2)]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ seat: 0, value: 1 }]);
  });

  it('ends early when neither side can move', () => {
    const s = start(board('xo.', '', '', '', '', '', '', '.......o'));
    advance(s, 2);
    expect(s.over).toBe(true);
    expect(game.end!(s)).toEqual({ winners: [0] });
  });

  it('draws on equal counts', () => {
    const b = G.fill((_, r) => (r < 4 ? 1 : 2));
    expect(game.end!({ ...start(b), over: true })).toEqual({ winners: [], label: 'Tied 32 to 32' });
  });

  it('takes a corner', async () => {
    const m = await from(start(board('.ox', '', '..ooo', '..oxxo', '..oxxo', '..oxoo', '...oo')));
    for (const level of ['medium', 'hard'] as const)
      expect(await m.bot(0, level)).toEqual(['place', 0]);
  });

  it('finds the winning move at the end', async () => {
    // Play on until a few squares are left, then compare with the best outcome.
    const s = start();
    let k = 7;
    while (count(s.board, 0) + count(s.board, 1) < 59) {
      const list = moves(s.board, s.turn);
      k = (k * 31 + 11) % 997;
      advance(s, list[k % list.length]);
    }
    const solve = (b: number[], seat: number): number => {
      const list = moves(b, seat);
      if (!list.length)
        return canMove(b, 1 - seat) ? -solve(b, 1 - seat) : count(b, seat) - count(b, 1 - seat);
      return Math.max(...list.map((at) => value(b, at, seat)));
    };
    const value = (b: number[], at: number, seat: number) => {
      const c = b.slice();
      place(c, at, seat);
      return -solve(c, 1 - seat);
    };
    const m = await from(s);
    const [, at] = (await m.bot(s.turn, 'hard'))!;
    expect(Math.sign(value(s.board, at, s.turn)) + 0).toBe(Math.sign(solve(s.board, s.turn)) + 0);
  });

  it('plays legal moves at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seed: level });
      await m.move((await m.bot(0, level))!);
      expect(m.turn).toEqual([1]);
    }
  });
});
