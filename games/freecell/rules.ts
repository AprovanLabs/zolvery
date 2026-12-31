import {
  dayNumber,
  type PlayingCard,
  type PuzzleBank,
  type Random,
  type Result,
  refuse,
  type Strength,
  type Suit,
  solved,
} from 'zolvery';

// A card is a number from 0 to 51. Odd suits are red.
const SUIT_ORDER: Suit[] = ['C', 'D', 'S', 'H'];
const LETTERS = 'A23456789TJQK';
export const rank = (c: number) => c % 13;
export const suit = (c: number) => (c / 13) | 0;
export const suitAt = (s: number) => SUIT_ORDER[s];
export const face = (c: number) => `${LETTERS[c % 13]}${SUIT_ORDER[(c / 13) | 0]}` as PlayingCard;
/** Whether `c` may lie on `under` in a column. */
export const fits = (c: number, under: number) =>
  (c % 13) + 1 === under % 13 && (((c / 13) | 0) & 1) !== (((under / 13) | 0) & 1);

/** Piles: columns 0 to 7, free cells 8 to 11, then a foundation per suit. */
export const CELL = 8;
export const HOME = 12;

/** Moves `count` cards from one pile to another. */
export type Step = [from: number, to: number, count: number];

// Deals

/** Monday to Sunday: gentler deals open the week. */
const WEEK: Strength[] = ['easy', 'easy', 'medium', 'medium', 'medium', 'hard', 'hard'];
const times = (l: Strength) => WEEK.filter((x) => x === l).length;

export function forDay(bank: PuzzleBank, day: string): string {
  const n = dayNumber(day) + 3; // 1970-01-01 was a Thursday.
  const week = Math.floor(n / 7);
  const at = n - week * 7;
  const level = WEEK[at];
  const i = week * times(level) + WEEK.slice(0, at).filter((l) => l === level).length;
  return bank.get(level, i % bank.count(level));
}

export const distinctDays = (bank: PuzzleBank) =>
  Math.min(...WEEK.map((l) => Math.floor((bank.count(l) * 7) / times(l))));

/** The deck a stored seed stands for. */
export function seeded(seed: string): number[] {
  let x = Math.imul(Number.parseInt(seed, 36) + 1, 2654435761) >>> 0;
  const next = () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = Math.imul(x ^ (x >>> 15), x | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const d = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    const t = d[i];
    d[i] = d[j];
    d[j] = t;
  }
  return d;
}

/** The same deal in other suits, which changes nothing about how it plays. */
export function resuit(d: number[], random: Random): number[] {
  const flip = random.int(0, 1);
  const swap = [random.int(0, 1) * 2, random.int(0, 1) * 2];
  return d.map((c) => {
    const s = suit(c);
    return (s ^ swap[s & 1] ^ flip) * 13 + rank(c);
  });
}

// The table

export interface Table {
  /** Bottom card first. */
  cols: number[][];
  /** The card in each free cell, or -1. */
  cells: number[];
  /** Cards on each suit's foundation. */
  home: number[];
}

export interface State extends Table {
  deal: number[];
  /** Moves that can be undone. A negative entry marks a card that went home by itself. */
  past: number[];
  moves: number;
  hints: number;
  hint: Step | null;
  level: Strength | null;
  over: boolean;
}

export function lay(d: number[]): Table {
  const cols: number[][] = [[], [], [], [], [], [], [], []];
  d.forEach((c, i) => {
    cols[i % 8].push(c);
  });
  return { cols, cells: [-1, -1, -1, -1], home: [0, 0, 0, 0] };
}

export const start = (d: number[], level: Strength | null): State => ({
  ...lay(d),
  deal: d,
  past: [],
  moves: 0,
  hints: 0,
  hint: null,
  level,
  over: false,
});

export const built = (t: { home: number[] }) => t.home[0] + t.home[1] + t.home[2] + t.home[3];
export const top = (p: number[]) => (p.length ? p[p.length - 1] : -1);
export const goesHome = (t: { home: number[] }, c: number) => c >= 0 && t.home[suit(c)] === rank(c);
export const cardAt = (t: Table, p: number) => (p < CELL ? top(t.cols[p]) : t.cells[p - CELL]);

/** Length of the ordered run at the end of a column. */
export function runOf(col: number[]): number {
  if (!col.length) return 0;
  let i = col.length - 1;
  while (i > 0 && fits(col[i], col[i - 1])) i--;
  return col.length - i;
}

/** How many cards can move together into column `to`. */
export function reach(t: Table, to: number): number {
  let free = 0;
  let empty = 0;
  for (const c of t.cells) if (c < 0) free++;
  for (let i = 0; i < 8; i++) if (i !== to && !t.cols[i].length) empty++;
  return (free + 1) << empty;
}

export function legal(t: Table, from: number, to: number, n: number): boolean {
  if (from === to || from >= HOME || n < 1) return false;
  const c = cardAt(t, from);
  if (c < 0) return false;
  if (to >= HOME) return n === 1 && to === HOME + suit(c) && goesHome(t, c);
  if (to >= CELL) return n === 1 && from < CELL && t.cells[to - CELL] < 0;
  const dest = t.cols[to];
  if (from >= CELL) return n === 1 && (!dest.length || fits(c, top(dest)));
  const col = t.cols[from];
  if (n > runOf(col) || n > reach(t, to)) return false;
  return !dest.length || fits(col[col.length - n], top(dest));
}

export function why(t: Table, from: number, to: number, n: number): string {
  if (to >= HOME)
    return n > 1 ? 'Foundations take one card at a time' : 'Build each suit up from the ace';
  if (to >= CELL) {
    if (n > 1) return 'A free cell holds one card';
    return from >= CELL ? 'That card is already in a free cell' : 'That free cell is taken';
  }
  const col = from < CELL ? t.cols[from] : [];
  const dest = t.cols[to];
  if (n > 1 && n <= runOf(col) && (!dest.length || fits(col[col.length - n], top(dest)))) {
    const r = reach(t, to);
    return `You can move only ${r} ${r === 1 ? 'card' : 'cards'} there now`;
  }
  return 'Build down in alternating colors';
}

/** Whether sending `c` home can cost nothing. */
export function safe(t: { home: number[] }, c: number) {
  const r = rank(c);
  if (r < 2) return true;
  const o = suit(c) & 1 ? 0 : 1;
  return t.home[o] >= r && t.home[o + 2] >= r;
}

const pack = (from: number, to: number, n: number) => from | (to << 4) | (n << 8);

function shift(t: Table, from: number, to: number, n: number) {
  let cards: number[];
  if (from < CELL) cards = t.cols[from].splice(t.cols[from].length - n, n);
  else if (from < HOME) {
    cards = [t.cells[from - CELL]];
    t.cells[from - CELL] = -1;
  } else cards = [(from - HOME) * 13 + --t.home[from - HOME]];
  if (to < CELL) t.cols[to].push(...cards);
  else if (to < HOME) t.cells[to - CELL] = cards[0];
  else t.home[to - HOME]++;
}

const isPile = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < 16;

export function apply(s: State, step: unknown) {
  if (!Array.isArray(step) || step.length !== 3) refuse("That card can't go there");
  const [from, to, n] = step;
  if (!isPile(from) || !isPile(to) || !Number.isInteger(n) || n < 1 || n > 13)
    refuse("That card can't go there");
  if (from >= HOME) refuse('Cards stay on their foundation');
  if (!legal(s, from, to, n)) refuse(why(s, from, to, n));
  shift(s, from, to, n);
  s.past.push(pack(from, to, n));
  for (let again = true; again; ) {
    again = false;
    for (let p = 0; p < HOME; p++) {
      let c = cardAt(s, p);
      while (goesHome(s, c) && safe(s, c)) {
        shift(s, p, HOME + suit(c), 1);
        s.past.push(-1 - pack(p, HOME + suit(c), 1));
        again = true;
        c = cardAt(s, p);
      }
    }
  }
  s.moves++;
  s.hint = null;
}

export function undo(s: State) {
  if (!s.past.length) refuse('Nothing to undo');
  for (;;) {
    const e = s.past.pop()!;
    const p = e < 0 ? -1 - e : e;
    shift(s, (p >> 4) & 15, p & 15, p >> 8);
    if (e >= 0) break;
  }
  s.hint = null;
}

export function restart(s: State) {
  if (!s.past.length) refuse('This is the start of the deal');
  Object.assign(s, lay(s.deal), { past: [], hint: null });
}

/** Whether every card left can go straight home. */
export function ready(t: Table): boolean {
  if (built(t) === 52) return false;
  const q = { home: t.home.slice() };
  const len = t.cols.map((c) => c.length);
  const cells = t.cells.slice();
  for (let again = true; again; ) {
    again = false;
    for (let i = 0; i < 4; i++)
      if (goesHome(q, cells[i])) {
        q.home[suit(cells[i])]++;
        cells[i] = -1;
        again = true;
      }
    for (let i = 0; i < 8; i++)
      while (len[i] && goesHome(q, t.cols[i][len[i] - 1])) {
        q.home[suit(t.cols[i][--len[i]])]++;
        again = true;
      }
  }
  return built(q) === 52;
}

export function complete(s: State) {
  if (!ready(s)) refuse('Not every card can go home yet');
  s.moves += 52 - built(s);
  s.home = [13, 13, 13, 13];
  s.cols = [[], [], [], [], [], [], [], []];
  s.cells = [-1, -1, -1, -1];
  s.past = [];
  s.hint = null;
}

export function stuck(t: Table): boolean {
  if (built(t) === 52) return false;
  for (let p = 0; p < HOME; p++) {
    const c = cardAt(t, p);
    if (c < 0) continue;
    if (goesHome(t, c)) return false;
    if (p < CELL && t.cells.includes(-1)) return false;
    for (let i = 0; i < 8; i++) {
      if (i === p) continue;
      const u = top(t.cols[i]);
      if (u < 0 ? p >= CELL || t.cols[p].length > 1 : fits(c, u)) return false;
    }
  }
  return true;
}

/** Records a hint the view worked out, since every card is in plain sight. */
export function hint(s: State, step: unknown) {
  if (s.hint) return;
  if (!Array.isArray(step) || step.length !== 3) refuse('No hint here');
  const [from, to, n] = step;
  if (!isPile(from) || !isPile(to) || !Number.isInteger(n) || !legal(s, from, to, n))
    refuse('No hint here');
  s.hint = [from, to, n];
  s.hints++;
}

export function outcome(s: State): Result | null {
  const n = built(s);
  if (n === 52) return solved(s.hints, `Won in ${s.moves} moves`);
  return s.over ? { winners: [], label: `Built ${n} of 52 cards` } : null;
}
