// Checks the words of Link a Few in link-a-few.txt against the English
// Speller Database and writes games/link-a-few/prompts.txt, one deck a group.
// Every word of facts/words.txt is used or listed under `left-out`.
// `pnpm puzzles link-a-few` reports; `--yes` writes.
import { candidates, dictionary } from './facts/words';
import { readList, writeBank } from './party/source';

const LONGEST = 10;
const FEWEST = 20;

const { lemmas, forms, skip } = await dictionary();
const list = readList('scripts/puzzles/link-a-few.txt').map((d) => ({
  id: d.id,
  name: d.name,
  words: d.prompts.map((p) => (typeof p === 'string' ? p : p.text)),
}));
const leftOut = new Set(list.find((d) => d.id === 'left-out')?.words);
const decks = list.filter((d) => d.id !== 'left-out');

const problems: string[] = [];
const seen = new Map<string, string>();
for (const d of decks) {
  if (d.words.length < FEWEST) problems.push(`${d.id} has only ${d.words.length} words`);
  for (const w of d.words) {
    const say = (why: string) => problems.push(`${d.id}: ${w} — ${why}`);
    const l = lemmas.get(w);
    if (!/^[a-z]{3,}$/.test(w)) say('not one plain word');
    else if (skip.has(w)) say('on the skip list');
    else if (!l) say(forms.has(w) ? `a form of ${forms.get(w)!.join(', ')}` : 'not in dictionary');
    else if (!l.pos.has('n') && !l.pos.has('m')) say(`not a noun (${[...l.pos]})`);
    if (seen.has(w)) say(`also in ${seen.get(w)}`);
    if (leftOut.has(w)) say('also left out');
    seen.set(w, d.id);
  }
}
const base = new Set(candidates().map(([w]) => w));
for (const w of base) if (!seen.has(w) && !leftOut.has(w)) problems.push(`${w} is missing`);
for (const w of leftOut) if (!base.has(w)) problems.push(`${w} is left out but unknown`);
if (problems.length) {
  console.log(problems.join('\n'));
  console.log(`${problems.length} problems`);
  process.exit(1);
}
writeBank(
  'link-a-few',
  decks.map(({ id, name, words }) => ({
    id,
    name,
    prompts: words.map((w) => w[0].toUpperCase() + w.slice(1)),
  })),
  { longest: LONGEST },
);
