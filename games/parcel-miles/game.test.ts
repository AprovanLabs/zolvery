import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type Strength, turnBoard } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { next, read, received, routes, search } from './post';
import bank from './puzzles.txt';

// 4 . ?
// . . .
// 0 . ?
const TOWN = '4.?...0.?';
const WAY = [2, 0, 4, 0, 0, 0, 1, 0, 1];
const fills = (cells: number[]) => cells.flatMap((v, i) => (v ? [[i, v] as [number, number]] : []));

describe('parcel miles', () => {
  it('keeps a bank of distinct towns', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(lines.length);
    for (const l of lines) read(l);
  });

  it.each<Strength>(['easy', 'medium', 'hard'])('has one answer for %s towns', (level) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 80) {
      const text = puzzles.get(level, i);
      const n = read(text).size;
      const town = read(turnBoard(text.split(''), n, n, 7).join(''));
      const cells = onlySolution(search(town, 2, 500))!;
      const got = received(town, routes(town), cells);
      town.clues.forEach((c, h) => {
        if (c >= 0) expect(got[h]).toBe(c);
      });
    }
  });

  it('rotates the daily town and sizes practice', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.houses).toEqual(b.state.houses);
    expect(c.state.houses).not.toEqual(a.state.houses);
    const easy = await play(game, { daily: false, settings: { level: 'easy' } });
    expect(easy.state.size).toBe(6);
    expect(await easy.view(0)).not.toHaveProperty('solution');
  });

  it('adds up deliveries', () => {
    const town = read(TOWN);
    expect(town.clues).toEqual([4, -1, 0, -1]);
    expect(received(town, routes(town), WAY)).toEqual([4, 4, 0, 0]);
    expect(onlySolution(search(town))).toEqual(WAY);
    expect(next({ ...town, cells: WAY.map(() => 0), solution: WAY })).toBe(0);
  });

  it('keeps parcels on routes', async () => {
    const m = await play(game, { content: TOWN });
    await m.move([
      'fill',
      [
        [1, 2],
        [0, 1],
      ],
    ]);
    expect(m.state.cells).toEqual(WAY.map(() => 0));
    expect(() => read('xyz!')).toThrow(/square/);
    expect(() => read('.........')).toThrow(/houses/);
    await expect(play(game, { content: '?.?...?.?' })).rejects.toThrow(/exactly one/);
  });

  it('wins when every parcel is sent', async () => {
    const m = await play(game, { content: TOWN });
    await m.move(['fill', fills(WAY)]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('checks, hints, and lets the bot finish', async () => {
    const m = await play(game, { content: TOWN });
    await m.move(['fill', [[0, 3]]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([0]);
    await m.move(['hint']);
    expect(m.state.cells[0]).toBe(2);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 2 hints');
  });
});
