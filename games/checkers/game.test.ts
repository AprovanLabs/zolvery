import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import {
  advance,
  apply,
  count,
  G,
  king,
  legalMoves,
  man,
  opening,
  type Play,
  positionKey,
  QUIET_LIMIT,
  type State,
  start,
} from './board';
import { game } from './game';

const sq = G.at;
const PIECES: Record<string, number> = { x: man(0), X: king(0), o: man(1), O: king(1) };

/** Places pieces by row and column: `x` and `X` for seat 0, `o` and `O` for seat 1. */
function board(pieces: [string, number, number][]) {
  const b = G.fill(0);
  for (const [p, r, c] of pieces) {
    expect(sq(r, c)).toBeGreaterThanOrEqual(0);
    b[sq(r, c)] = PIECES[p];
  }
  return b;
}
const path = (...rc: [number, number][]) => rc.map(([r, c]) => sq(r, c));
const from = (state: State) => play<typeof game>({ ...game, setup: () => state });

function perft(b: number[], seat: number, depth: number): number {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of legalMoves(b, seat)) {
    const next = b.slice();
    apply(next, m);
    n += perft(next, 1 - seat, depth - 1);
  }
  return n;
}

describe('checkers', () => {
  it('sets up twelve pieces a side with a dark square on the left', async () => {
    const m = await play(game);
    expect(count(m.state.board, 0)).toBe(12);
    expect(count(m.state.board, 1)).toBe(12);
    expect(sq(7, 0)).toBeGreaterThanOrEqual(0);
    expect(sq(0, 7)).toBeGreaterThanOrEqual(0);
    expect(m.turn).toEqual([0]);
    expect(m.manifest.shared).toBe(true);
  });

  it('matches the known move counts from the opening', () => {
    expect([1, 2, 3, 4].map((d) => perft(opening(), 0, d))).toEqual([7, 49, 302, 1469]);
  });

  it('moves forward and refuses illegal moves', async () => {
    const m = await play(game);
    expect(await m.refused(['move', path([5, 0], [3, 2])])).toMatch(/allowed/);
    expect(await m.refused(['move', path([2, 1], [3, 2])])).toMatch(/allowed/);
    expect(await m.refused(['move', 'nope'])).toMatch(/Pick/);
    expect(await m.refused(['move', [20]])).toMatch(/Pick/);
    expect(await m.refused(['move', path([5, 0], [4, 1])], 1)).toMatch(/turn/);
    await m.move(['move', path([5, 0], [4, 1])]);
    expect(m.turn).toEqual([1]);
    expect(m.state.last).toEqual(path([5, 0], [4, 1]));

    const back = await from(
      start(
        board([
          ['x', 4, 3],
          ['o', 0, 7],
        ]),
      ),
    );
    expect(await back.refused(['move', path([4, 3], [5, 2])])).toMatch(/allowed/);
  });

  it('makes jumps compulsory and lets you choose a shorter one', async () => {
    const m = await from(
      start(
        board([
          ['x', 5, 2],
          ['x', 7, 6],
          ['o', 4, 1],
          ['o', 4, 3],
          ['o', 2, 5],
        ]),
      ),
    );
    expect(await m.refused(['move', path([7, 6], [6, 5])])).toMatch(/must jump/);
    expect(await m.refused(['move', path([5, 2], [3, 4])])).toMatch(/keep jumping/);
    expect(legalMoves(m.state.board, 0)).toHaveLength(2);
    await m.move(['move', path([5, 2], [3, 0])]);
    expect(count(m.state.board, 1)).toBe(2);
  });

  it('takes every piece in a chain of jumps', async () => {
    const m = await from(
      start(
        board([
          ['x', 6, 1],
          ['o', 5, 2],
          ['o', 3, 4],
          ['o', 0, 1],
        ]),
      ),
    );
    await m.move(['move', path([6, 1], [4, 3], [2, 5])]);
    expect(count(m.state.board, 1)).toBe(1);
    expect(m.state.board[sq(2, 5)]).toBe(man(0));
  });

  it('lets only kings jump backward', () => {
    const pieces: [string, number, number][] = [['o', 5, 4]];
    const plain = legalMoves(board([['x', 4, 3], ...pieces]), 0);
    expect(plain.every((p) => !p.taken.length)).toBe(true);
    expect(legalMoves(board([['X', 4, 3], ...pieces]), 0)).toEqual([
      { path: path([4, 3], [6, 5]), taken: path([5, 4]) },
    ]);
  });

  it('crowns a piece and ends its move on the far row', async () => {
    const m = await from(
      start(
        board([
          ['x', 2, 1],
          ['o', 1, 2],
          ['o', 1, 4],
        ]),
      ),
    );
    await m.move(['move', path([2, 1], [0, 3])]);
    expect(m.state.board[sq(0, 3)]).toBe(king(0));
    expect(m.turn).toEqual([1]);

    const other = await from(
      start(
        board([
          ['o', 6, 3],
          ['x', 3, 6],
        ]),
        1,
      ),
    );
    await other.move(['move', path([6, 3], [7, 2])]);
    expect(other.state.board[sq(7, 2)]).toBe(king(1));
  });

  it('lets a king jump in a circle without taking a piece twice', () => {
    const b = board([
      ['X', 5, 2],
      ['o', 4, 3],
      ['o', 2, 3],
      ['o', 2, 1],
      ['o', 4, 1],
    ]);
    const moves = legalMoves(b, 0);
    expect(moves).toHaveLength(2);
    for (const m of moves) {
      expect(m.taken).toHaveLength(4);
      expect(m.path[4]).toBe(sq(5, 2));
    }
    apply(b, moves[0]);
    expect(b[sq(5, 2)]).toBe(king(0));
    expect(count(b, 1)).toBe(0);
  });

  it('wins by taking the last piece or blocking every move', async () => {
    const m = await from(
      start(
        board([
          ['x', 5, 2],
          ['o', 4, 3],
        ]),
      ),
    );
    await m.move(['move', path([5, 2], [3, 4])]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ seat: 0, value: 1 }]);

    const blocked = await from(
      start(
        board([
          ['o', 4, 7],
          ['x', 5, 6],
          ['x', 7, 6],
        ]),
      ),
    );
    await blocked.move(['move', path([7, 6], [6, 5])]);
    expect(blocked.result).toEqual({ winners: [0] });
  });

  it('draws on the third repetition', async () => {
    const m = await from(
      start(
        board([
          ['X', 7, 0],
          ['O', 0, 7],
        ]),
      ),
    );
    const cycle = [
      path([7, 0], [6, 1]),
      path([0, 7], [1, 6]),
      path([6, 1], [7, 0]),
      path([1, 6], [0, 7]),
    ];
    for (let i = 0; i < 8; i++) {
      expect(m.result).toBeNull();
      await m.move(['move', cycle[i % 4]]);
    }
    expect(m.result).toEqual({ winners: [], label: 'Draw by repetition' });
  });

  it('draws after 40 moves each without progress', async () => {
    const b = board([
      ['X', 7, 0],
      ['x', 6, 5],
      ['O', 0, 7],
    ]);
    const step: Play = { path: path([7, 0], [6, 1]), taken: [] };

    const reset = { ...start(b), quiet: QUIET_LIMIT - 1 };
    advance(reset, { path: path([6, 5], [5, 4]), taken: [] });
    expect(reset.quiet).toBe(0);
    expect(reset.seen).toEqual([positionKey(reset.board, 1)]);

    const m = await from({ ...start(b), quiet: QUIET_LIMIT - 1 });
    await m.move(['move', step.path]);
    expect(m.result).toEqual({ winners: [], label: 'Draw after 40 moves each without progress' });
  });

  it('prefers a win to a draw on the last quiet move', async () => {
    const b = board([
      ['o', 4, 7],
      ['x', 5, 6],
      ['X', 7, 6],
    ]);
    const m = await from({ ...start(b), quiet: QUIET_LIMIT - 1 });
    await m.move(['move', path([7, 6], [6, 5])]);
    expect(m.result).toEqual({ winners: [0] });
  });

  it('chooses the jump that wins material', async () => {
    const m = await from(
      start(
        board([
          ['x', 6, 3],
          ['o', 5, 2],
          ['o', 5, 4],
          ['o', 3, 6],
          ['o', 0, 1],
        ]),
      ),
    );
    for (const level of ['medium', 'hard'] as const)
      expect(await m.bot(0, level)).toEqual(['move', path([6, 3], [4, 5], [2, 7])]);
  });

  it('keeps its pieces safe', async () => {
    // Moving the piece at 5,2 to 4,3 would give it away.
    const m = await from(
      start(
        board([
          ['x', 5, 2],
          ['x', 7, 6],
          ['o', 3, 4],
          ['o', 2, 5],
        ]),
      ),
    );
    for (const level of ['medium', 'hard'] as const)
      expect(await m.bot(0, level)).not.toEqual(['move', path([5, 2], [4, 3])]);
  });

  it('plays legal moves at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seed: level });
      await m.move((await m.bot(0, level))!);
      expect(m.turn).toEqual([1]);
    }
  });
});
