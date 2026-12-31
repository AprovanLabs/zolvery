// Computer players for Twins Out. They know a handful of clues for each word.
import { foldText, type Random, type Strength, wordKey } from 'zolvery';
import { clueProblem, cluesOf, SOURCE, type View } from './rules';

/** How many of the most obvious clues a bot chooses among at a small table. */
const REACH: Record<Strength, number> = { easy: 3, medium: 4, hard: 5 };
/** Chance a bot takes its second choice. */
const SLIP: Record<Strength, number> = { easy: 0.4, medium: 0.2, hard: 0.08 };

function clue(v: View, strength: Strength, random: Random): string {
  const known = cluesOf(v.prompt!);
  const free = known.filter((c) => !clueProblem(c, v.answers, v.clues));
  if (!free.length) {
    const spare = ['familiar', 'everyday', 'common', 'ordinary', 'usual', 'simple', 'classic'];
    return spare.find((c) => !clueProblem(c, v.answers, v.clues)) ?? 'something';
  }
  // More writers make the obvious clue riskier, so bots spread out.
  const many = v.phase === 'write' ? Math.max(0, v.writers.length - 2) : 0;
  const reach = Math.min(free.length, REACH[strength] + many);
  const r = random.next();
  const lean = strength === 'easy' ? r * r : r;
  return free[Math.floor(lean * reach)];
}

/** Spellings under which a clue may be listed. */
function forms(c: string): string[] {
  const w = foldText(c).replace(/ /g, '');
  const out = [w];
  const add = (f: string) => {
    if (f.length > 1 && !out.includes(f)) out.push(f);
  };
  add(wordKey(w));
  if (w.endsWith('s')) add(w.slice(0, -1));
  else add(`${w}s`);
  if (w.endsWith('y')) add(`${w.slice(0, -1)}ies`);
  if (w.endsWith('ing')) {
    add(w.slice(0, -3));
    add(`${w.slice(0, -3)}e`);
  } else add(`${w}ing`);
  if (w === 'grey') add('gray');
  if (w === 'gray') add('grey');
  return out;
}

/** Each word the clues point to, with how strongly. */
export function candidates(clues: readonly string[]): Map<string, number> {
  const score = new Map<string, number>();
  for (const c of clues) {
    const hits = new Map<string, number>();
    const list = forms(c);
    for (let f = 0; f < list.length; f++) {
      const form = list[f];
      if (!/^[a-z]+$/.test(form)) continue;
      const weight = f < 3 ? 1 : 0.6;
      let at = SOURCE.indexOf(form);
      while (at >= 0) {
        const before = SOURCE.charCodeAt(at - 1);
        const after = SOURCE.charCodeAt(at + form.length);
        if ((before === 124 || before === 32) && (after === 32 || after === 124 || after === 10)) {
          const start = SOURCE.lastIndexOf('\n', at) + 1;
          const bar = SOURCE.indexOf('|', start);
          const next = SOURCE.indexOf('|', bar + 1);
          if (SOURCE.charCodeAt(start) !== 61 && (next < 0 || at < next)) {
            let rank = 0;
            for (let i = bar + 1; i < at; i++) if (SOURCE.charCodeAt(i) === 32) rank++;
            const word = SOURCE.slice(start, bar);
            hits.set(
              word,
              Math.max(hits.get(word) ?? 0, weight * (1.3 - Math.min(rank, 6) * 0.08)),
            );
          }
        }
        at = SOURCE.indexOf(form, at + form.length);
      }
    }
    // A clue many words share says less.
    const share = 1 / Math.sqrt(Math.max(1, hits.size / 3));
    for (const [w, h] of hits) score.set(w, (score.get(w) ?? 0) + h * share);
  }
  return score;
}

function answer(v: View, strength: Strength, random: Random): string | null {
  const score = candidates(v.shown);
  for (const r of v.rounds) score.delete(r.word);
  const ranked = [...score]
    .map(([w, n]) => ({ w, n: n + random.next() * 0.05 }))
    .sort((a, b) => b.n - a.n);
  if (!ranked.length) return null;
  if (ranked.length > 1 && random.next() < SLIP[strength]) return ranked[1].w;
  return ranked[0].w;
}

export function choose(
  v: View,
  strength: Strength,
  random: Random,
): ['clue', string] | ['guess', string | null] {
  return v.phase === 'guess'
    ? ['guess', answer(v, strength, random)]
    : ['clue', clue(v, strength, random)];
}
