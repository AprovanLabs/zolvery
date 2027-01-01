import { expect, it } from 'vitest';
import { flood } from 'zolvery';
import { gardens } from '../../games/thornstop/game';
import {
  BED,
  BEDS,
  BOARD,
  BRAMBLE,
  begin,
  g,
  POND,
  pave,
  problem,
  quick,
  read,
  seeded,
  write,
} from '../../games/thornstop/garden';

it('keeps playable gardens', () => {
  expect(gardens.count('medium')).toBe(400);
  for (const level of ['easy', 'medium', 'hard'] as const)
    for (let i = 0; i < gardens.count(level); i += 20) {
      const text = gardens.get(level, i);
      expect(write(read(text))).toBe(text);
      const gd = read(text, i % 4);
      expect(gd.cells.filter((v) => v === BED)).toHaveLength(BEDS);
      expect(gd.cells.filter((v) => v === BRAMBLE)).toHaveLength(1);
      expect(gd.cells.some(seeded)).toBe(true);
      const land = g.cells.filter((c) => gd.cells[c] !== POND);
      expect(flood(BOARD, land[0], (c) => gd.cells[c] !== POND)).toHaveLength(land.length - 1);
      let now = begin(gd.cells);
      for (const c of gd.best) {
        expect(problem(now, c)).toBe('');
        now = pave(now, c);
      }
      expect(now.reach).toEqual([]);
      expect(now.safe).toBeGreaterThan(gd.target);
      expect(gd.best.length).toBeGreaterThanOrEqual(level === 'easy' ? 7 : 10);
      let plain = begin(gd.cells);
      while (plain.reach.length) plain = pave(plain, quick(plain));
      expect(now.safe).toBeGreaterThan(plain.safe);
      if (level !== 'easy') expect(gd.target).toBeGreaterThan(plain.safe);
    }
});
