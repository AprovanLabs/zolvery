// Generates Word Fit grids. Grows a criss-cross of everyday words, favoring
// lengths already in use and words that cross more than once, then gives away
// one word and keeps grids with a single solution.
import { readFileSync } from 'node:fs';
import type { Random, Strength } from 'zolvery';
import { parse, solve } from '../../games/word-fit/fit';
import { fill } from './bank';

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
    'somehow whereas whether without whoever ' +
    'knife murder killer corpse coffin bullet pistol rifle weapon bomb gun blood bloody grave ' +
    'beer wine vodka whisky whiskey liquor rum gin cigar cigarette tobacco drug drugs ' +
    'aped erred harry mete furl impart mere meant grew rude rode ruled poured kill dead death died dying slave rape sexy naked drunk damn hell'
  ).split(' '),
);
const THREE =
  'ant ape ark arm art ash bag bat bay bed bee bow box bud bug bun bus cab cap car cat cog cow ' +
  'cub cup day den dew dog ear egg elk elm fan fig fin fir fox gem gum hat hay hen hut ice ink ' +
  'ivy jam jar jet jug key kit lab leg lid log map mat mop mud net nut oak oar owl pan paw pea ' +
  'peg pen pie pig pin pod pot rug sea sky sun tea tin toe top toy tub van web yak yam';

const lines = (f: string) => readFileSync(`games/${f}`, 'utf8').trim().split('\n');
const vivid = new Set<string>(THREE.split(' '));
for (const line of lines('word-search/themes.txt')) {
  for (const w of line.split(':')[1].trim().split(/\s+/)) vivid.add(w);
}
const plain = new Set<string>();
for (const line of lines('anagrams/sets.txt')) {
  for (const w of line.split(' '))
    if (w.length > 3 && !vivid.has(w) && !w.endsWith('s')) plain.add(w);
}
for (const line of lines('crossword/clues.txt')) {
  const w = line.split('=')[0];
  if (w.length > 3 && !vivid.has(w) && !w.endsWith('s') && !w.endsWith('ed')) plain.add(w);
}
const keep = (w: string) => /^[a-z]+$/.test(w) && !DULL.has(w);
const all = [...vivid].filter(keep).sort();
const more = [...plain].filter(keep).sort();

interface Grade {
  size: number;
  words: number;
  lengths: number[];
  /** Most words of any one length. */
  crowd: number;
}
const GRADES: Record<Strength, Grade> = {
  easy: { size: 7, words: 7, lengths: [3, 4, 5], crowd: 3 },
  medium: { size: 9, words: 10, lengths: [4, 5, 6], crowd: 4 },
  hard: { size: 10, words: 13, lengths: [4, 5, 6, 7], crowd: 5 },
};

const used = new Map<string, number>();

interface Laid {
  w: string;
  r: number;
  c: number;
  down: boolean;
}

function make(level: Strength, random: Random): string | null {
  const g = GRADES[level];
  const n = g.size;
  const grid: string[] = Array(n * n).fill('');
  const way: number[] = Array(n * n).fill(0);
  const at = (r: number, c: number) => (r < 0 || c < 0 || r >= n || c >= n ? '' : grid[r * n + c]);
  const fresh = (w: string) => g.lengths.includes(w.length);
  const deck = [
    ...random.shuffle(all.filter(fresh)).slice(0, 350),
    ...random.shuffle(more.filter(fresh)).slice(0, 150),
  ];
  const laid: Laid[] = [];
  const per = new Map<number, number>();

  const lay = (l: Laid) => {
    laid.push(l);
    per.set(l.w.length, (per.get(l.w.length) ?? 0) + 1);
    for (let k = 0; k < l.w.length; k++) {
      const i = (l.r + (l.down ? k : 0)) * n + l.c + (l.down ? 0 : k);
      grid[i] = l.w[k];
      way[i] |= l.down ? 2 : 1;
    }
  };
  const crossings = (w: string, r: number, c: number, down: boolean) => {
    const [dr, dc] = down ? [1, 0] : [0, 1];
    const er = r + dr * (w.length - 1);
    const ec = c + dc * (w.length - 1);
    if (r < 0 || c < 0 || er >= n || ec >= n) return 0;
    if (at(r - dr, c - dc) || at(er + dr, ec + dc)) return 0;
    let x = 0;
    for (let k = 0; k < w.length; k++) {
      const y = r + dr * k;
      const z = c + dc * k;
      const here = grid[y * n + z];
      if (here) {
        if (here !== w[k] || way[y * n + z] & (down ? 2 : 1)) return 0;
        x++;
      } else if (at(y + dc, z + dr) || at(y - dc, z - dr)) return 0;
    }
    return x;
  };

  const first = deck.find((w) => w.length >= g.lengths[1])!;
  lay({ w: first, r: random.int(1, n - 2), c: random.int(0, n - first.length), down: false });

  while (laid.length < g.words) {
    let best: Laid | null = null;
    let top = -1;
    const start = random.int(0, 300);
    for (let t = 0; t < 160; t++) {
      const w = deck[(start + t) % deck.length];
      const same = per.get(w.length) ?? 0;
      if (same >= g.crowd || laid.some((l) => l.w === w || l.w.includes(w) || w.includes(l.w))) {
        continue;
      }
      for (const l of laid) {
        for (let a = 0; a < l.w.length; a++) {
          for (let b = w.indexOf(l.w[a]); b >= 0; b = w.indexOf(l.w[a], b + 1)) {
            const r = l.down ? l.r + a : l.r - b;
            const c = l.down ? l.c - b : l.c + a;
            const x = crossings(w, r, c, !l.down);
            if (!x) continue;
            const score =
              x * 4 +
              same * 0.8 +
              (vivid.has(w) ? 1 : 0) -
              Math.min(3, (used.get(w) ?? 0) * 0.3) +
              random.next() * 2;
            if (score > top) {
              top = score;
              best = { w, r, c, down: !l.down };
            }
          }
        }
      }
      if (best && t > 60) break;
    }
    if (!best) return null;
    lay(best);
  }
  if ([...per.values()].filter((v) => v === 1).length > 1) return null;

  const cells = grid.flatMap((l, i) => (l ? [i] : []));
  const rs = cells.map((i) => Math.floor(i / n));
  const cs = cells.map((i) => i % n);
  const [r0, r1, c0, c1] = [Math.min(...rs), Math.max(...rs), Math.min(...cs), Math.max(...cs)];
  if (Math.min(r1 - r0, c1 - c0) < n - 3) return null;

  // Give away a word of a shared length that crosses others.
  const gift = random.pick(laid.filter((l) => per.get(l.w.length)! > 1));
  const rows: string[] = [];
  for (let r = r0; r <= r1; r++) {
    let row = '';
    for (let c = c0; c <= c1; c++) row += grid[r * n + c] || '.';
    rows.push(row);
  }
  const text = `${gift.w}: ${rows.join('/')}`;
  const p = parse(text);
  if (!solve(p.puzzle, p.given)) return null;
  for (const l of laid) used.set(l.w, (used.get(l.w) ?? 0) + 1);
  return text;
}

await fill('word-fit', { make, same: (p) => parse(p).puzzle.words.join(' ') });
