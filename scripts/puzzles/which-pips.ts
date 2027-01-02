// Generates Which Pips puzzles, spacing out repeats of the same rule.
import type { Random, Strength } from 'zolvery';
import type { CodeGenerator } from 'zolvery/platform';
import { RULES } from '../../games/which-pips/grammar';
import { make, makeFor } from '../../games/which-pips/make';
import { WEEK } from '../../games/which-pips/rules';
import { fill } from './bank';
import { APART, spaced } from './which-pips/spaced';

export const supply = {
  level: WEEK,
  make: ({ level, random, recent }) => spaced(level, random, recent),
} satisfies CodeGenerator<string>;

function group(level: Strength, count: number, random: Random) {
  const rules = RULES.filter((r) => r.level === level);
  const out: string[] = [];
  let recent: string[] = [];
  while (out.length < count) {
    const deck = random.shuffle(rules);
    // Keep the rules that closed one pass away from the start of the next.
    deck.sort((a, b) => Number(recent.includes(a.which.id)) - Number(recent.includes(b.which.id)));
    for (const rule of deck) {
      if (out.length >= count) break;
      for (let i = 0; i < 20; i++) {
        const p = makeFor(rule, level, random);
        if (p) {
          out.push(p);
          recent = [...recent, rule.which.id].slice(-APART);
          break;
        }
      }
    }
  }
  return out;
}

await fill('which-pips', {
  make,
  group,
  same: (p) => p.split(' / ')[0].split(' ').sort().join(' '),
  counts: { easy: 160, medium: 240, hard: 160 },
});
