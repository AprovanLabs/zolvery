import { describe, expect, it } from 'vitest';
import { flood } from 'zolvery';
import { play } from 'zolvery/test';
import { game, gardens } from './game';
import {
  BED,
  BEDS,
  BOARD,
  BRAMBLE,
  begin,
  choices,
  g,
  LOST,
  POND,
  pave,
  problem,
  quick,
  read,
  replay,
  STONE,
  tally,
  write,
} from './garden';

const CODES = '.~*x';
const garden = (...rows: string[]) => [...rows.join('')].map((c) => CODES.indexOf(c));

// A wall of water with one gap at square 17.
const SPLIT = garden(
  'x..~...',
  '...~...',
  '......*',
  '...~...',
  '...~...',
  '*..~...',
  '...~...',
  '...~..*',
);
// One corridor with a flower bed beside the brambles.
const HALL = garden(
  'x.....*',
  '*~~~~~~',
  '~~~~~~~',
  '~~~~~~~',
  '~~~~~~~',
  '~~~~~~~',
  '~~~~~~~',
  '~~~~~~~',
);

describe('thornstop', () => {
  it('spreads one square each way after a stone', () => {
    const now = begin(SPLIT);
    expect(now.next.slice().sort((a, b) => a - b)).toEqual([1, 7]);
    const after = pave(now, 1);
    expect(after.cells[1]).toBe(STONE);
    expect(after.cells[7]).toBe(BRAMBLE);
    expect(after.next.slice().sort((a, b) => a - b)).toEqual([8, 14]);
  });

  it('scores what a closed gap saves and settles the rest', () => {
    const shut = pave(begin(SPLIT), 17);
    expect(shut.safe).toBe(42);
    expect(problem(shut, 17)).toMatch(/paved/);
    expect(problem(shut, 6)).toMatch(/safe/);
    const end = pave(begin(HALL), 3);
    expect(end.reach).toEqual([]);
    expect(end.cells[7]).toBe(LOST);
    expect(tally(end.cells)).toEqual({ beds: 1, grass: 2, score: 12 });
    expect(end.safe).toBe(12);
    expect(problem(end, 4)).toMatch(/stopped/);
  });

  it('paves only grass', () => {
    const now = begin(SPLIT);
    expect(problem(now, 99)).toMatch(/Pick/);
    expect(problem(now, 3)).toMatch(/Ponds/);
    expect(problem(now, 20)).toMatch(/flower/);
    expect(problem(now, 0)).toMatch(/first/);
  });

  it('keeps playable gardens', () => {
    expect(gardens.count('medium')).toBe(400);
    for (const level of ['easy', 'medium', 'hard'] as const)
      for (let i = 0; i < gardens.count(level); i += 10) {
        const text = gardens.get(level, i);
        expect(write(read(text))).toBe(text);
        const gd = read(text, i % 4);
        expect(gd.cells.filter((v) => v === BED)).toHaveLength(BEDS);
        expect(gd.cells.filter((v) => v === BRAMBLE)).toHaveLength(1);
        const land = g.cells.filter((c) => gd.cells[c] !== POND);
        expect(flood(BOARD, land[0], (c) => gd.cells[c] !== POND)).toHaveLength(land.length - 1);
        let now = begin(gd.cells);
        for (const c of gd.best) {
          expect(problem(now, c)).toBe('');
          now = pave(now, c);
        }
        expect(now.reach).toEqual([]);
        expect(now.safe).toBeGreaterThan(gd.target);
        let plain = begin(gd.cells);
        while (plain.reach.length) plain = pave(plain, quick(plain));
        expect(now.safe).toBeGreaterThan(plain.safe);
      }
  });

  it('refuses bad moves and undoes', async () => {
    const m = await play(game);
    const [a, b] = choices(begin(m.state.cells));
    expect((await m.view(0)).best).toBeNull();
    expect(await m.refused(['pave', [99]])).toMatch(/Pick/);
    expect(await m.refused(['pave', []])).toMatch(/Pick/);
    expect(await m.refused(['pave', [m.state.cells.indexOf(POND)]])).toMatch(/Ponds/);
    expect(await m.refused(['pave', [-1]])).toMatch(/undo/);
    expect(await m.refused(['finish'])).toMatch(/Stop/);
    await m.move(['pave', [a]]);
    expect(m.state.steps).toEqual([a]);
    await m.move(['pave', [-1, b, -2]]);
    expect(m.state.steps).toEqual([]);
  });

  it('ranks the daily garden', async () => {
    const m = await play(game, { daily: true });
    await m.move(['pave', m.state.best]);
    expect(m.result).toBeNull();
    await m.move(['finish']);
    const score = replay(m.state.cells, m.state.best).safe;
    expect(m.result?.winners).toEqual([0]);
    expect(m.result?.label).toContain(`${score} points`);
    expect((await m.view(0)).best).toEqual(m.state.best);
    expect(await m.entries()).toMatchObject([{ board: 'today', value: score }]);
  });

  it('lets the bot finish', async () => {
    const m = await play(game, { settings: { level: 'hard' } });
    await m.autoplay();
    expect(m.result?.label).toMatch(/Saved/);
  });
});
