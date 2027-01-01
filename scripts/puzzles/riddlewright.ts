// Checks the clues of Riddlewright, mixes them so related words stay apart,
// and writes games/riddlewright/clues.txt and others.txt, the real words one
// slip away from an answer. `pnpm puzzles riddlewright [--yes]`.
import { readFileSync, writeFileSync } from 'node:fs';
import { chance, deriveSeed } from 'zolvery/runtime';
import { advise, clueProblem, tokens } from '../../games/riddlewright/words';
import { nearWord, sharesRoot, wordKey } from '../../packages/kit/src/play/submissions';
import { excluded } from './facts/exclude';
import { sourceLines } from './sources';

const PER_DAY = 6;
const FEWEST_DAYS = 120;
const isWord = (w: string) => /^[a-z]{3,12}$/.test(w);
const list = (s: string) => (s ? s.split(' ') : []);

interface Clue {
  line: string;
  group: string;
  word: string;
  also: string[];
  obvious: string[];
  clue: string[];
}

const problems: string[] = [];
const clues: Clue[] = [];
const seen = new Map<string, string>();
let group = '';
for (const line of sourceLines('riddlewright')) {
  if (line.startsWith('[')) {
    group = line.slice(1, -1);
    continue;
  }
  const parts = line.split('|');
  const [word, a, o, sly, plain] = parts;
  const say = (why: string) => problems.push(`${word}: ${why}`);
  if (parts.length !== 5) {
    say('needs five fields');
    continue;
  }
  const c = { line, group, word, also: list(a), obvious: list(o), clue: [sly, plain] };
  for (const w of [word, ...c.also, ...c.obvious]) if (!isWord(w)) say(`"${w}" is not a word`);
  for (const w of c.also) if (w.length !== word.length) say(`"${w}" has another length`);
  if (c.obvious.length > 8) say('too many obvious words');
  for (const w of [word, ...c.also]) {
    const k = wordKey(w);
    if (seen.has(k)) say(`"${w}" already answers ${seen.get(k)}`);
    seen.set(k, word);
  }
  for (const t of c.clue) {
    if (excluded(t.replace(/trumpet/g, ''))) say(`"${t}" is excluded`);
    if (seen.has(t)) say(`"${t}" is used twice`);
    seen.set(t, word);
  }
  const why = clueProblem(c.clue, c);
  if (why) say(`${why} in "${c.clue.join(' / ')}"`);
  else {
    const help = advise(c.clue, c, 0);
    if (help.kind !== 'ready') say(`${help.text} in "${c.clue.join(' / ')}"`);
  }
  clues.push(c);
}

const days = Math.floor(clues.length / PER_DAY);
if (days < FEWEST_DAYS) problems.push(`only ${days} days of clues`);
if (clues.length % PER_DAY) problems.push(`${clues.length % PER_DAY} clues over a whole day`);
for (const p of problems) console.log(`  ${p}`);
if (problems.length) {
  console.log(`${problems.length} problems`);
  process.exit(1);
}

// Deal the groups out evenly, so each day mixes several.
const random = chance(await deriveSeed('zolvery-puzzles', 'riddlewright'));
const groups = new Map<string, Clue[]>();
for (const c of random.shuffle(clues)) groups.set(c.group, [...(groups.get(c.group) ?? []), c]);
const order = [...groups.values()]
  .flatMap((g) => {
    const shift = random.next();
    return g.map((c, i) => ({ c, at: (i + shift) / g.length }));
  })
  .sort((x, y) => x.at - y.at)
  .map((x) => x.c);

const related = (x: Clue, y: Clue) =>
  sharesRoot(x.word, y.word) ||
  x.obvious.includes(y.word) ||
  y.obvious.includes(x.word) ||
  tokens(x.clue.join(' ')).includes(y.word) ||
  tokens(y.clue.join(' ')).includes(x.word);
const fits = (c: Clue, i: number) => {
  const from = i - (i % PER_DAY);
  return order.slice(from, from + PER_DAY).every((o, k) => from + k === i || !related(c, o));
};
for (let i = 0; i < order.length; i++) {
  if (fits(order[i], i)) continue;
  for (let j = PER_DAY; j < order.length; j++) {
    const k = (i + j) % order.length;
    if (fits(order[i], k) && fits(order[k], i)) {
      [order[i], order[k]] = [order[k], order[i]];
      break;
    }
  }
}

// Everyday words that a forgiving match would otherwise accept.
const known = new Set<string>(
  'money locket socket wicket clown drown brown frown demon melon trail quail email stomp cramp tramp guilt built cloth broth union paddle battle rattle nettle settle mutton groom bloom fiddle riddle handle camper danger ranger manger weaver willow billow ratio patio stink slink trunk coast roast toast chest racket packet mallet pallet'.split(
    ' ',
  ),
);
for (const c of clues) for (const w of [...c.obvious, ...tokens(c.clue.join(' '))]) known.add(w);
for (const w of readFileSync('games/twins-out/prompts.txt', 'utf8').split(/[^a-z]+/)) known.add(w);
const answers = clues.flatMap((c) => [c.word, ...c.also]);
const others = [...known]
  .filter((w) => isWord(w) && w.length >= 5 && !seen.has(wordKey(w)))
  .filter((w) => answers.some((a) => a.length === w.length && nearWord(w, a)))
  .sort();

console.log(`${order.length} clues, ${days} days, ${others.length} lookalike words`);
console.log(
  `  first day: ${order
    .slice(0, PER_DAY)
    .map((c) => c.word)
    .join(', ')}`,
);
if (process.argv.includes('--yes')) {
  writeFileSync('games/riddlewright/clues.txt', `${order.map((c) => c.line).join('\n')}\n`);
  writeFileSync('games/riddlewright/others.txt', `${others.join(' ')}\n`);
  console.log('Wrote games/riddlewright/clues.txt and others.txt');
} else console.log('Dry run. Add --yes to write games/riddlewright/clues.txt');
