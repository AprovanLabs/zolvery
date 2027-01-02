import { expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { ruleOf } from '../../games/which-pips/grammar';
import { read } from '../../games/which-pips/rules';
import { APART, spaced } from '../puzzles/which-pips/spaced';

it('spaces out the kinds of dice in puzzles made on request', () => {
  const random = chance('ab'.repeat(32));
  for (const level of ['easy', 'medium', 'hard'] as const) {
    const made: string[] = [];
    for (let i = 0; i < 16; i++) {
      const p = spaced(level, random, ['unreadable', ...made])!;
      const rule = ruleOf(read(p).rule)!;
      expect(rule.level).toBe(level);
      const near = made.slice(0, APART).map((q) => ruleOf(read(q).rule)!.which);
      expect(near).not.toContain(rule.which);
      made.unshift(p);
    }
  }
});
