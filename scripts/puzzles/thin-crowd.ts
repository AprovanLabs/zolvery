// Generates Thin Crowd puzzles from common five-letter words. Each line is the
// free clue, the secret, and the rest of the crowd. Careful play finds any
// word the clue leaves standing within the picks allowed.
import { readFileSync } from 'node:fs';
import type { Random, Strength } from 'zolvery';
import { dictionary } from '../../games/gemcount/gems';
import { best, type Clue, left, PICKS, shared } from '../../games/thin-crowd/crowd';
import { fill } from './bank';

const DULL = new Set(
  (
    'about above after among being could might other ought since their these those under until ' +
    'where which while whose would began begun chose arose awoke dealt dwelt flung flown knelt ' +
    'meant risen shown slept slung slunk stung swept swung threw tried wrung wrote woken ' +
    'adult lover macho privy dopey chump mangy lousy snafu corps knife heist purge ' +
    'cards darts dunes gifts grits nails waves vibes blues tongs pants ' +
    'amply aptly badly dimly hotly madly newly nobly truly deify decry remit rebut incur ' +
    'newsy wordy gushy hokey mealy filmy beady caulk frock tilde ethos genus sigma franc shire lathe leach sinew smelt trawl pylon rayon'
  ).split(' '),
);
const pool = dictionary(readFileSync('games/gemcount/words.txt', 'utf8'))
  .common.all(5)
  .filter((w) => new Set(w).size === 5 && !DULL.has(w));

interface Grade {
  size: number;
  /** Words left standing after the free clue. */
  open: [number, number];
  /** Most picks careful play may need for any of them. */
  worst: number;
}
const GRADES: Record<Strength, Grade> = {
  easy: { size: 12, open: [4, 5], worst: 3 },
  medium: { size: 16, open: [6, 8], worst: PICKS },
  hard: { size: 20, open: [8, 10], worst: PICKS },
};

const used = new Map<string, number>();

function run(words: string[], clue: Clue, secret: string) {
  const clues = [clue];
  for (let n = 1; ; n++) {
    const w = best(words, clues);
    if (w === secret || n > PICKS) return n;
    clues.push({ word: w, shared: shared(w, secret) });
  }
}

function make(level: Strength, random: Random): string | null {
  const g = GRADES[level];
  const drawn: string[] = [];
  while (drawn.length <= g.size) {
    const w = random.pick(pool);
    if (!drawn.some((d) => shared(d, w) === 5)) drawn.push(w);
  }
  const clue = drawn.pop()!;
  const words = drawn.sort();
  const counts = words.map((w) => shared(clue, w));
  for (const n of random.shuffle([1, 2, 3])) {
    const c = { word: clue, shared: n };
    const open = left(words, [c]);
    if (open.length < g.open[0] || open.length > g.open[1]) continue;
    if (new Set(counts).size < 3) continue;
    const needs = open.map((w) => run(words, c, w));
    if (Math.max(...needs) > g.worst) continue;
    const fair = open.filter((w) => (used.get(w) ?? 0) < 2);
    if (!fair.length) continue;
    const secret = random.pick(fair);
    used.set(secret, (used.get(secret) ?? 0) + 1);
    return [clue, secret, ...words.filter((w) => w !== secret)].join(' ');
  }
  return null;
}

await fill('thin-crowd', { make, same: (p) => p.split(' ').slice(1).sort().join(' ') });
