import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { EMPTY, emptyGrid, G, type State } from './grid';

const DRAW = [
  6, 4, 0, 1, 5, 5, 5, 5, 2, 0, 1, 4, 4, 3, 4, 1, 2, 0, 6, 6, 0, 2, 2, 5, 6, 0, 1, 0, 5, 2, 3, 6, 2,
  6, 4, 4, 3, 3, 1, 3, 3, 1,
];
const LEVELS = ['easy', 'medium', 'hard'] as const;

const at = G.at;

async function after(cols: number[], seats?: (null | 'easy')[]) {
  const m = await play(game, { seats });
  for (const c of cols) await m.move(['drop', c]);
  return m;
}

/** A position drawn from the top down. `x` is seat 0, `o` seat 1. Missing top rows are empty. */
function position(rows: string[], turn = 0) {
  const cells = emptyGrid();
  rows.forEach((row, k) => {
    [...row].forEach((ch, c) => {
      cells[at(G.rows - rows.length + k, c)] = ch === 'x' ? 0 : ch === 'o' ? 1 : EMPTY;
    });
  });
  const drops = cells.filter((v) => v !== EMPTY).length;
  const state: State = { cells, turn, drops, last: -1, won: [] };
  return play<typeof game>({ ...game, setup: () => state });
}

describe('four in a row', () => {
  it('drops to the lowest empty cell and alternates', async () => {
    const m = await play(game);
    expect(m.turn).toEqual([0]);
    expect(m.manifest.shared).toBe(true);
    await m.move(['drop', 3]);
    expect(m.state.cells[at(5, 3)]).toBe(0);
    expect(m.turn).toEqual([1]);
    await m.move(['drop', 3]);
    expect(m.state.cells[at(4, 3)]).toBe(1);
    expect(m.state.last).toBe(at(4, 3));
  });

  it('refuses bad columns, full columns, and drops out of turn', async () => {
    const m = await after([0, 0, 0, 0, 0, 0]);
    const before = JSON.stringify(m.state);
    expect(await m.refused(['drop', 0])).toMatch(/full/);
    for (const bad of [-1, 7, 1.5, '2', null])
      expect(await m.refused(['drop', bad])).toMatch(/column/);
    expect(await m.refused(['drop', 1], 1)).toMatch(/turn/);
    expect(JSON.stringify(m.state)).toBe(before);
  });

  it('wins in every direction and keeps the turn', async () => {
    const v = await after([2, 3, 2, 3, 2, 3, 2]);
    expect(v.state.won).toEqual([at(2, 2), at(3, 2), at(4, 2), at(5, 2)]);
    expect(v.result).toEqual({ winners: [0] });
    expect(v.state.turn).toBe(0);
    expect(await v.refused(['drop', 5], 0)).toMatch(/over/);

    const h = await after([6, 0, 6, 1, 5, 2, 6, 3]);
    expect(h.result).toEqual({ winners: [1] });
    expect(h.state.won).toEqual([at(5, 0), at(5, 1), at(5, 2), at(5, 3)]);

    const up = await after([0, 1, 1, 2, 3, 2, 2, 3, 6, 3, 3]);
    expect(up.state.won).toEqual([at(2, 3), at(3, 2), at(4, 1), at(5, 0)]);

    const down = await after([6, 5, 5, 4, 3, 4, 4, 3, 0, 3, 3]);
    expect(down.state.won).toEqual([at(2, 3), at(3, 4), at(4, 5), at(5, 6)]);
  });

  it('marks every cell of a longer run and of crossing runs', async () => {
    const long = await after([0, 0, 1, 1, 2, 2, 4, 4, 5, 5, 3]);
    expect(long.state.won).toEqual([0, 1, 2, 3, 4, 5].map((c) => at(5, c)));

    const cross = await position(['.xx.x..', '.oxx...', '.xox...', '.oox...']);
    await cross.move(['drop', 3]);
    expect(cross.state.won).toEqual([
      at(2, 1),
      at(2, 2),
      at(2, 3),
      at(2, 4),
      at(3, 3),
      at(4, 3),
      at(5, 3),
    ]);
  });

  it('draws when the grid fills', async () => {
    const m = await after(DRAW);
    expect(m.result).toEqual({ winners: [] });
    expect(m.state.turn).toBe(1);
    expect(m.state.won).toEqual([]);
    expect(await m.entries()).toEqual([]);
  });

  it('counts a win on the last cell', async () => {
    const m = await position(['.xxxooo', 'oxxxooo', 'xoooxxx', 'oxxxooo', 'xoooxxx', 'oxxxooo']);
    await m.move(['drop', 0]);
    expect(m.state.drops).toBe(42);
    expect(m.result).toEqual({ winners: [0] });
  });

  it('counts wins between two people only', async () => {
    const line = [0, 1, 0, 1, 0, 1, 0];
    expect(await (await after(line)).entries()).toMatchObject([{ seat: 0, value: 1 }]);
    expect(await (await after(line, [null, 'easy'])).entries()).toEqual([]);
  });

  it('takes wins and blocks', async () => {
    const win = await after([0, 6, 1, 6, 2, 5]);
    const block = await after([0, 6, 1, 6, 2]);
    for (const level of ['medium', 'hard'] as const) {
      expect(await win.bot(0, level)).toEqual(['drop', 3]);
      expect(await block.bot(1, level)).toEqual(['drop', 3]);
    }
  });

  it('avoids setting up a win above its token', async () => {
    // Dropping in column 3 lets seat 1 win on top of it.
    const m = await position(['xxx....', 'ooo.o.o'], 1);
    const n = await position(['xxx....', 'oxo.o.o'], 1);
    expect(await m.bot(1, 'hard')).toEqual(['drop', 3]);
    for (const level of ['medium', 'hard'] as const)
      expect(await n.bot(1, level)).not.toEqual(['drop', 3]);
  });

  it('plays legal moves at every strength', async () => {
    for (const level of LEVELS) {
      const m = await after([3, 3, 2]);
      const choice = await m.bot(1, level);
      await m.move(choice!);
      expect(m.state.drops).toBe(4);
    }
    const end = await after(DRAW.slice(0, 36));
    await end.autoplay('easy');
    expect(end.result).not.toBeNull();
  });
});
