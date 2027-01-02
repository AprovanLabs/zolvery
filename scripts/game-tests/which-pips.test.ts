import { describe, expect, it } from 'vitest';
import { puzzles } from '../../games/which-pips/game';
import { fitting, ruleOf } from '../../games/which-pips/grammar';
import { generate } from '../../games/which-pips/make';
import { checked, distinctDays, forDay, read } from '../../games/which-pips/rules';

describe('which pips puzzles', () => {
  it('holds puzzles that one rule explains', () => {
    for (const level of ['easy', 'medium', 'hard'] as const)
      for (let i = 0; i < puzzles.count(level); i++) {
        const q = checked(read(puzzles.get(level, i)));
        expect(ruleOf(q.rule)!.level).toBe(level);
      }
    expect(distinctDays(puzzles)).toBeGreaterThan(365);
    expect(ruleOf(read(forDay(puzzles, '2027-01-04')).rule)!.level).toBe('easy');
    expect(ruleOf(read(forDay(puzzles, '2027-01-03')).rule)!.level).toBe('hard');
  });

  it('makes the same puzzle from the same seed', () => {
    const a = generate('seed', 'hard');
    expect(generate('seed', 'hard')).toBe(a);
    expect(checked(read(a)).tests).toHaveLength(3);
    expect(fitting([{ dice: [1, 2, 3, 4, 5], score: 2 }]).found).toBe(2);
  });
});
