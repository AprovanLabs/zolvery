// Generates Gemcount boards. Plants common words, fills the gaps, and puts
// gems along a few of the words so that collecting them in few words pays.
import { readFileSync } from 'node:fs';
import type { Random, Strength } from 'zolvery';
import {
  boardOf,
  caught,
  dictionary,
  encode,
  find,
  type Path,
  SIZES,
  spell,
} from '../../games/gemcount/gems';
import { fill } from './bank';

const words = dictionary(readFileSync('games/gemcount/words.txt', 'utf8'));
const list = words.common;

// Fine to play, dull to build a puzzle around.
const DULL = new Set(
  (
    'also been both does done each else even ever from gave gone have here hers into just kept ' +
    'knew laid less many more most much must none once only onto ours over paid said same says ' +
    'seen sent some such take than that them then they this thus took upon used very went were ' +
    'what when whom will with your mama papa babe ' +
    'about above after again being below could doing every going might other ought shall since ' +
    'their there these those under until where which while whose would among ' +
    'across almost always anyone around became become before behalf behind cannot either ' +
    'enough having indeed itself nobody others rather should though toward unless within ' +
    'already another anybody because between besides however neither nothing someone ' +
    'somehow whereas whether without whoever'
  ).split(' '),
);

const byLength: Record<number, string[]> = {};
for (let n = 4; n <= 7; n++) byLength[n] = list.all(n).filter((w) => !DULL.has(w));

interface Grade {
  size: number;
  /** Words planted to fill the board. */
  plant: number[];
  /** For each word of the solution, its length and how many gems it collects. */
  plan: [number, number][];
  /** Fewest other words that collect each gem. */
  spare: number;
}

const LEVELS: Record<Strength, Grade[]> = {
  easy: [
    {
      size: SIZES[0],
      plant: [5, 4, 5, 4],
      plan: [
        [4, 2],
        [5, 2],
        [4, 2],
      ],
      spare: 5,
    },
    {
      size: SIZES[0],
      plant: [5, 5, 4, 4],
      plan: [
        [5, 2],
        [4, 2],
        [5, 2],
      ],
      spare: 4,
    },
  ],
  medium: [
    {
      size: SIZES[1],
      plant: [6, 5, 5, 4, 5],
      plan: [
        [6, 2],
        [5, 2],
        [4, 2],
        [5, 2],
      ],
      spare: 3,
    },
    {
      size: SIZES[1],
      plant: [6, 5, 6, 4, 5],
      plan: [
        [5, 3],
        [6, 2],
        [4, 2],
      ],
      spare: 3,
    },
    {
      size: SIZES[1],
      plant: [5, 6, 4, 6, 5],
      plan: [
        [6, 3],
        [4, 2],
        [5, 2],
      ],
      spare: 3,
    },
  ],
  hard: [
    {
      size: SIZES[2],
      plant: [7, 6, 6, 5, 5, 6],
      plan: [
        [7, 2],
        [6, 2],
        [5, 2],
        [6, 2],
        [5, 2],
      ],
      spare: 1,
    },
    {
      size: SIZES[2],
      plant: [7, 6, 5, 6, 7, 5],
      plan: [
        [7, 3],
        [6, 2],
        [5, 2],
        [6, 2],
      ],
      spare: 1,
    },
  ],
};

const FILL = 'eeeeaaaaiiiooonnnrrrtttlllsssddccuuggmmpphhbfwy';
const VOWELS = 'aeiou';

/** Lays `word` along touching cells that are free or already match. */
function lay(cells: string[], near: number[][], word: string, random: Random): Path | null {
  const starts = random
    .shuffle(cells.map((_, i) => i))
    .filter((i) => !cells[i] || cells[i] === word[0]);
  let best: Path | null = null;
  let most = -1;
  let left = 300;
  const path: Path = [];
  const go = (i: number, shared: number) => {
    if (--left < 0) return;
    const c = cells[i];
    if ((c && c !== word[path.length]) || path.includes(i)) return;
    path.push(i);
    const s = shared + (c ? 1 : 0);
    if (path.length === word.length) {
      // A little overlap ties the board together.
      const v = (s === 1 || s === 2 ? 3 : s === 0 ? 2 : 0) + random.next() * 2;
      if (s < word.length - 1 && v > most) {
        most = v;
        best = path.slice();
      }
    } else for (const j of random.shuffle(near[i])) go(j, s);
    path.pop();
  };
  for (const i of starts.slice(0, 8)) go(i, 0);
  return best;
}

const used = new Map<string, number>();
const fresh = (w: string) => (used.get(w) ?? 0) < 3;

/** The fewest masks that cover `full`, or `cap + 1`. */
function fewest(masks: number[], full: number, cap: number) {
  const top = [...new Set(masks)].filter((a, _, all) => !all.some((b) => b !== a && (a & b) === a));
  let seen = new Set([0]);
  const all = new Set([0]);
  for (let d = 1; d <= cap; d++) {
    const next = new Set<number>();
    for (const s of seen)
      for (const m of top) {
        const t = s | m;
        if (t === full) return d;
        if (!all.has(t)) {
          all.add(t);
          next.add(t);
        }
      }
    seen = next;
  }
  return cap + 1;
}

function make(level: Strength, random: Random): string | null {
  const g = random.pick(LEVELS[level]);
  const b = boardOf(g.size)!;
  const cells = new Array<string>(g.size).fill('');
  for (const n of g.plant) {
    for (let t = 0; t < 12; t++) {
      const w = random.pick(byLength[n]);
      if (!fresh(w)) continue;
      const p = lay(cells, b.near, w, random);
      if (!p) continue;
      p.forEach((i, k) => {
        cells[i] = w[k];
      });
      break;
    }
  }
  for (let i = 0; i < g.size; i++) {
    if (cells[i]) continue;
    const around = b.near[i].map((j) => cells[j]).filter(Boolean);
    const vowels = around.filter((c) => VOWELS.includes(c)).length;
    const pool = vowels === 0 ? 'aaeeio' : vowels > around.length / 2 ? 'nnrrttllssdcm' : FILL;
    cells[i] = pool[random.int(0, pool.length - 1)];
  }
  const letters = cells.join('');
  const vowels = [...letters].filter((c) => VOWELS.includes(c)).length / g.size;
  if (vowels < 0.3 || vowels > 0.5) return null;
  const tally: Record<string, number> = {};
  for (const c of letters) {
    tally[c] = (tally[c] ?? 0) + 1;
    if (tally[c] > (VOWELS.includes(c) ? 4 : 3)) return null;
  }

  // Every common word on the board, one length at a time.
  const found: { path: Path; word: string }[] = [];
  const lengths = [...new Set(g.plan.map(([n]) => n))];
  for (const n of lengths) {
    find(list, letters, String(n).repeat(g.size), (path, word) => found.push({ path, word }));
  }
  const through = new Map<string, Set<string>>();
  for (const f of found)
    for (const i of f.path) {
      const key = `${i}:${f.word.length}`;
      let set = through.get(key);
      if (!set) {
        set = new Set();
        through.set(key, set);
      }
      set.add(f.word);
    }
  const options = (i: number, n: number) => through.get(`${i}:${n}`)?.size ?? 0;

  const gems = new Array<string>(g.size).fill('.');
  const chosen: Path[] = [];
  for (const [n, k] of g.plan) {
    const spare = n >= 6 ? Math.max(1, g.spare - 1) : g.spare;
    const fits = found.filter(
      (f) => f.word.length === n && !DULL.has(f.word) && fresh(f.word) && !chosen.includes(f.path),
    );
    let placed = false;
    for (const f of random.shuffle(fits).slice(0, 30)) {
      const spots = random.shuffle(f.path).filter((i) => gems[i] === '.' && options(i, n) > spare);
      if (spots.length < k) continue;
      // Spread gems along the word.
      spots.sort((x, y) => f.path.indexOf(x) - f.path.indexOf(y));
      const pick =
        k === 1
          ? [random.pick(spots)]
          : Array.from(
              { length: k },
              (_, j) => spots[Math.round((j * (spots.length - 1)) / (k - 1))],
            );
      for (const i of pick) gems[i] = String(n);
      chosen.push(f.path);
      placed = true;
      break;
    }
    if (!placed) return null;
  }
  const text = gems.join('');
  const bit = new Map<number, number>();
  gems.forEach((c, i) => {
    if (c !== '.') bit.set(i, 1 << bit.size);
  });
  const masks: number[] = [];
  for (const f of found) {
    let m = 0;
    for (const i of caught(text, f.path)) m |= bit.get(i)!;
    if (m) masks.push(m);
  }
  const full = (1 << bit.size) - 1;
  if (fewest(masks, full, g.plan.length) !== g.plan.length) return null;
  // A player taking any word that helps should need clearly more than par.
  let casual = 0;
  for (let t = 0; t < 20; t++) {
    let got = 0;
    while (got !== full) {
      got |= random.pick(masks.filter((m) => m & ~got));
      casual++;
    }
  }
  if (casual / 20 < g.plan.length * 1.35) return null;
  for (const p of chosen) {
    const w = spell(letters, p);
    used.set(w, (used.get(w) ?? 0) + 1);
  }
  return [letters, text, ...chosen.map(encode)].join(' ');
}

await fill('gemcount', { make, same: (p) => p.split(' ')[0] });
