import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import {
  advance,
  type Cells,
  G,
  legalMoves,
  positionKey,
  QUIET_LIMIT,
  SQUARES,
  type State,
  start,
  tally,
} from './board';
import { game } from './game';

const path = (s: string) => s.split('-').map(G.parse);
/** Columns written `c3:bWa`, bottom first. `a` and `b` are soldiers, `A` and `B` officers. */
function pos(s: string, turn = 0) {
  const b: Cells = G.fill(() => []);
  for (const part of s.split(' ')) {
    const [at, col] = part.split(':');
    b[G.parse(at)] = [...col].map((ch) => 'abAB'.indexOf(ch));
  }
  return start(b, turn);
}
const col = (s: State, at: string) => s.board[G.parse(at)].map((p) => 'abAB'[p]).join('');
const from = (state: State) => play<typeof game>({ ...game, setup: () => state });

describe('lasca', () => {
  it('starts with eleven soldiers each on 25 squares', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(true);
    expect(SQUARES).toHaveLength(25);
    expect(tally(m.state.board, 0)).toEqual({ free: 11, held: 0 });
    expect(tally(m.state.board, 1)).toEqual({ free: 11, held: 0 });
    expect(legalMoves(m.state.board, 0)).toHaveLength(6);
  });

  it('moves soldiers diagonally forward', async () => {
    const m = await play(game);
    expect(await m.refused(['move', 3])).toMatch(/Pick a piece/);
    expect(await m.refused(['move', path('c3-c5')])).toMatch(/allowed/);
    await m.move(['move', path('c3-d4')]);
    expect(m.turn).toEqual([1]);
    const n = await from(pos('c3:a g7:b'));
    expect(await n.refused(['move', path('c3-b2')])).toMatch(/allowed/);
  });

  it('forces captures and stacks the prisoner underneath', async () => {
    const m = await from(pos('c3:a d4:b a1:a g7:b'));
    expect(await m.refused(['move', path('a1-b2')])).toMatch(/must jump/);
    await m.move(['move', path('c3-e5')]);
    expect(col(m.state, 'e5')).toBe('ba');
    expect(col(m.state, 'd4')).toBe('');
    expect(tally(m.state.board, 1)).toEqual({ free: 1, held: 1 });
  });

  it('takes only the commander and frees what is below', async () => {
    const m = await from(pos('c3:a d4:aAb g7:b'));
    await m.move(['move', path('c3-e5')]);
    expect(col(m.state, 'd4')).toBe('aA');
    expect(col(m.state, 'e5')).toBe('ba');
    expect(m.state.freed).toBe(2);
    const n = await from(pos('c3:a d4:bb g7:b'));
    await n.move(['move', path('c3-e5')]);
    expect(col(n.state, 'd4')).toBe('b');
    expect(n.state.freed).toBe(0);
  });

  it('keeps jumping but allows any chain', async () => {
    const s = pos('c1:a b2:b d2:b d4:B g7:b');
    expect(legalMoves(s.board, 0).map((m) => m.path)).toEqual([path('c1-a3'), path('c1-e3-c5')]);
    const m = await from(s);
    expect(await m.refused(['move', path('c1-e3')])).toMatch(/keep jumping/);
    await m.move(['move', path('c1-e3-c5')]);
    expect(col(m.state, 'c5')).toBe('Bba');
  });

  it('promotes only the commander, at the end of the turn', async () => {
    const m = await from(pos('c5:aa d6:b f6:b g1:b'));
    await m.move(['move', path('c5-e7')]);
    expect(col(m.state, 'e7')).toBe('baA');
    expect(m.state.promoted).toBe(true);
    expect(m.turn).toEqual([1]);
  });

  it('lets officers move back and jump a column once per turn', async () => {
    const s = pos('c3:A d4:bbb f4:b f2:b d2:b');
    const list = legalMoves(s.board, 0);
    expect(list).toHaveLength(2);
    for (const m of list) expect(m.path).toHaveLength(5);
    const t = await from(pos('d4:A g7:b'));
    expect(legalMoves(t.state.board, 0)).toHaveLength(4);
    await t.move(['move', path('d4-c3')]);
  });

  it('wins by taking every piece or blocking the rest', async () => {
    const m = await from(pos('c3:a d4:b'));
    await m.move(['move', path('c3-e5')]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ seat: 0, value: 1 }]);
    const n = await from(pos('a3:b c1:a a1:A'));
    await n.move(['move', path('a1-b2')]);
    expect(n.result).toEqual({ winners: [0] });
  });

  it('draws on repetition and after a long quiet spell', async () => {
    const m = await from(pos('a1:A g7:B'));
    const cycle = ['a1-b2', 'g7-f6', 'b2-a1', 'f6-g7'];
    for (let i = 0; i < 8; i++) {
      expect(m.result).toBeNull();
      await m.move(['move', path(cycle[i % 4])]);
    }
    expect(m.result).toEqual({ winners: [], label: 'Draw by repetition' });
    const q = pos('a1:A g7:B');
    q.quiet = QUIET_LIMIT - 1;
    q.seen = [positionKey(q.board, 0)];
    advance(q, legalMoves(q.board, 0)[0]);
    expect(q.over).toBe('quiet');
  });

  it('chooses the capture that frees its prisoners', async () => {
    const m = await from(pos('d2:a c3:b e3:aab g7:b a7:b'));
    for (const level of ['medium', 'hard'] as const)
      expect(await m.bot(0, level)).toEqual(['move', path('d2-f4')]);
  });

  it('plays legal moves at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seed: level });
      await m.move((await m.bot(0, level))!);
      const f = await from(pos('c3:ba e3:a d6:ab g5:B a1:A', 1));
      await f.move((await f.bot(1, level))!);
      expect(f.turn).toEqual([0]);
    }
  });
});
