import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import {
  CIRCUITS,
  captures,
  g,
  legal,
  QUIET_LIMIT,
  type State,
  start,
  trailOf,
  WORTH,
} from './board';
import { game } from './game';
import { courseOf, SHAPE } from './shape';
import summary from './summary';

const at = (n: string) => g.parse(n);
const mv = (s: string): ['move', { from: number; to: number }] => {
  const [a, b] = s.split('-');
  return ['move', { from: at(a), to: at(b) }];
};
function pos(mine: string, theirs: string, more: Partial<State> = {}): State {
  const s = start();
  s.board = g.fill(0);
  for (const n of mine.split(' ')) s.board[at(n)] = 1;
  for (const n of theirs.split(' ')) s.board[at(n)] = 2;
  return { ...s, ...more };
}
const from = (state: State) => play<typeof game>({ ...game, setup: () => state });
const prey = (s: State, n: string) =>
  captures(s.board, at(n))
    .map((m) => g.name(m.to))
    .sort();

describe('surakarta', () => {
  it('sets twelve pieces a side on two circuits', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(true);
    expect(m.state.board.filter((p) => p === 1)).toHaveLength(12);
    expect(m.state.board.filter((p) => p === 2)).toHaveLength(12);
    expect(m.state.goal).toBe(6);
    expect(legal(m.state.board, 0).some((x) => x.run)).toBe(false);
    for (const c of CIRCUITS) expect(new Set(c).size).toBe(20);
    expect(WORTH[at('a1')]).toBe(0);
    expect(WORTH[at('b3')]).toBe(2);
    const long = await play(game, { settings: { length: 'classic' } });
    expect(long.state.goal).toBe(12);
  });

  it('steps one point in any direction', async () => {
    const m = await play(game);
    expect(await m.refused(mv('c2-c4'))).toMatch(/cannot move/);
    expect(await m.refused(mv('c5-c4'))).toMatch(/your pieces/);
    expect(await m.refused(['move', 3 as never])).toMatch(/Pick a piece/);
    await m.move(mv('c2-d3'));
    expect(m.state.board[at('d3')]).toBe(1);
    expect(m.turn).toEqual([1]);
  });

  it('captures only after going around a loop', async () => {
    // Straight along the line is no capture, but the long way around is.
    expect(prey(pos('b4', 'b6 a6'), 'b4')).toEqual(['b6']);
    const [long] = captures(pos('b4', 'b6').board, at('b4'));
    expect(trailOf(long.run!).filter((i) => i < 0)).toHaveLength(4);
    const blocked = pos('b4 b1', 'b6');
    expect(prey(blocked, 'b4')).toEqual([]);
    const m = await from(blocked);
    expect(await m.refused(mv('b4-b6'))).toMatch(/cannot move/);

    const n = await from(pos('b1', 'd2 f6'));
    await n.move(mv('b1-d2'));
    expect(n.state.taken).toEqual([1, 0]);
    expect(trailOf(n.state.last!.run!)).toEqual([
      at('b1'),
      -1,
      at('a2'),
      at('b2'),
      at('c2'),
      at('d2'),
    ]);
  });

  it('stops at the first piece and spares the corners', () => {
    expect(prey(pos('b1 c2 b6', 'd2'), 'b1')).toEqual([]);
    expect(prey(pos('b1 b6', 'c2 d2'), 'b1')).toEqual(['c2']);
    expect(prey(pos('a1', 'b2 c3'), 'a1')).toEqual([]);
    expect(prey(pos('b2', 'a1 f1 a6 f6'), 'b2')).toEqual([]);
  });

  it('may cross the point it left', () => {
    const s = pos('b5', 'b4');
    const m = captures(s.board, at('b5')).find((x) => x.to === at('b4'));
    expect(trailOf(m!.run!).filter((i) => i === at('b5'))).toHaveLength(2);
  });

  it('draws each run as one unbroken curve', () => {
    const all = [...SHAPE.at, ...SHAPE.bends!];
    for (const [x, y] of all) {
      expect(Math.min(x, y)).toBeGreaterThan(0);
      expect(Math.max(x, y)).toBeLessThan(SHAPE.width);
    }
    for (let stop = 0; stop < 48; stop++)
      for (const length of [23, -23]) {
        const c = courseOf({ from: 0, to: 0, run: [stop, length] });
        for (let k = 1; k < c.length; k++) {
          const [a, b] = [all[c[k - 1]], all[c[k]]];
          expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1.01);
        }
      }
  });

  it('ends at the sixth capture', async () => {
    const m = await from(pos('b1', 'd2 f6', { taken: [5, 2] }));
    expect(await m.bot(0, 'hard')).toEqual(mv('b1-d2'));
    await m.move(mv('b1-d2'));
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0 }]);
    expect((await m.summary(summary))?.scores).toEqual([6, 2]);
  });

  it('gives a stalled game to whoever captured more', async () => {
    const m = await from(pos('a1', 'f6', { taken: [1, 2], quiet: QUIET_LIMIT - 1 }));
    await m.move(mv('a1-a2'));
    expect(m.result?.winners).toEqual([1]);

    const n = await from(pos('a1', 'f6'));
    for (let k = 0; k < 3 && !n.result; k++)
      for (const s of ['a1-a2', 'f6-f5', 'a2-a1', 'f5-f6']) if (!n.result) await n.move(mv(s));
    expect(n.state.over).toBe('repeat');
    expect(n.result?.winners).toEqual([]);
  });

  it('wins when the opponent cannot move', async () => {
    const n = await from(pos('a5 b6 c4', 'a6'));
    await n.move(mv('c4-b5'));
    expect(n.state.over).toBe('stuck');
    expect(n.result?.winners).toEqual([0]);
  });

  it('finds a move in the middle of a game', async () => {
    const m = await play(game);
    for (const s of ['f2-e3', 'b5-b4', 'e3-f4', 'b4-c3']) await m.move(mv(s));
    await m.move((await m.bot(0, 'hard'))!);
    await m.move((await m.bot(1, 'medium'))!);
    expect(m.turn).toEqual([0]);
  });

  it('finishes a game', async () => {
    const m = await play(game);
    await m.autoplay('easy');
    expect(m.result).toBeTruthy();
  });
});
