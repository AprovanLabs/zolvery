import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { puzzleBank } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from '../../games/odd-haul/game';
import { answers, done, help, now } from '../../games/odd-haul/play';
import { ALL_TRICKS, parse, room, spell, step, won } from '../../games/odd-haul/yard';
import { LEVELS, leans, read, tidy } from '../puzzles/odd-haul/make';

const text = readFileSync('games/odd-haul/puzzles.txt', 'utf8');
const bank = puzzleBank(text);
const stored = answers(text);
const LEVEL = ['easy', 'medium', 'hard'] as const;
const yards = (level: (typeof LEVEL)[number]) =>
  Array.from({ length: bank.count(level) }, (_, i) => {
    const line = bank.get(level, i);
    const { yard, way } = parse(line);
    return { line, way, r: room(yard) };
  });

describe('odd haul bank', () => {
  it('holds more than a year of dailies', () => {
    expect(bank.count('medium')).toBeGreaterThanOrEqual(366);
  });

  for (const level of LEVEL)
    it(`stores solvable ${level} yards whose tricks work together`, () => {
      const list = yards(level);
      const L = LEVELS[level];
      const seen = new Set<string>();
      const combos = new Set<string>();
      list.forEach(({ line, way, r }, i) => {
        expect(`${spell(stored.read(line))}=${line.split('=')[1]}`).toBe(line);
        expect(way.length).toBeGreaterThanOrEqual(L.steps[0]);
        expect(way.length).toBeLessThanOrEqual(L.steps[1]);
        expect(r.tricks.size).toBe(L.tricks);
        expect(tidy(r)).toBe(true);
        const reading = read(r, way);
        for (const t of r.tricks) {
          expect(reading.used.has(t)).toBe(true);
          seen.add(t);
        }
        expect(reading.links.size).toBeGreaterThan(0);
        const next = list[(i + 1) % list.length].r;
        for (const t of r.tricks) expect(next.tricks.has(t)).toBe(false);
        combos.add([...r.tricks].sort().join());
      });
      expect(seen.size).toBe(ALL_TRICKS.length);
      if (level !== 'easy') expect(combos.size).toBe(list.length);
    });

  it('leans on every trick in a sample of yards', () => {
    const list = yards('medium');
    for (let i = 0; i < list.length; i += 100) {
      const { r, way } = list[i];
      const how = [...r.tricks].map((t) => leans(r, t, way, LEVELS.medium.cap));
      expect(how).not.toContain('');
      expect(how.filter((h) => h === 'needs').length).toBeGreaterThanOrEqual(2);
    }
  });

  it('finishes with hints alone after wandering off', () => {
    const list = yards('medium');
    for (let i = 0; i < list.length; i += 8) {
      const { line, way, r } = list[i];
      const y = parse(line).yard;
      let steps: number[] = [];
      let p = now(y, steps);
      for (let k = 0; k < 30; k++) {
        const d = (k * 7 + i + (k >> 2)) % 4;
        const q = step(r, p, d);
        if (q && !won(r, q)) {
          steps.push(d);
          p = q;
        }
      }
      for (let k = 0; k <= way.length && !done({ ...y, steps }); k++)
        steps = help({ ...y, steps, solution: way });
      expect(done({ ...y, steps })).toBe(true);
    }
  });

  it('lets the bot finish at every level', async () => {
    for (const level of LEVEL) {
      const m = await play(game, { settings: { level } });
      await m.autoplay();
      expect(m.result?.winners).toEqual([0]);
    }
  });
});
