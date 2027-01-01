import { expect, it } from 'vitest';
import { textProblem, wordKey } from 'zolvery';
import { checkEntry } from 'zolvery/runtime';
import { hunch, LIMITS, tidy } from '../../games/evenly-torn/pair';
import { readTheme, themeAt, themeCount } from '../../games/evenly-torn/themes';

const DAY = '2027-01-05';

const all = Array.from({ length: themeCount }, (_, i) => themeAt(i));

it('holds many valid, distinct pairs that read as even', () => {
  expect(new Set(all.map((t) => t.theme)).size).toBe(themeCount);
  const seen = new Set<string>();
  const flagged: string[] = [];
  let count = 0;
  for (const t of all) {
    expect(readTheme(t, DAY)).toEqual(t);
    expect(t.examples.length).toBeGreaterThanOrEqual(8);
    expect(t.starters.length).toBeGreaterThanOrEqual(4);
    for (const p of t.examples) {
      count++;
      expect(p.map(tidy)).toEqual(p);
      checkEntry({ choices: p }, 'split');
      const h = hunch(...p);
      if (h) flagged.push(`${p.join(' | ')}: ${h.say}`);
    }
    for (const c of [...t.examples.flat(), ...t.starters]) {
      expect(tidy(c)).toBe(c);
      expect(textProblem(c, LIMITS)).toBeNull();
      expect(seen.has(wordKey(c)), c).toBe(false);
      seen.add(wordKey(c));
    }
  }
  expect(themeCount).toBeGreaterThanOrEqual(60);
  expect(count).toBeGreaterThanOrEqual(500);
  expect(flagged).toEqual([]);
});
