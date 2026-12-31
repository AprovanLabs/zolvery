import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { legal, QUIET_LIMIT, type State, type Step, shape, start } from './board';
import { game } from './game';

const sh = shape(5);
const { g } = sh;
const at = (n: string) => g.parse(n);
const mv = (s: string, take: Step['take'] = ''): Step => {
  const [a, b] = s.split('-');
  return { from: at(a), to: at(b), take };
};
function pos(mine: string, theirs: string, more: Partial<State> = {}): State {
  const s = start(5);
  s.board = g.fill(0);
  for (const n of mine.split(' ')) s.board[at(n)] = 1;
  for (const n of theirs.split(' ')) s.board[at(n)] = 2;
  return { ...s, ...more };
}
const from = (state: State) => play<typeof game>({ ...game, setup: () => state });
const left = (s: State, p: number) => s.board.filter((x) => x === p).length;

describe('fanorona', () => {
  it('fills every point but the center', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(true);
    expect([left(m.state, 1), left(m.state, 2)]).toEqual([12, 12]);
    expect(m.state.board[at('c3')]).toBe(0);
    const big = await play(game, { settings: { board: 'full' } });
    expect([left(big.state, 1), left(big.state, 2)]).toEqual([22, 22]);
    expect(big.state.board.slice(18, 27)).toEqual([2, 1, 2, 1, 0, 2, 1, 2, 1]);
  });

  it('captures a whole line by approach', async () => {
    const m = await play(game);
    await m.move(['step', mv('c2-c3')]);
    expect(m.state.taken).toEqual([at('c4'), at('c5')]);
    expect(left(m.state, 2)).toBe(10);
    expect(m.turn).toEqual([1]);
  });

  it('captures by withdrawal and stops at a gap or a friend', async () => {
    const m = await from(pos('b1 e5', 'c1 d1 a5'));
    await m.move(['step', mv('b1-a1')]);
    expect(m.state.taken).toEqual([at('c1'), at('d1')]);
    const n = await from(pos('a1 d1', 'c1 e1'));
    await n.move(['step', mv('a1-b1')]);
    expect(n.state.taken).toEqual([at('c1')]);
  });

  it('forces a capture and asks which way when both apply', async () => {
    const m = await from(pos('b1 a5', 'a1 d1 e1 c5'));
    expect(await m.refused(['step', mv('a5-a4')])).toMatch(/must capture/);
    expect(await m.refused(['step', mv('b1-c1')])).toMatch(/Choose which/);
    expect(await m.refused(['step', 3])).toMatch(/Pick a piece/);
    await m.move(['step', mv('b1-c1', 'w')]);
    expect(m.state.taken).toEqual([at('a1')]);
  });

  it('lets a piece keep capturing or stop', async () => {
    const s = () => pos('a2', 'c2 b4 e5');
    const m = await from(s());
    expect(await m.refused(['stop'])).toMatch(/first/);
    await m.move(['step', mv('a2-b2')]);
    expect(m.turn).toEqual([0]);
    expect(m.state.chain?.path).toEqual([at('a2'), at('b2')]);
    expect(await m.refused(['step', mv('b2-c2')])).toMatch(/Keep capturing/);
    await m.move(['stop']);
    expect(m.turn).toEqual([1]);
    const n = await from(s());
    await n.move(['step', mv('a2-b2')]);
    await n.move(['step', mv('b2-b3')]);
    expect(n.state.taken).toEqual([at('c2'), at('b4')]);
    expect(n.turn).toEqual([1]);
  });

  it('bars moving twice the same way or back to a visited point', async () => {
    // b1 to c1 withdraws from a1. Going on to d1 would approach e1.
    const m = await from(pos('b1', 'a1 e1 c5'));
    await m.move(['step', mv('b1-c1')]);
    expect(m.state.chain).toBeNull();
    expect(m.turn).toEqual([1]);
    const s = pos('b2', 'b4');
    const chain = { path: [at('c2'), at('c1'), at('b1'), at('b2')], dir: 0 };
    expect(legal(sh, s.board, 0, chain)).toHaveLength(0);
    const t = pos('b2', 'd2');
    expect(legal(sh, t.board, 0, chain)).toHaveLength(0);
    expect(legal(sh, t.board, 0, { path: [at('b1'), at('b2')], dir: 0 })).toHaveLength(1);
  });

  it('moves one step along a line when nothing can be captured', async () => {
    const m = await from(pos('b1', 'e5'));
    expect(await m.refused(['step', mv('b1-c2')])).toMatch(/along a line/);
    await m.move(['step', mv('b1-b2')]);
    expect(m.state.quiet).toBe(1);
  });

  it('wins by capturing every piece', async () => {
    const m = await from(pos('a1', 'c1 d1'));
    await m.move(['step', mv('a1-b1')]);
    expect(m.result?.winners).toEqual([0]);
    expect(await m.entries()).toMatchObject([{ seat: 0, value: 1 }]);
  });

  it('draws on repetition or a long quiet spell', async () => {
    const m = await from(pos('a1', 'e5', { quiet: QUIET_LIMIT - 1 }));
    await m.move(['step', mv('a1-a2')]);
    expect(m.result?.winners).toEqual([]);
    const n = await from(pos('a1', 'e5'));
    for (let k = 0; k < 3 && !n.result; k++)
      for (const x of ['a1-a2', 'e5-e4', 'a2-a1', 'e4-e5'])
        if (!n.result) await n.move(['step', mv(x)]);
    expect(n.state.over).toBe('repeat');
  });

  it('prefers the larger capture', async () => {
    const m = await from(pos('a1 e1', 'c1 e3 e4'));
    expect(await m.bot(0, 'hard')).toEqual(['step', mv('e1-e2', 'a')]);
  });

  it('finishes a game between bots', async () => {
    const m = await play(game);
    await m.autoplay('easy');
    expect(m.result).not.toBeNull();
  });
});
