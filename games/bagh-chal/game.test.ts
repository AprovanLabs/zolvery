import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import {
  advance,
  apply,
  G,
  GOAT,
  key,
  legal,
  plays,
  QUIET_LIMIT,
  room,
  type State,
  start,
  TIGER,
} from './board';
import { game } from './game';

const at = (name: string) => (name ? G.parse(name) : -1);
/** A position from point names. Seat 0 has the goats. */
function pos(tigers: string, goats: string, hand = 0, side = GOAT, caught = 0) {
  const b = G.fill(0);
  for (const n of tigers.split(' ')) if (n) b[at(n)] = TIGER;
  for (const n of goats.split(' ')) if (n) b[at(n)] = GOAT;
  return start(1, b, hand, side, caught);
}
const from = (state: State) => play<typeof game>({ ...game, setup: () => state });
const mv = (a: string, b: string) => ({ from: at(a), to: at(b) });

describe('bagh-chal', () => {
  it('starts with four tigers in the corners and the goats to move', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(true);
    expect(m.turn).toEqual([1]);
    expect(G.cells.filter((i) => m.state.board[i] === TIGER)).toEqual([0, 4, 20, 24]);
    expect(m.state.hand).toBe(20);
    const t = await play(game, { settings: { side: 'goats' } });
    expect(t.turn).toEqual([0]);
  });

  it('places goats on empty points and keeps them still', async () => {
    const m = await play(game);
    expect(await m.refused(['play', 7])).toMatch(/on the board/);
    expect(await m.refused(['play', { from: -1, to: 25 }])).toMatch(/on the board/);
    expect(await m.refused(['play', mv('', 'a1')])).toMatch(/taken/);
    await m.move(['play', mv('', 'c3')]);
    expect(m.state.hand).toBe(19);
    expect(await m.refused(['play', mv('', 'c1')])).toMatch(/along a line/);
    await m.move(['play', mv('a1', 'b1')]);
    expect(await m.refused(['play', mv('c3', 'c2')])).toMatch(/Place all/);
  });

  it('lets tigers catch one goat along a line, or pass it up', async () => {
    const m = await from(pos('a1 a5 e1 e5', 'b2 d1', 18, TIGER));
    expect(plays(m.state.board, 18, TIGER)[0]).toEqual(mv('a1', 'c3'));
    expect(await m.refused(['play', mv('e1', 'c2')])).toMatch(/along a line/);
    await m.move(['play', mv('a1', 'c3')]);
    expect(m.state.caught).toBe(1);
    expect(m.state.board[at('b2')]).toBe(0);
    expect(m.state.last).toEqual({ ...mv('a1', 'c3'), took: at('b2') });

    const n = await from(pos('a1 a5 e1 e5', 'b2', 19, TIGER));
    await n.move(['play', mv('e5', 'e4')]);
    expect(n.state.caught).toBe(0);
  });

  it('never jumps a tiger, and goats never jump', async () => {
    const m = await from(pos('a1 b1 e5 d5', 'c3 c4'));
    expect(await m.refused(['play', mv('c3', 'c5')])).toMatch(/along a line/);
    await m.move(['play', mv('c3', 'c2')]);
    expect(await m.refused(['play', mv('a1', 'c1')])).toMatch(/along a line/);
  });

  it('wins for the tigers with the fifth catch', async () => {
    const m = await from(pos('a1 a5 e1 e5', 'a2 c3', 10, TIGER, 4));
    await m.move(['play', mv('a1', 'a3')]);
    expect(m.result).toEqual({ winners: [1] });
    expect(m.state.over).toBe('caught');
    expect(await m.entries()).toMatchObject([{ seat: 1, value: 1 }]);
  });

  it('wins for the goats when every tiger is trapped', async () => {
    const m = await from(
      pos('a1 a5 e1 e5', 'a2 a3 b1 b2 c1 c4 a4 b4 b5 c5 d1 d2 e2 e3 d4 d5 e4', 4),
    );
    expect(room(m.state.board, at('e5'))).toBe(1);
    await m.move(['play', mv('', 'd3')]);
    expect(m.result).toBeNull();
    await m.move(['play', mv('e5', 'c3')]);
    expect(m.state.caught).toBe(1);

    const w = await from(pos('a1 a5 e1 e5', 'a2 a3 b1 b2 c1 c3 a4 b4 b5 c5 d1 d2 e2 e3 d4 d5', 5));
    await w.move(['play', mv('', 'e4')]);
    expect(w.result).toEqual({ winners: [0] });
    expect(w.state.over).toBe('trapped');
  });

  it('wins for the tigers when no goat can move', async () => {
    const m = await from(pos('a2 c2 c3 e5', 'a1', 0, TIGER));
    await m.move(['play', mv('c2', 'b2')]);
    expect(m.result).toBeNull();
    const w = await from(pos('a2 c1 b2 e5', 'a1', 0, TIGER));
    await w.move(['play', mv('c1', 'b1')]);
    expect(w.result).toEqual({ winners: [1] });
    expect(w.state.over).toBe('stuck');
  });

  it('forbids repeating a position', async () => {
    const m = await from(pos('a1 e5', 'c3 a5', 0, GOAT));
    await m.move(['play', mv('c3', 'c2')]);
    await m.move(['play', mv('e5', 'e4')]);
    await m.move(['play', mv('c2', 'c3')]);
    expect(await m.refused(['play', mv('e4', 'e5')])).toMatch(/repeat/);

    const s = pos('a1 e5', 'c3 a5', 0, GOAT);
    const after = s.board.slice();
    apply(after, mv('c3', 'c2'));
    for (const r of plays(after, 0, TIGER)) {
      const b = after.slice();
      apply(b, r);
      s.seen.push(key(b, GOAT));
    }
    advance(s, mv('c3', 'c2'));
    expect(s.over).toBe('trapped');
    expect(s.side).toBe(GOAT);
  });

  it('draws after a long quiet spell', () => {
    const s = pos('a1 e5', 'c3 a5');
    s.seen = Array.from({ length: QUIET_LIMIT - 1 }, (_, i) => `p${i}`);
    s.seen.push(key(s.board, GOAT));
    expect(legal(s).length).toBeGreaterThan(0);
    advance(s, mv('c3', 'c2'));
    expect(s.over).toBe('quiet');
  });

  it('takes a winning catch and a winning trap', async () => {
    const hunt = await from(pos('a1 a5 e1 e5', 'a2 c3 c4', 10, TIGER, 4));
    const trap = await from(
      pos('a1 a5 e1 e5', 'a2 a3 b1 b2 c1 c3 a4 b4 b5 c5 d1 d2 e2 e3 d4 d5', 5),
    );
    for (const level of ['medium', 'hard'] as const) {
      expect(await hunt.bot(1, level)).toEqual(['play', mv('a1', 'a3')]);
      expect(await trap.bot(0, level)).toEqual(['play', mv('', 'e4')]);
    }
  });

  it('plays legal moves at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seed: level });
      await m.move((await m.bot(1, level))!);
      await m.move((await m.bot(0, level))!);
      const f = await from(
        pos('a1 c3 e5 e1', 'a2 a3 a4 b3 b4 b5 c4 c5 d2 d3 d4 e2 e3 b1 c1 d5', 0, TIGER, 2),
      );
      await f.move((await f.bot(1, level))!);
      expect(f.turn).toEqual([0]);
    }
  });
});
