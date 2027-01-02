import type { Random, Strength } from 'zolvery';
import { RULES, type Rule, ruleOf } from '../../../games/which-pips/grammar';
import { makeFor } from '../../../games/which-pips/make';
import { read } from '../../../games/which-pips/rules';

/** Puzzles of one level that pass before the same kind of dice may return. */
export const APART = 8;

const ruleIn = (p: unknown): Rule[] => {
  try {
    return [ruleOf(read(p).rule)!];
  } catch {
    return [];
  }
};

/** A puzzle that keeps away from the kinds of dice and rules of nearby days, nearest first. */
export function spaced(level: Strength, random: Random, recent: readonly unknown[]) {
  const rules = RULES.filter((r) => r.level === level);
  const near = recent.flatMap(ruleIn).filter((r) => r.level === level);
  const kinds = new Set(near.slice(0, APART).map((r) => r.which));
  const fresh = [...new Set(rules.map((r) => r.which))].filter((w) => !kinds.has(w));
  for (let i = 0; i < 200; i++) {
    const kind = random.pick(fresh);
    const ways = rules.filter((r) => r.which === kind);
    const unused = ways.filter((r) => !near.includes(r));
    const p = makeFor(random.pick(unused.length ? unused : ways), level, random);
    if (p) return p;
  }
  return null;
}
