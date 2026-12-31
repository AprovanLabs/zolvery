// Generates Codeword grids. Builds a symmetric lattice, fills it with everyday
// words, and picks starter letters from which a solver can work steadily to
// the end. Keeps only grids with a single solution.
import { readFileSync } from 'node:fs';
import type { Random, Strength } from 'zolvery';
import { encode, type Slot, slotsOf } from '../../games/codeword/code';
import { fill } from './bank';

// Words

const file = (path: string) => readFileSync(path, 'utf8');
const lines = (f: string) => file(`games/${f}`).trim().split('\n');
const list = (t: string) => t.trim().split(/\s+/);
const packed = (line: string, n: number) => line.match(new RegExp(`.{${n}}`, 'g')) ?? [];

// Exclusions shared with the Word Fit generator.
const DULL = new Set(
  list(`also been both does done each else even ever from gave gone have here hers into just kept
  knew laid less many more most much must none once only onto ours over paid said same says
  seen sent some such take than that them then they this thus took upon used very went were
  what when whom will with your mama papa babe
  about above after again being below could doing every going might other ought shall since
  their there these those under until where which while whose would among
  across almost always anyone around became become before behalf behind cannot either
  enough having indeed itself nobody others rather should though toward unless within
  already another anybody because between besides however neither nothing someone
  somehow whereas whether without whoever
  knife murder killer corpse coffin bullet pistol rifle weapon bomb gun blood bloody grave
  beer wine vodka whisky whiskey liquor rum gin cigar cigarette tobacco drug drugs
  aped erred harry mete furl impart mere meant grew rude rode ruled poured kill dead death died
  dying slave rape sexy naked drunk damn hell`),
);
// Word Fit's three-letter words, and a few more everyday ones.
const THREE = list(`ant ape ark arm art ash bag bat bay bed bee bow box bud bug bun bus cab cap
  car cat cog cow cub cup day den dew dog ear egg elk elm fan fig fin fir fox gem gum hat hay hen
  hut ice ink ivy jam jar jet jug key kit lab leg lid log map mat mop mud net nut oak oar owl pan
  paw pea peg pen pie pig pin pod pot rug sea sky sun tea tin toe top toy tub van web yak yam
  zoo ace add age air ask bib big boy buy cry cut dig dot dry eat end fly fun fur gym hop
  hot hug icy job joy kid lap low mix nap new nod oil pad pal pet pop pup ray rib rod
  sew sit ski tag tie wag wax wig win zip`);
const DROP = new Set(
  list(
    file('scripts/puzzles/codeword-words.txt')
      .split('\n')
      .filter((l) => !l.startsWith('#'))
      .join(' '),
  ),
);

const vivid = new Set<string>(THREE);
for (const line of lines('word-search/themes.txt')) {
  for (const w of list(line.split(':')[1])) vivid.add(w);
}
const plain = new Set<string>();
const wider = new Set<string>([...vivid, ...DULL, ...DROP]);
for (const line of lines('anagrams/sets.txt')) {
  for (const w of line.split(' ')) {
    wider.add(w);
    if (w.length > 3 && !w.endsWith('s')) plain.add(w);
  }
}
for (const line of lines('crossword/clues.txt')) {
  const w = line.split('=')[0];
  wider.add(w);
  if (w.length > 3 && !w.endsWith('s')) plain.add(w);
}
// Other familiar words a solver might try, so no grid has a second fair answer.
lines('word-ladder/words.txt')
  .slice(0, 3)
  .forEach((line, k) => {
    for (const w of packed(line, k + 3)) wider.add(w);
  });
for (const w of list(file('games/lettered/answers.txt'))) wider.add(w);

// Words that end in -ed without being past tenses.
const ROOTED = new Set(list('feed need reed seed sled shed weed hundred'));
const inflected = (w: string) => w.endsWith('ed') && !ROOTED.has(w);
// Plurals and other -s forms make dull fill.
const ESS = new Set(
  list(
    'bus cactus canvas chorus cosmos iris jeans lens mantis moss nervous oasis oats octopus pliers stairs thermos walrus',
  ),
);
const plural = (w: string) => w.endsWith('s') && !w.endsWith('ss') && !ESS.has(w);
const keep = (w: string) => /^[a-z]{3,7}$/.test(w) && !DULL.has(w) && !DROP.has(w) && !plural(w);

const WORDS = [...new Set([...vivid, ...[...plain].filter((w) => !inflected(w))])]
  .filter(keep)
  .sort();
const KNOWN = [...new Set([...wider, ...WORDS])].filter((w) => /^[a-z]{3,7}$/.test(w)).sort();

// Difficulty

interface Grade {
  rows: number;
  cols: number;
  words: [number, number];
  lengths: [number, number];
  /** Least share of squares in use. */
  dense: number;
  /** Most share of words with a single crossing. */
  loose: number;
  /** Most three-letter words in a grid. */
  short: number;
  letters: [number, number];
  starters: number;
  /** Most words that may fit the best opening at any step. */
  choices: number;
  /** Most steps where more than one word fits. */
  guesses: number;
  /** Least share of a word known before it is filled. */
  share: number;
  /** Range for the average number of choices over the steps. */
  effort: [number, number];
}
const GRADES: Record<Strength, Grade> = {
  easy: {
    rows: 7,
    cols: 7,
    words: [6, 8],
    lengths: [3, 5],
    dense: 0.45,
    loose: 0.5,
    short: 3,
    letters: [9, 13],
    starters: 4,
    choices: 2,
    guesses: 1,
    share: 0.5,
    effort: [1, 1.2],
  },
  medium: {
    rows: 8,
    cols: 8,
    words: [9, 11],
    lengths: [3, 6],
    dense: 0.52,
    loose: 0.34,
    short: 2,
    letters: [12, 17],
    starters: 3,
    choices: 3,
    guesses: 3,
    share: 0.4,
    effort: [1.1, 1.6],
  },
  hard: {
    rows: 9,
    cols: 9,
    words: [12, 14],
    lengths: [4, 7],
    dense: 0.55,
    loose: 0.3,
    short: 0,
    letters: [15, 21],
    starters: 2,
    choices: 5,
    guesses: 6,
    share: 0.3,
    effort: [1.4, 2.4],
  },
};

// Layouts

/** Grows a lattice of crossing words, each with a twin turned halfway round. */
function layout(g: Grade, random: Random): { on: number[]; slots: Slot[] } | null {
  const { rows, cols } = g;
  const size = rows * cols;
  // 1 across, 2 down.
  const way: number[] = Array(size).fill(0);
  const runs: number[][] = [];
  const inside = (r: number, c: number) => r >= 0 && c >= 0 && r < rows && c < cols;
  const at = (r: number, c: number) => (inside(r, c) ? way[r * cols + c] : 0);

  const crossings = (r: number, c: number, n: number, down: boolean) => {
    const dr = down ? 1 : 0;
    const dc = 1 - dr;
    if (!inside(r, c) || !inside(r + dr * (n - 1), c + dc * (n - 1))) return -1;
    if (at(r - dr, c - dc) || at(r + dr * n, c + dc * n)) return -1;
    let x = 0;
    for (let k = 0; k < n; k++) {
      const y = r + dr * k;
      const z = c + dc * k;
      const here = at(y, z);
      if (here) {
        if (here & (down ? 2 : 1)) return -1;
        x++;
      } else if (at(y + dc, z + dr) || at(y - dc, z - dr)) return -1;
    }
    return x;
  };
  const lay = (r: number, c: number, n: number, down: boolean) => {
    const cells = Array.from({ length: n }, (_, k) =>
      down ? (r + k) * cols + c : r * cols + c + k,
    );
    for (const i of cells) way[i] |= down ? 2 : 1;
    runs.push(cells);
  };
  const twin = (r: number, c: number, n: number, down: boolean): [number, number] =>
    down ? [rows - r - n, cols - 1 - c] : [rows - 1 - r, cols - c - n];
  /** Lays a word and its twin, or undoes both and returns -1. */
  const pair = (r: number, c: number, n: number, down: boolean, dry: boolean) => {
    const [y, z] = twin(r, c, n, down);
    const saved = way.slice();
    const had = runs.length;
    let x = crossings(r, c, n, down);
    if (x < 0) return -1;
    lay(r, c, n, down);
    if (y !== r || z !== c) {
      const t = crossings(y, z, n, down);
      if (t < 0) x = -1;
      else {
        lay(y, z, n, down);
        x += t;
      }
    }
    if (dry || x < 0) {
      for (let i = 0; i < size; i++) way[i] = saved[i];
      runs.length = had;
    }
    return x;
  };

  const want = random.int(g.words[0], g.words[1]);
  const first = random.int(Math.max(4, g.lengths[1] - 1), g.lengths[1]);
  // The twin may land too close, so try again.
  let laid = -1;
  while (laid < 0) {
    laid = pair(random.int(0, (rows >> 1) - 1), random.int(0, cols - first), first, false, false);
  }
  let shorts = 0;
  while (runs.length < want) {
    let best: [number, number, number, boolean] | null = null;
    let top = -1;
    for (let t = 0; t < 150; t++) {
      const n = random.int(g.lengths[0], g.lengths[1]);
      if (n === 3 && shorts + 2 > g.short) continue;
      const host = random.pick(runs);
      const down = host[1] - host[0] === 1;
      const i = random.pick(host);
      const k = random.int(0, n - 1);
      const r = Math.floor(i / cols) - (down ? k : 0);
      const c = (i % cols) - (down ? 0 : k);
      const x = pair(r, c, n, down, true);
      if (x < 1) continue;
      // Prefer words crossed near both ends over long loose tails.
      let lead = 0;
      let tail = 0;
      const hit = (j: number) => way[(r + (down ? j : 0)) * cols + c + (down ? 0 : j)] > 0;
      while (lead < n && !hit(lead)) lead++;
      while (tail < n && !hit(n - 1 - tail)) tail++;
      const score = x * 2 + n * 0.5 - (lead + tail) * 0.8 + random.next() * 3 - (n === 3 ? 1.5 : 0);
      if (score > top) [best, top] = [[r, c, n, down], score];
    }
    if (!best) break;
    pair(...best, false);
    if (best[2] === 3) shorts += 2;
  }
  if (runs.length < g.words[0] || runs.length > g.words[1]) return null;
  const on = way.map((w) => (w ? 1 : 0));
  // The top row and left column are used, and all squares connect.
  if (!on.slice(0, cols).some(Boolean) || !on.some((v, i) => v && i % cols === 0)) return null;
  const seen = new Set([on.indexOf(1)]);
  for (const i of seen) {
    const c = i % cols;
    for (const j of [i - cols, i + cols, c ? i - 1 : -1, c < cols - 1 ? i + 1 : -1]) {
      if (on[j]) seen.add(j);
    }
  }
  if (seen.size !== on.filter(Boolean).length || seen.size < size * g.dense) return null;
  const slots = slotsOf({ rows, cols, code: on });
  // No long loose tails, and most words cross twice or more.
  for (const s of slots) {
    const xs = s.cells.flatMap((i, j) => (way[i] === 3 ? [j] : []));
    if (xs[0] > 2 || s.cells.length - 1 - xs[xs.length - 1] > 2) return null;
  }
  const loose = slots.filter((s) => s.cells.filter((i) => way[i] === 3).length < 2).length;
  if (loose > slots.length * g.loose) return null;
  return { on, slots };
}

// Filling

const byLength = (words: string[]) => {
  const out: string[][] = Array.from({ length: 8 }, () => []);
  for (const w of words) out[w.length].push(w);
  return out;
};
const FILL = byLength(WORDS);
const used = new Map<string, number>();

function stock(slots: Slot[], size: number, g: Grade, random: Random): string[] | null {
  const grid: string[] = Array(size).fill('');
  const cost = new Map<string, number>();
  const deck = FILL.map((words) => {
    for (const w of words) {
      cost.set(w, random.next() * 3 + (used.get(w) ?? 0) * 1.2 - (vivid.has(w) ? 1.2 : 0));
    }
    return words
      .filter((w) => (used.get(w) ?? 0) < (w.length === 3 ? 16 : 10))
      .sort((a, b) => cost.get(a)! - cost.get(b)!);
  });
  const placed: (string | null)[] = slots.map(() => null);
  const taken: string[] = [];
  const counts = new Map<string, number>();
  let nodes = 0;

  const options = (k: number, most: number) => {
    const cells = slots[k].cells;
    const out: string[] = [];
    for (const w of deck[cells.length]) {
      let ok = true;
      for (let i = 0; i < cells.length && ok; i++) {
        const h = grid[cells[i]];
        if (h && h !== w[i]) ok = false;
      }
      if (
        !ok ||
        taken.some((t) => t.includes(w) || w.includes(t) || t.slice(0, 4) === w.slice(0, 4))
      )
        continue;
      out.push(w);
      if (out.length >= most) break;
    }
    return out;
  };
  const put = (k: number, w: string | null) => {
    const cells = slots[k].cells;
    if (w) {
      placed[k] = w;
      taken.push(w);
      cells.forEach((i, n) => {
        if (!grid[i]) counts.set(w[n], (counts.get(w[n]) ?? 0) + 1);
        grid[i] = w[n];
      });
    } else {
      const old = placed[k]!;
      placed[k] = null;
      taken.pop();
      cells.forEach((i, n) => {
        if (slots.some((s, j) => placed[j] && s.cells.includes(i))) return;
        grid[i] = '';
        const left = counts.get(old[n])! - 1;
        if (left) counts.set(old[n], left);
        else counts.delete(old[n]);
      });
    }
  };
  const go = (depth: number): boolean => {
    if (depth === slots.length) return counts.size >= g.letters[0];
    let k = -1;
    let best: string[] = [];
    for (let j = 0; j < slots.length; j++) {
      if (placed[j]) continue;
      const o = options(j, k < 0 ? 60 : best.length);
      if (!o.length) return false;
      if (k < 0 || o.length < best.length) [k, best] = [j, o];
    }
    for (const w of best.slice(0, 6)) {
      if (++nodes > 400) return false;
      put(k, w);
      if (counts.size <= g.letters[1] && go(depth + 1)) return true;
      put(k, null);
    }
    return false;
  };
  return go(0) ? (placed as string[]) : null;
}

// Solving

interface Entry {
  w: string;
  l: number[];
}
const shapeOf = (l: readonly number[]) => l.map((v) => l.indexOf(v)).join();
function index(words: string[]) {
  const out = new Map<string, Entry[]>();
  for (const w of words) {
    const l = [...w].map((c) => c.charCodeAt(0) - 97);
    const key = shapeOf(l);
    const group = out.get(key);
    if (group) group.push({ w, l });
    else out.set(key, [{ w, l }]);
  }
  return out;
}
const COMMON = index(WORDS);
const ALL = index(KNOWN);

class Solver {
  to = new Int8Array(26).fill(-1);
  from = new Int8Array(26).fill(-1);
  pool: Entry[][];
  constructor(
    public slots: number[][],
    dict: Map<string, Entry[]>,
    given: [number, number][],
  ) {
    this.pool = slots.map((s) => dict.get(shapeOf(s)) ?? []);
    for (const [k, v] of given) this.set(k, v);
  }
  set(k: number, v: number) {
    this.to[k] = v;
    this.from[v] = k;
  }
  fits(k: number, e: Entry) {
    const s = this.slots[k];
    for (let i = 0; i < s.length; i++) {
      const v = this.to[s[i]];
      if (v >= 0 ? v !== e.l[i] : this.from[e.l[i]] >= 0) return false;
    }
    return true;
  }
  done(k: number) {
    return this.slots[k].every((c) => this.to[c] >= 0);
  }
  options(k: number, most = 1e9) {
    const out: Entry[] = [];
    for (const e of this.pool[k]) {
      if (this.fits(k, e)) {
        out.push(e);
        if (out.length >= most) break;
      }
    }
    return out;
  }
  play(k: number, e: Entry) {
    const added: number[] = [];
    this.slots[k].forEach((c, i) => {
      if (this.to[c] < 0) {
        this.set(c, e.l[i]);
        added.push(c);
      }
    });
    return added;
  }
  undo(added: number[]) {
    for (const c of added) {
      this.from[this.to[c]] = -1;
      this.to[c] = -1;
    }
  }
  /** Counts solutions up to 2. Running out of budget counts as 2. */
  count(budget = { n: 3000 }): number {
    let k = -1;
    let best: Entry[] = [];
    for (let j = 0; j < this.slots.length; j++) {
      if (this.done(j)) {
        if (!this.options(j, 1).length) return 0;
        continue;
      }
      const o = this.options(j, k < 0 ? 1e9 : best.length);
      if (!o.length) return 0;
      if (k < 0 || o.length < best.length) [k, best] = [j, o];
    }
    if (k < 0) return 1;
    let found = 0;
    for (const e of best) {
      if (--budget.n < 0) return 2;
      const added = this.play(k, e);
      found += this.count(budget);
      this.undo(added);
      if (found >= 2) return 2;
    }
    return found;
  }
}

/**
 * Works forward from the starters one word at a time, always taking the word
 * with the fewest choices. Returns the average number of choices, or null
 * when progress stalls.
 */
function flow(s: Solver, answer: Entry[], g: Grade): number | null {
  let total = 0;
  let steps = 0;
  let guesses = 0;
  for (;;) {
    let k = -1;
    let best: Entry[] = [];
    let share = 0;
    let open = false;
    for (let j = 0; j < s.slots.length; j++) {
      if (s.done(j)) continue;
      open = true;
      const slot = s.slots[j];
      const known = slot.filter((c) => s.to[c] >= 0).length / slot.length;
      if (known < g.share) continue;
      const o = s.options(j, 13);
      if (o.length > 12) continue;
      if (k < 0 || o.length < best.length || (o.length === best.length && known > share)) {
        [k, best, share] = [j, o, known];
      }
    }
    if (!open) return steps ? total / steps : null;
    if (k < 0) return null;
    // A solver tries each choice and drops those that leave another word impossible.
    let left = best.length;
    if (left > 1) {
      left = best.filter((e) => {
        const added = s.play(k, e);
        const ok = s.slots.every((_, j) => j === k || s.options(j, 1).length > 0);
        s.undo(added);
        return ok;
      }).length;
      // Weighing many choices is work even when one survives.
      if (best.length > g.choices * 2) return null;
      left = Math.max(left, Math.ceil(best.length / 2));
    }
    if (left > g.choices) return null;
    if (left > 1 && ++guesses > g.guesses) return null;
    total += left;
    steps++;
    s.play(k, answer[k]);
  }
}

function make(level: Strength, random: Random): string | null {
  const g = GRADES[level];
  const plan = layout(g, random);
  if (!plan) return null;
  const { rows, cols } = g;
  const words = stock(plan.slots, rows * cols, g, random);
  if (!words) return null;

  const grid: string[] = Array(rows * cols).fill('.');
  plan.slots.forEach((s, k) => {
    s.cells.forEach((i, n) => {
      grid[i] = words[k][n];
    });
  });
  const answer = words.map((w) => ({ w, l: [...w].map((c) => c.charCodeAt(0) - 97) }));
  const slots = answer.map((e) => e.l);
  const freq = new Map<number, number>();
  for (const c of grid) {
    if (c !== '.') freq.set(c.charCodeAt(0) - 97, (freq.get(c.charCodeAt(0) - 97) ?? 0) + 1);
  }
  // Starters are letters that turn up more than once.
  const often = [...freq.keys()].filter((v) => freq.get(v)! > 1).sort((a, b) => a - b);
  if (often.length < g.starters) return null;
  const filled = grid.filter((c) => c !== '.').length;

  let pick: number[] | null = null;
  let top = Infinity;
  const tried = new Set<string>();
  const aim = (g.effort[0] + g.effort[1]) / 2;
  for (let t = 0; t < 60; t++) {
    const set = random
      .shuffle(often)
      .slice(0, g.starters)
      .sort((a, b) => a - b);
    const key = set.join();
    if (tried.has(key)) continue;
    tried.add(key);
    // No word comes free, and the starters show a fair part of the grid.
    if (slots.some((s) => s.every((c) => set.includes(c)))) continue;
    const shown = set.reduce((n, v) => n + freq.get(v)!, 0) / filled;
    if (shown > (level === 'easy' ? 0.5 : level === 'medium' ? 0.4 : 0.32)) continue;
    const given = set.map((v): [number, number] => [v, v]);
    const effort = flow(new Solver(slots, COMMON, given), answer, g);
    if (effort === null || effort < g.effort[0] || effort > g.effort[1]) continue;
    const off = Math.abs(effort - aim) + shown * 0.5;
    if (off >= top) continue;
    if (new Solver(slots, COMMON, given).count() !== 1) continue;
    if (new Solver(slots, ALL, given).count() !== 1) continue;
    [pick, top] = [set, off];
  }
  if (!pick) return null;
  for (const w of words) used.set(w, (used.get(w) ?? 0) + 1);
  const out = grid.map((c) => (pick.includes(c.charCodeAt(0) - 97) ? c.toUpperCase() : c));
  const text = Array.from({ length: rows }, (_, r) =>
    out.slice(r * cols, r * cols + cols).join(''),
  ).join('/');
  encode(text);
  return text;
}

await fill('codeword', {
  make,
  same: (p) => {
    const { puzzle, solution } = encode(p);
    return slotsOf(puzzle)
      .map((s) =>
        s.cells.map((i) => String.fromCharCode(96 + solution[puzzle.code[i] - 1])).join(''),
      )
      .sort()
      .join(' ');
  },
});
