import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { BLACK, shape, WHITE } from './board';
import { game } from './game';

const g = shape(13);
const at = (name: string) => g.parse(name);

/** A free game with seat 0 on black and these stones down. */
async function position(black: string[], white: string[]) {
  const m = await play(game, { settings: { opening: 'free' } });
  const board = g.fill(0);
  for (const n of black) board[at(n)] = BLACK;
  for (const n of white) board[at(n)] = WHITE;
  Object.assign(m.state, { board, black: 0, opener: 0, moves: black.length + white.length });
  return m;
}

describe('gomoku', () => {
  it('deals an opening and lets one player choose a color', async () => {
    const m = await play(game);
    expect(m.state.board.filter((v) => v === BLACK)).toHaveLength(2);
    expect(m.state.board.filter((v) => v === WHITE)).toHaveLength(1);
    expect(m.turn).toEqual([1 - m.state.opener]);
    await m.move(['take', WHITE]);
    expect(m.turn).toEqual([1 - m.state.opener]);
    expect(m.manifest.shared).toBe(true);
    const big = await play(game, { settings: { board: 'classic' } });
    expect(big.state.board).toHaveLength(225);
  });

  it('lets one player set the opening and the other choose', async () => {
    const m = await play(game, { settings: { opening: 'swap' } });
    const first = m.state.opener;
    expect(await m.refused(['take', BLACK])).toMatch(/already chosen/);
    for (const n of ['g7', 'h7', 'h8']) {
      expect(m.turn).toEqual([first]);
      await m.move(['place', at(n)]);
    }
    expect([at('g7'), at('h7'), at('h8')].map((i) => m.state.board[i])).toEqual([1, 2, 1]);
    expect(m.turn).toEqual([1 - first]);
    expect(await m.refused(['place', at('a1')])).toMatch(/color first/);
    expect(await m.refused(['take', 3])).toMatch(/black or white/);
    await m.move(['take', BLACK]);
    expect(m.state.black).toBe(1 - first);
    expect(m.turn).toEqual([first]);
  });

  it('alternates in a free game and refuses taken points', async () => {
    const m = await play(game, { settings: { opening: 'free' } });
    const first = m.state.black;
    await m.move(['place', 0]);
    expect(m.turn).toEqual([1 - first]);
    expect(await m.refused(['place', 0])).toMatch(/taken/);
    expect(await m.refused(['place', 169])).toMatch(/on the board/);
    expect(await m.refused(['place', 1.5])).toMatch(/on the board/);
  });

  it('wins with five in any direction', async () => {
    const white = ['a13', 'c13', 'e13', 'g13'];
    for (const [four, fifth] of [
      [['b2', 'c2', 'd2', 'e2'], 'f2'],
      [['b2', 'b3', 'b5', 'b6'], 'b4'],
      [['b2', 'c3', 'd4', 'e5'], 'f6'],
      [['f2', 'e3', 'd4', 'c5'], 'b6'],
    ] as const) {
      const m = await position([...four], white);
      await m.move(['place', at(fifth)]);
      expect(m.result).toEqual({ winners: [0] });
      expect(m.state.line).toHaveLength(5);
    }
  });

  it('counts more than five and ignores lines that wrap', async () => {
    const m = await position(['b2', 'c2', 'd2', 'f2', 'g2'], ['a13', 'c13', 'e13', 'g13', 'i13']);
    await m.move(['place', at('e2')]);
    expect(m.state.line).toHaveLength(6);
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);

    const w = await position(['l5', 'm5', 'a4', 'b4'], ['a13', 'c13', 'e13', 'g13']);
    await w.move(['place', at('c4')]);
    expect(w.result).toBeNull();
  });

  it('draws when the board is full', async () => {
    const m = await position([], []);
    // Pairs of each color, shifted every row, never make five.
    const board = g.fill((_, r, c) => (((c >> 1) + r) % 2 ? WHITE : BLACK));
    const hole = board.indexOf(BLACK);
    board[hole] = 0;
    Object.assign(m.state, { board, moves: 168 });
    await m.move(['place', hole]);
    expect(m.result?.winners).toEqual([]);
  });

  it('finishes at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: [level, 'easy'], settings: { opening: 'swap' } });
      await m.autoplay(level);
      expect(m.result).not.toBeNull();
    }
  });

  it('takes a win and blocks a loss', async () => {
    for (const level of ['medium', 'hard'] as const) {
      const win = await position(['b2', 'c2', 'd2', 'e2'], ['a2', 'b8', 'c8', 'd8']);
      expect(await win.bot(0, level)).toEqual(['place', at('f2')]);
      const stop = await position(['a8', 'c3', 'd4', 'k11'], ['b8', 'c8', 'd8', 'e8']);
      expect(await stop.bot(0, level)).toEqual(['place', at('f8')]);
      const three = await position(['c3', 'k11', 'a1'], ['e7', 'f7', 'g7']);
      const [, to] = (await three.bot(0, level))!;
      expect([at('d7'), at('h7')]).toContain(to);
    }
  });

  it('picks the better color after a lopsided opening', async () => {
    const pick = async (names: string[]) => {
      const m = await play(game, { settings: { opening: 'swap' } });
      for (const n of names) await m.move(['place', at(n)]);
      return m.bot(1 - m.state.opener, 'hard');
    };
    expect(await pick(['g7', 'a1', 'h7'])).toEqual(['take', BLACK]);
    expect(await pick(['c3', 'd4', 'j10'])).toEqual(['take', WHITE]);
  });
});
