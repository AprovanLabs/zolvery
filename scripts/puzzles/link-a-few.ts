// Checks the words of Link a Few in link-a-few.txt against the English
// Speller Database and writes games/link-a-few/words.txt, one group a line.
// Every word of facts/words.txt is used or listed under [left out].
// `pnpm puzzles link-a-few` reports; `--yes` writes.
import { mkdirSync, writeFileSync } from 'node:fs';
import { candidates, dictionary } from './facts/words';
import { sourceLines } from './sources';

const LONGEST = 10;
const FEWEST = 20;
/** The rarest dictionary size a word may come from. */
const RAREST = 50;

const { lemmas, forms, skip } = await dictionary();
const groups = new Map<string, string[]>();
let group = '';
for (const line of sourceLines('link-a-few')) {
  if (line.startsWith('[')) {
    group = line.slice(1, -1);
    groups.set(group, []);
  } else groups.get(group)!.push(...line.split(/\s+/));
}
const leftOut = new Set(groups.get('left out') ?? []);
groups.delete('left out');

const problems: string[] = [];
const seen = new Map<string, string>();
for (const [g, words] of groups) {
  if (words.length < FEWEST) problems.push(`[${g}] has only ${words.length} words`);
  for (const w of words) {
    const say = (why: string) => problems.push(`[${g}] ${w}: ${why}`);
    const l = lemmas.get(w);
    if (!/^[a-z]{3,}$/.test(w) || w.length > LONGEST) say('not 3 to 10 letters');
    else if (skip.has(w)) say('on the skip list');
    else if (!l) say(forms.has(w) ? `a form of ${forms.get(w)!.join(', ')}` : 'not in dictionary');
    else if (l.size > RAREST) say(`rare (${l.size})`);
    else if (!l.pos.has('n') && !l.pos.has('m')) say(`not a noun (${[...l.pos]})`);
    if (seen.has(w)) say(`also in [${seen.get(w)}]`);
    if (leftOut.has(w)) say('also left out');
    seen.set(w, g);
  }
}
const base = new Set(candidates().map(([w]) => w));
for (const w of base) if (!seen.has(w) && !leftOut.has(w)) problems.push(`${w} is missing`);
for (const w of leftOut) if (!base.has(w)) problems.push(`${w} is left out but unknown`);

for (const [g, words] of groups) console.log(`${g}: ${words.length}`);
console.log(`${seen.size} words in ${groups.size} groups`);
if (problems.length) {
  console.log(problems.join('\n'));
  console.log(`${problems.length} problems`);
  process.exit(1);
}
if (process.argv.includes('--yes')) {
  mkdirSync('games/link-a-few', { recursive: true });
  writeFileSync(
    'games/link-a-few/words.txt',
    [...groups].map(([g, words]) => `${g}: ${words.join(' ')}`).map((l) => `${l}\n`).join(''),
  );
  console.log('Wrote games/link-a-few/words.txt');
} else console.log('Dry run. Add --yes to write.');
