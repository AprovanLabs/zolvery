import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import {
  advance,
  G,
  key,
  LINKS,
  MILLS,
  NEXT,
  POINTS,
  plays,
  QUIET_LIMIT,
  type State,
  start,
  steps,
  takeable,
} from './board';
import { game } from './game';

const at = (name: string) => (name ? G.parse(name) : -1);
/** A position from point names for each seat. */
function pos(x: string, o: string, hand = [0, 0], turn = 0) {
  const b = G.fill(0);
  for (const n of x.split(' ')) if (n) b[at(n)] = 1;
  for (const n of o.split(' ')) if (n) b[at(n)] = 2;
  return start(b, hand, turn);
}
const from = (state: State) => play<typeof game>({ ...game, setup: () => state });
const mv = (a: string, b: string, take = '') => ({ from: at(a), to: at(b), take: at(take) });

describe("nine men's morris", () => {
  it('has 24 points and 16 mills', () => {
    expect(POINTS).toHaveLength(24);
    expect(MILLS).toHaveLength(16);
    expect(LINKS).toHaveLength(32);
    expect(NEXT[at('d6')]).toHaveLength(4);
    expect(NEXT[at('d5')]).toHaveLength(3);
    expect(NEXT[at('a1')]).toHaveLength(2);
  });

  it('places pieces on empty points', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(true);
    expect(await m.refused(['play', mv('', 'd4')])).toMatch(/on the board/);
    expect(await m.refused(['play', 7])).toMatch(/on the board/);
    await m.move(['play', mv('', 'a1')]);
    expect(m.state.hand).toEqual([8, 9]);
    expect(await m.refused(['play', mv('', 'a1')])).toMatch(/taken/);
    expect(await m.refused(['play', mv('', 'g7', 'a1')])).toMatch(/Make a mill/);
    await m.move(['play', mv('', 'g7')]);
    expect(await m.refused(['play', mv('a1', 'd1')])).toMatch(/Place all/);
  });

  it('takes a piece for a mill, sparing mills while it can', async () => {
    const m = await from(pos('a1 d1', 'a7 d7 g7 b4', [7, 5]));
    expect(takeable(m.state.board, 1)).toEqual([at('b4')]);
    expect(await m.refused(['play', mv('', 'g1')])).toMatch(/Take a piece/);
    expect(await m.refused(['play', mv('', 'g1', 'a7')])).toMatch(/Take a piece/);
    await m.move(['play', mv('', 'g1', 'b4')]);
    expect(m.state.board[at('b4')]).toBe(0);
    expect(takeable(m.state.board, 1)).toHaveLength(3);
  });

  it('takes only one piece for two mills', () => {
    const s = pos('a7 g7 d6 d5', 'a1 g1 b4', [5, 6]);
    const list = plays(s.board, s.hand, 0).filter((p) => p.to === at('d7'));
    expect(list).toHaveLength(3);
    expect(list.every((p) => p.take >= 0)).toBe(true);
  });

  it('slides along lines and remakes a mill', async () => {
    const m = await from(pos('a7 d7 g7 b2', 'a1 d2 g4 f6'));
    expect(await m.refused(['play', mv('d7', 'd5')])).toMatch(/along a line/);
    expect(await m.refused(['play', mv('a1', 'a4')])).toMatch(/along a line/);
    await m.move(['play', mv('d7', 'd6')]);
    await m.move(['play', mv('a1', 'a4')]);
    await m.move(['play', mv('d6', 'd7', 'g4')]);
    expect(m.state.last).toEqual(mv('d6', 'd7', 'g4'));
  });

  it('flies with three pieces', async () => {
    const s = pos('a1 d1 b6', 'a7 d6 g4 f2');
    expect(steps(s.board, s.hand, 0)).toHaveLength(3 * 17);
    const m = await from(s);
    await m.move(['play', mv('b6', 'g1', 'f2')]);
    expect(m.turn).toEqual([1]);
  });

  it('wins by leaving two pieces', async () => {
    const m = await from(pos('a1 d1 g4 b6', 'a7 d6 f2'));
    await m.move(['play', mv('g4', 'g1', 'f2')]);
    expect(m.result?.winners).toEqual([0]);
    expect(m.state.over).toBe('two');
    expect(await m.entries()).toMatchObject([{ seat: 0, value: 1 }]);
  });

  it('wins by blocking every move', async () => {
    const m = await from(pos('a4 d2 d7 g4 c5', 'a1 a7 g1 g7'));
    await m.move(['play', mv('c5', 'c4')]);
    expect(m.result).toBeNull();

    const w = await from(pos('a4 d2 d7 g4 c4', 'a1 a7 g1 g7'));
    await w.move(['play', mv('d2', 'd1')]);
    expect(w.result).toEqual({ winners: [0] });
  });

  it('draws on repetition and after a long quiet spell', async () => {
    const s = pos('a1 d6 c5 e3', 'g7 f4 b4 d2');
    const m = await from(s);
    const cycle = [mv('a1', 'a4'), mv('g7', 'g4'), mv('a4', 'a1'), mv('g4', 'g7')];
    for (let i = 0; i < 8; i++) {
      expect(m.result).toBeNull();
      await m.move(['play', cycle[i % 4]]);
    }
    expect(m.result).toEqual({ winners: [], label: 'Draw by repetition' });

    const q = pos('a1 d6 c5 e3', 'g7 f4 b4 d2');
    q.seen = Array.from({ length: QUIET_LIMIT - 1 }, (_, i) => `p${i}`);
    q.seen.push(key(q.board, 0));
    advance(q, mv('a1', 'a4'));
    expect(q.over).toBe('quiet');
  });

  it('closes a mill and blocks one', async () => {
    const win = await from(pos('a1 d1 b6', 'a7 d6 f2 g4'));
    const block = await from(pos('d6', 'a1 d1', [8, 7]));
    for (const level of ['medium', 'hard'] as const) {
      const [, a] = (await win.bot(0, level))!;
      expect(a.to).toBe(at('g1'));
      expect(await block.bot(0, level)).toEqual(['play', mv('', 'g1')]);
    }
  });

  it('plays legal moves at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seed: level });
      await m.move((await m.bot(0, level))!);
      const f = await from(pos('a1 d1 b6', 'a7 d6 f2 g4', [0, 0], 1));
      await f.move((await f.bot(1, level))!);
      expect(f.turn).toEqual([0]);
    }
  });
});
