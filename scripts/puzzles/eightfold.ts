// Generates Eightfold puzzles. Finds every square of eight different common
// words, then adds decoys that tempt the player down a wrong path.
import { readFileSync } from 'node:fs';
import { onlySolution, type Random, type Strength, wordList } from 'zolvery';
import {
  across,
  fitting,
  LINES,
  SIZE,
  type Square,
  search,
  spell,
} from '../../games/eightfold/square';
import { fill } from './bank';

const set = (text: string) => new Set(text.trim().split(/\s+/));

// Dull, rare, or grim words left out.
const DROP = set(`
adds afar ahoy akin alas also amid anew aria awed awry babe bale balk bard bawl been beta blab
blot both bout bran bray buff bust chap chow chug chum cite clod coax coup crag crux curd curt
czar daft dame dank deem does dote drab dude duel duke duly dupe each earl eats eddy else eras
ewes fawn fend fete feud flit flux fool ford fore foul fowl fray fret from fury gait gape garb
gave gawk gent gets gild gill gist glen glib glum goes goof goon grub guru hack hang have heed
huff hulk hunk idly inns into ions jeer jinx just keel laud levy liar lisp lobe loll loon loot
lord lore lull lurk lute lyre malt mama mere mite moan moor mope muse musk must nape newt norm
oboe odes odor omen ones onto oral ores oust pang pant papa peat peep pert plod ploy polo prey
prim prod punk puny rage raid rash rasp rear riot rite rook rote runs said sane sash says scar
sear sees sewn sham shoo shot shun silt slap slat slop snub some sore sown spat spit spud stun
such sulk swab swat teak teem tens than that them then they this thus tome tuft twos upon urns
used uses vane very wail wane weep went wept were what when whir whoa whom will wily with wits
woof yelp yoke
`);
// Familiar words and plurals added, each checked against a wider list.
const ADD = set(`
aims aloe aqua arcs arts atop bags beds beep bets bids bogs bows buds bugs buns cabs cans caps
cars cats cola cots cubs cues cups cuts dams dens dewy digs dips dorm dots dyed feta fins firs
fits flan flax fled furs gaps gems gums hats hems hens hits hues hula huts inks jams jars jets
jogs jugs kale keys kits labs laps laws legs lick lids limo limp lips logs lynx mayo mini monk
mops mugs naps nets nods oils oink onyx owes pals pans paws pies pigs pita pods pore prep pups
rags rams rats rays ribs riff rigs rims rips rods rows rubs rugs rune saws sews slaw sons suds
sumo sums suns tabs tags tarp teal teas teen tied tins tofu tons tore tows toys tram tubs tugs
tutu typo vans vial webs wigs wins wove zips
`);
// Fine inside a square, weak as the word that opens it.
const PLAIN = set(`
able aged asks atop away blew came come done drew even ever fits fled flew give gone grew have
held here kept knew laid less like made many more most much near need next okay once only ouch
over owes paid rode same seem seen sent slid sold sped spun such sung sunk sure swam take taut
told took tore user want woke wore
`);
// Plurals and other -s forms rarely make a good opening.
const plain = (w: string) =>
  PLAIN.has(w) || (w[3] === 's' && !'su'.includes(w[2]) && w !== 'lens' && w !== 'news');

const file = (path: string) => readFileSync(`games/${path}`, 'utf8');
const wide = wordList(file('anagrams/words.txt'), 3);
for (const w of ADD) if (!wide.has(w)) throw new Error(`${w} is not in the word list`);
const WORDS = [
  ...new Set([
    ...wordList(file('word-ladder/words.txt'), 3).all(SIZE),
    ...file('crossword/clues.txt')
      .split('\n')
      .map((l) => l.split('=')[0])
      .filter((w) => /^[a-z]{4}$/.test(w)),
    ...ADD,
  ]),
]
  .filter((w) => !DROP.has(w))
  .sort();

const starts = new Map<string, string[]>();
for (const w of WORDS) {
  for (let k = 1; k <= SIZE; k++) {
    const p = w.slice(0, k);
    const list = starts.get(p);
    if (list) list.push(w);
    else starts.set(p, [w]);
  }
}

/** Every square, as four rows then four columns, in one orientation. */
function squares(): string[][] {
  const out: string[][] = [];
  const rows: string[] = [];
  const go = (cols: string[]) => {
    const k = rows.length;
    if (k === SIZE) {
      const all = [...rows, ...cols];
      if (rows[1] < cols[1] && new Set(all).size === LINES) out.push(all);
      return;
    }
    let tight = starts.get(cols[0])!;
    let at = 0;
    for (let c = 1; c < SIZE; c++) {
      const l = starts.get(cols[c])!;
      if (l.length < tight.length) {
        tight = l;
        at = c;
      }
    }
    const ok = new Set(tight.map((w) => w[k]));
    for (const w of WORDS) {
      if (!ok.has(w[at]) || rows.includes(w)) continue;
      const next = cols.map((p, c) => p + w[c]);
      if (next.every((p) => starts.has(p))) {
        rows.push(w);
        go(next);
        rows.pop();
      }
    }
  };
  for (const w of WORDS) {
    if ([...w].every((c) => starts.has(c))) {
      rows.push(w);
      go([...w]);
      rows.pop();
    }
  }
  return out;
}

interface Grade {
  words: number;
  given: number;
  /** Longest chain of decoys built to support one another. */
  chain: number;
  /** Most decoys borrowed from another square with the same opening. */
  kin: number;
  /** How many wrong words fit across the opening at the start. */
  tempt: [number, number];
  /** How far wrong paths lead in all. */
  work: [number, number];
}
const GRADES: Record<Strength, Grade> = {
  easy: { words: 12, given: 2, chain: 2, kin: 0, tempt: [2, 8], work: [0, 2] },
  medium: { words: 12, given: 1, chain: 4, kin: 3, tempt: [3, 9], work: [3, 12] },
  hard: { words: 16, given: 1, chain: 6, kin: 5, tempt: [5, 16], work: [10, 80] },
};

const K = [0, 1, 2, 3];
const flip = (l: string[]) => [...l.slice(SIZE), ...l.slice(0, SIZE)];
const ALL = squares();
const BY_PLACE = new Map<string, string[][]>();
for (const sq of ALL) {
  for (const l of [sq, flip(sq)]) {
    l.forEach((w, i) => {
      const list = BY_PLACE.get(`${i}${w}`);
      if (list) list.push(l);
      else BY_PLACE.set(`${i}${w}`, [l]);
    });
  }
}

/**
 * Counts the wrong words that fit at the start and adds up how many further
 * words can follow each, within a capped search.
 */
function traps(s: Square, truth: number[]) {
  const cells = s.given.slice();
  const start = cells.filter(Boolean).length;
  const depth = (left: { n: number }): number => {
    let best = -1;
    let list: number[] = [];
    const filled = cells.filter(Boolean).length;
    for (let i = 0; i < LINES; i++) {
      if (cells[i]) continue;
      const f = fitting(s, cells, i);
      if (!f.length) return filled;
      if (best < 0 || f.length < list.length) {
        best = i;
        list = f;
      }
    }
    if (best < 0 || --left.n < 0) return filled;
    let most = filled;
    for (const v of list) {
      cells[best] = v;
      most = Math.max(most, depth(left));
      cells[best] = 0;
    }
    return most;
  };
  let tempt = 0;
  let work = 0;
  for (let i = 0; i < LINES; i++) {
    if (cells[i] || !K.some((k) => cells[across(i, k)])) continue;
    for (const v of fitting(s, cells, i)) {
      if (v === truth[i]) continue;
      tempt++;
      cells[i] = v;
      work += depth({ n: 60 }) - start - 1;
      cells[i] = 0;
    }
  }
  return { tempt, work };
}

/** Grows chains of wrong words that fit the opening and one another. */
function decoys(lines: string[], fixed: number[], g: Grade, random: Random): string[] {
  const want = g.words - LINES;
  const out = new Set<string>();
  const truth = new Set(lines);
  // Words of another square that opens the same way make the longest false trail.
  const at = fixed[0];
  const kin = g.kin ? (BY_PLACE.get(`${at}${lines[at]}`) ?? []) : [];
  const trails = kin.map((o) => o.filter((w) => !truth.has(w))).filter((o) => o.length >= 3);
  if (trails.length) {
    // One word short of the whole square, so only the true one is complete.
    const trail = random.shuffle(random.pick(trails));
    for (const w of trail.slice(0, Math.min(trail.length - 1, g.kin))) out.add(w);
  }
  const order = random.shuffle(WORDS);
  for (let round = 0; out.size < want && round < 20; round++) {
    const board: (string | null)[] = lines.map((w, i) => (fixed.includes(i) ? w : null));
    const fits = (w: string, i: number) =>
      K.every((k) => {
        const o = board[across(i, k)];
        return !o || o[i % SIZE] === w[k];
      });
    const known = (i: number) => K.filter((k) => board[across(i, k)]).length;
    const length = random.int(2, g.chain);
    for (let n = 0; n < length && out.size < want; n++) {
      const open = random.shuffle(board.map((_, i) => i).filter((i) => !board[i] && known(i)));
      open.sort((x, y) => known(y) - known(x));
      let placed = false;
      for (const i of open.slice(0, 2)) {
        // Sometimes a true word carries the wrong path further.
        if (n > 0 && fits(lines[i], i) && random.next() < 0.35) {
          board[i] = lines[i];
          placed = true;
          break;
        }
        const can = order.filter((w) => !truth.has(w) && !board.includes(w) && fits(w, i));
        if (!can.length) continue;
        // Prefer words that share letters with the true one, so they pass for it.
        let pick = can[0];
        let top = -Infinity;
        for (const w of can.slice(0, 24)) {
          const like =
            K.filter((k) => w[k] === lines[i][k]).length + random.next() * 2.5 - count(w) * 0.06;
          if (like > top) {
            top = like;
            pick = w;
          }
        }
        board[i] = pick;
        out.add(pick);
        placed = true;
        break;
      }
      if (!placed) break;
    }
  }
  return [...out];
}

const used = new Map<string, number>();
const opened = new Map<string, number>();
const failed = new Map<string, number>();
const taken = new Set<string>();
const recent: Set<string>[] = [];
const count = (w: string) => used.get(w) ?? 0;

function make(level: Strength, random: Random): string | null {
  const g = GRADES[level];
  // The freshest of a few draws.
  let sq: string[] | null = null;
  let low = Infinity;
  for (let t = 0; t < 40; t++) {
    const c = random.pick(ALL);
    const key = c.join();
    if (taken.has(key) || (failed.get(key) ?? 0) >= 2) continue;
    if (recent.some((r) => c.filter((w) => r.has(w)).length > 1)) continue;
    const cost = c.reduce((k, w) => k + count(w) ** 2, 0);
    if (cost < low) {
      low = cost;
      sq = c;
    }
  }
  if (!sq) return null;
  const lines = random.next() < 0.5 ? sq : flip(sq);

  let open = lines
    .map((_, i) => i)
    .filter((i) => !plain(lines[i]) && (opened.get(lines[i]) ?? 0) < 3);
  if (!open.length) return null;
  if (g.kin) {
    const shared = open.filter((i) => (BY_PLACE.get(`${i}${lines[i]}`)?.length ?? 0) > 1);
    if (shared.length) open = shared;
  }
  const first = random.pick(open);
  const fixed = [first];
  if (g.given > 1) fixed.push(across(first, random.int(0, 3)));

  for (let t = 0; t < 12; t++) {
    const extra = decoys(lines, fixed, g, random);
    if (extra.length < g.words - LINES) continue;
    const words = [...lines, ...extra].sort();
    const answer = lines.map((w) => words.indexOf(w) + 1);
    const s: Square = { words, given: answer.map((v, i) => (fixed.includes(i) ? v : 0)) };
    const { tempt, work } = traps(s, answer);
    if (tempt < g.tempt[0] || tempt > g.tempt[1]) continue;
    if (work < g.work[0] || work > g.work[1]) continue;
    const found = onlySolution(search(s, 1500));
    if (!found || found.join() !== answer.join()) continue;
    taken.add(sq.join());
    opened.set(lines[first], (opened.get(lines[first]) ?? 0) + 1);
    for (const x of words) used.set(x, count(x) + 1);
    recent.push(new Set(lines));
    if (recent.length > 5) recent.shift();
    return spell(s);
  }
  failed.set(sq.join(), (failed.get(sq.join()) ?? 0) + 1);
  return null;
}

await fill('eightfold', {
  make,
  same: (p) => p.replace(/@../g, ''),
});
