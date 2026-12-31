// Checks the words of Twins Out and the clues computer players know for each,
// then writes games/twins-out/prompts.txt. `pnpm puzzles twins-out [--yes]`.
import {
  groupEntries,
  sharesRoot,
  textProblem,
  wordKey,
} from '../../packages/kit/src/play/submissions';
import { excluded } from './facts/exclude';
import { readList, writeBank } from './party/source';

const FEWEST = 5;
const LIMITS = { words: 1, shortest: 2, longest: 20 };
const decks = readList('scripts/puzzles/twins-out.txt');
const problems: string[] = [];
const seen = new Map<string, string>();

for (const d of decks)
  for (const p of d.prompts) {
    const say = (why: string) => problems.push(`${d.id}: ${p.text} — ${why}`);
    const clues = (p.pair ?? '').split(' ');
    // Plurals and spellings that matching already covers need no listing.
    const also: string[] = [];
    for (const a of p.more?.[0]?.split(' ') ?? [])
      if (![p.text, ...also].some((b) => wordKey(a) === wordKey(b))) also.push(a);
    if (also.length) p.more = [also.join(' ')];
    else delete p.more;
    const answers = [p.text, ...also];
    for (const w of [...answers, ...clues]) {
      const bad = textProblem(w, LIMITS);
      if (bad) say(`"${w}": ${bad}`);
      if (!/^[a-z]+$/.test(w)) say(`"${w}" is not plain letters`);
      if (excluded(w.replace(/trumpet/g, ''))) say(`"${w}" is excluded`);
    }
    for (const a of answers) {
      const k = wordKey(a);
      if (seen.has(k)) say(`"${a}" already answers ${seen.get(k)}`);
      seen.set(k, p.text);
    }
    if (clues.length < FEWEST) say(`only ${clues.length} clues`);
    for (const c of clues)
      if (sharesRoot(c, p.text) || also.some((a) => wordKey(c) === wordKey(a)))
        say(`clue "${c}" gives it away`);
    for (const g of groupEntries(clues.map((vote, seat) => ({ seat, vote }))))
      if (g.seats.length > 1) say(`clue "${g.entry}" repeats`);
  }

for (const p of problems) console.log(`  ${p}`);
if (problems.length) {
  console.log(`${problems.length} problems`);
  process.exit(1);
}
writeBank('twins-out', decks, { longest: 14, notes: true });
