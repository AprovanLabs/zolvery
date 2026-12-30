// Generates Word Ladder puzzles between common words. Each line is one whole
// ladder, so hints stay on familiar words.
import { readFileSync } from 'node:fs';
import type { Random, Strength } from 'zolvery';
import { apart, dictionary } from '../../games/word-ladder/ladder';
import { fill } from './bank';

const text = readFileSync('games/word-ladder/words.txt', 'utf8');
const words = dictionary(text);
const common = (n: number) => text.split('\n')[n - 3].match(new RegExp(`.{${n}}`, 'g'))!;

// Fine on the way, dull at either end.
const DULL = new Set(
  (
    'and any are but can did for get got had has her him his how its may nor not off one our out ' +
    'own per put say she the too two use via was who why yet you ago all let thy gee wow hey huh ' +
    'yum yep aha bop caw coo dub err eve eve fen fib gob hew jut kin lax lee lob lug mew moo nab ' +
    'opt ply rue sac sap sic sow sup tad tic tux vex vie wad wan wee wok woo wry yap yen yea ' +
    'also been both does done each else even ever from gave gone have here hers into just kept ' +
    'knew laid less many more most much must none once only onto ours over paid said same says ' +
    'seen sent some such take than that them then they this thus took upon used very went were ' +
    'what when whom will with your afar akin anew atop amid babe bale balk bard bask bawl blab ' +
    'blot bout bran bung cant chap chow chug clad clod crag crux curd daft dame dank deft dote ' +
    'drab duly dupe earl etch fawn fend fete flit fore fray fret gait gape garb gawk gent gill ' +
    'gist glib glum glut goof goon grub gull huff husk idly jeer jinx lass levy lisp loon lull ' +
    'lurk mama meek mite mope muck nape omen oust pang pant papa peep plod plop ploy prim prod ' +
    'puny punt putt rasp rile rind rook rump sham shoo shun silt slew slog slop snub spat spud ' +
    'spry stag sulk swab swat toil tops taps wits wail wily wisp woof yelp yule zany ' +
    'about above after again being below could doing every going might other ought shall since ' +
    'their there these those under until where which while whose would'
  ).split(' '),
);

interface Grade {
  n: number;
  steps: [number, number];
  /** Fewest letters that differ between the ends. */
  differ: number;
  /** Most steps a way through rarer words may save. */
  slack: number;
}
const LEVELS: Record<Strength, Grade[]> = {
  easy: [{ n: 3, steps: [3, 4], differ: 3, slack: 1 }],
  medium: [{ n: 4, steps: [4, 5], differ: 3, slack: 1 }],
  hard: [
    { n: 4, steps: [6, 7], differ: 4, slack: 1 },
    { n: 5, steps: [4, 6], differ: 3, slack: 1 },
  ],
};

function distances(from: string, most: number, all: boolean) {
  const dist = new Map([[from, 0]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const d = dist.get(queue[i])!;
    if (d >= most) continue;
    for (const x of words.near(queue[i], all)) {
      if (!dist.has(x)) {
        dist.set(x, d + 1);
        queue.push(x);
      }
    }
  }
  return dist;
}

const used = new Map<string, number>();
const fresh = (w: string) => !DULL.has(w) && (used.get(w) ?? 0) < 3;

function make(level: Strength, random: Random): string | null {
  const g = random.pick(LEVELS[level]);
  const from = random.pick(common(g.n));
  if (!fresh(from) || words.near(from).length < 2) return null;
  const want = random.int(g.steps[0], g.steps[1]);
  const dist = distances(from, want, false);
  const ends = [...dist].filter(
    ([w, d]) => d === want && fresh(w) && apart(from, w) >= g.differ && words.near(w).length >= 2,
  );
  if (!ends.length) return null;
  const [to] = random.pick(ends);
  const quick = distances(from, want - g.slack - 1, true);
  if (quick.has(to)) return null;
  // Walk back along one shortest way, favoring well-connected words.
  const path = [to];
  for (let d = want - 1; d > 0; d--) {
    const next = words.near(path[0]).filter((w) => dist.get(w) === d);
    const score = (w: string) => Math.min(words.near(w).length, 6) + random.int(0, 4);
    const ranked = next.map((w) => [score(w) - (DULL.has(w) ? 3 : 0), w] as const);
    ranked.sort((a, b) => b[0] - a[0]);
    path.unshift(ranked[0][1]);
  }
  path.unshift(from);
  for (const w of [from, to]) used.set(w, (used.get(w) ?? 0) + 1);
  return path.join(' ');
}

const same = (p: string) => {
  const l = p.split(' ');
  return [l[0], l[l.length - 1]].sort().join(' ');
};

await fill('word-ladder', { make, same });
