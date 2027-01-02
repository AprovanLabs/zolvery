import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { puzzleBank } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from '../../games/hide-the-thorns/game';
import {
  canFold,
  type Fold,
  flat,
  fold,
  folds,
  readFold,
  readPaper,
  search,
  writeFold,
} from '../../games/hide-the-thorns/paper';
import { answers, done, help, now, readWay, stuck } from '../../games/hide-the-thorns/play';
import { generate, grade, LEVELS } from '../puzzles/hide-the-thorns/make';

const text = readFileSync('games/hide-the-thorns/puzzles.txt', 'utf8');
const bank = puzzleBank(text);
const stored = answers(text);
const LEVEL = ['easy', 'medium', 'hard'] as const;
const sheets = (level: (typeof LEVEL)[number]) =>
  Array.from({ length: bank.count(level) }, (_, i) => {
    const line = bank.get(level, i);
    const [sheet, way] = line.split('=');
    return { line, p: readPaper(sheet), way: readWay(way) };
  });

describe('hide the thorns bank', () => {
  it('holds more than a year of dailies', () => {
    expect(bank.count('medium')).toBeGreaterThanOrEqual(366);
  });

  for (const level of LEVEL)
    it(`stores ${level} sheets with few answers and none shorter`, () => {
      const L = LEVELS[level];
      for (const { line, p, way } of sheets(level)) {
        expect(stored.solve(stored.read(line))).toEqual(way);
        expect(p.folds).toBe(L.folds);
        expect(way).toHaveLength(L.folds);
        const g = grade(p, way);
        expect(g.answers).toBeGreaterThan(0);
        expect(g.answers).toBeLessThanOrEqual(L.answers);
        expect(g.through).toBeGreaterThanOrEqual(L.through);
        expect(g.traps).toBeGreaterThanOrEqual(L.traps);
        if (!L.greedy) expect(g.greedy).toBe(false);
      }
    });

  it('agrees with the search the game runs', () => {
    const list = [...sheets('easy'), ...sheets('medium')];
    for (let i = 0; i < list.length; i += 25) {
      const { p, way } = list[i];
      const { found } = search(p, { most: 10 });
      expect(found).toHaveLength(grade(p, way).answers);
      expect(found).toContainEqual(way);
    }
  });

  it('makes the same sheet from the same seed', () => {
    for (const level of LEVEL) {
      const line = generate('2027-01-01', level);
      expect(generate('2027-01-01', level)).toBe(line);
      expect(generate('2027-01-02', level)).not.toBe(line);
      expect(stored.solve(stored.read(line))).toHaveLength(LEVELS[level].folds);
    }
  });

  it('finishes with hints alone after wandering off', () => {
    const list = [...sheets('easy'), ...sheets('medium'), ...sheets('hard')];
    for (let i = 0; i < list.length; i += 15) {
      const { p, way } = list[i];
      for (let k = 0; k < 3; k++) {
        let steps: Fold[] = [];
        for (let d = 0; d <= k && d < p.folds; d++) {
          const at = now(p, steps);
          if (stuck(p, at)) break;
          const all = folds(at);
          const t = all[(i * 7 + k * 5 + d * 3) % all.length];
          if (canFold(at, t)) steps.push(writeFold(t));
        }
        for (let h = 0; h <= way.length && !done({ ...p, steps }); h++)
          steps = help({ ...p, steps, solution: way });
        expect(done({ ...p, steps })).toBe(true);
      }
    }
  });

  it('keeps every square through any folds', () => {
    const { p, way } = sheets('hard')[0];
    let s = flat(p);
    for (const f of way) s = fold(s, readFold(f)!);
    expect(s.stacks.flat().sort((a, b) => a - b)).toEqual(p.marks.map((_, i) => i));
  });

  it('lets the bot finish at every level', async () => {
    for (const level of LEVEL) {
      const m = await play(game, { settings: { level } });
      await m.autoplay();
      expect(m.result?.winners).toEqual([0]);
    }
  });
});
