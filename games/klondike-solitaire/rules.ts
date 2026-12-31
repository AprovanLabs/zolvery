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

/** Piles: columns 0 to 6, the waste, then a foundation per suit. */
export const WASTE = 7;
export const HOME = 8;
export const STOCK = 12;

/** Moves `count` cards from one pile to another. */
export type Step = [from: number, to: number, count: number];
export const DRAW: Step = [STOCK, WASTE, 1];

// Deals

/** Monday to Sunday: gentler deals open the week. */
const WEEK: Strength[] = ['easy', 'easy', 'medium', 'medium', 'medium', 'medium', 'hard'];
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
  /** How many cards at the bottom of each column lie face down. */
  down: number[];
  /** Cards on each suit's foundation. */
  home: number[];
  waste: number[];
  moves: number;
  /** Draws in a row. */
  idle: number;
  hints: number;
  hint: Step | null;
  level: Strength | null;
  over: boolean;
}

export interface State extends Table {
  deal: number[];
  /** The next card to draw is last. */
  stock: number[];
  past: number[];
  /** A winning line found for hints. A step from the waste names its card. */
  plan: Step[];
}

export interface View extends Table {
  stock: number;
  back: boolean;
  stuck: boolean;
  ready: boolean;
}

export function lay(d: number[]) {
  const cols: number[][] = [];
  let at = 0;
  for (let i = 0; i < 7; i++) {
    cols.push(d.slice(at, at + i + 1));
    at += i + 1;
  }
  return {
    cols,
    down: [0, 1, 2, 3, 4, 5, 6],
    home: [0, 0, 0, 0],
    waste: [] as number[],
    stock: d.slice(28),
  };
}

export function start(d: number[], level: Strength | null): State {
  return {
    ...lay(d),
    deal: d,
    past: [],
    plan: [],
    moves: 0,
    idle: 0,
    hints: 0,
    hint: null,
    level,
    over: false,
  };
}

export const built = (t: { home: number[] }) => t.home[0] + t.home[1] + t.home[2] + t.home[3];
export const top = (p: number[]) => (p.length ? p[p.length - 1] : -1);
export const goesHome = (t: { home: number[] }, c: number) => c >= 0 && t.home[suit(c)] === rank(c);

/** The card a move would lift first, or -1. */
export function lifted(t: Table, from: number, count: number): number {
  if (count < 1) return -1;
  if (from < WASTE) {
    const col = t.cols[from];
    const i = col.length - count;
    return i >= t.down[from] ? col[i] : -1;
  }
  if (count !== 1) return -1;
  if (from === WASTE) return top(t.waste);
  const h = t.home[from - HOME];
  return h ? (from - HOME) * 13 + h - 1 : -1;
}

export function legal(t: Table, from: number, to: number, count: number): boolean {
  if (from === to) return false;
  const c = lifted(t, from, count);
  if (c < 0) return false;
  if (to >= HOME) return from < HOME && count === 1 && to === HOME + suit(c) && goesHome(t, c);
  if (to === WASTE) return false;
  const under = top(t.cols[to]);
  return under < 0 ? rank(c) === 12 : fits(c, under);
}

const isPile = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < STOCK;

const pack = (from: number, to: number, count: number, flip: number) =>
  from | (to << 4) | (count << 8) | (flip << 13);

function take(s: State, from: number, count: number): number[] {
  if (from < WASTE) return s.cols[from].splice(s.cols[from].length - count, count);
  if (from === WASTE) return [s.waste.pop()!];
  s.home[from - HOME]--;
  return [(from - HOME) * 13 + s.home[from - HOME]];
}
function put(s: State, to: number, cards: number[]) {
  if (to < WASTE) s.cols[to].push(...cards);
  else if (to === WASTE) s.waste.push(cards[0]);
  else s.home[to - HOME]++;
}

export function apply(s: State, step: unknown) {
  if (!Array.isArray(step) || step.length !== 3) refuse("That card can't go there");
  const [from, to, count] = step as Step;
  if (!isPile(from) || !isPile(to) || !Number.isInteger(count) || count < 1 || count > 13)
    refuse("That card can't go there");
  if (!legal(s, from, to, count)) refuse(why(s, from, to, count));
  const next = s.plan[0];
  if (next) {
    const same =
      next[0] === from &&
      next[2] === (from === WASTE ? top(s.waste) : count) &&
      (next[1] === to ||
        (to < WASTE && next[1] < WASTE && !s.cols[to].length && !s.cols[next[1]].length));
    if (same && next[1] !== to) {
      // Later steps follow the empty column the player chose.
      const was = next[1];
      for (const m of s.plan)
        for (const k of [0, 1]) m[k] = m[k] === to ? was : m[k] === was ? to : m[k];
    }
    if (same) s.plan.shift();
    else s.plan = [];
  }
  put(s, to, take(s, from, count));
  let flip = 0;
  if (from < WASTE && s.down[from] > 0 && s.down[from] === s.cols[from].length) {
    s.down[from]--;
    flip = 1;
  }
  s.past.push(pack(from, to, count, flip));
  s.moves++;
  s.idle = 0;
  s.hint = null;
}

/** Why a move is refused. */
export function why(t: Table, from: number, to: number, count: number): string {
  if (lifted(t, from, count) < 0) return "That card can't move";
  if (to >= HOME)
    return count > 1 ? 'Foundations take one card at a time' : 'Build each suit up from the ace';
  if (to === WASTE) return "Cards can't go back on the waste";
  if (!t.cols[to].length) return 'Only a king fills an empty column';
  return 'Build down in alternating colors';
}

export function draw(s: State) {
  if (s.stock.length) {
    s.waste.push(s.stock.pop()!);
    s.past.push(pack(STOCK, WASTE, 1, 0));
  } else if (s.waste.length) {
    s.stock = s.waste.reverse();
    s.waste = [];
    s.past.push(pack(STOCK, WASTE, 0, 0));
  } else refuse('The stock is empty');
  s.moves++;
  s.idle++;
  // A hint to draw stays on until the wanted card turns up.
  const next = s.plan[0];
  s.hint = s.hint?.[0] === STOCK && next?.[0] === WASTE ? planned(s) : null;
}

export function undo(s: State) {
  const p = s.past.pop();
  if (p === undefined) refuse('Nothing to undo');
  const from = p & 15;
  const to = (p >> 4) & 15;
  const count = (p >> 8) & 31;
  if (from === STOCK) {
    if (count) s.stock.push(s.waste.pop()!);
    else {
      s.waste = s.stock.reverse();
      s.stock = [];
    }
  } else {
    s.plan = [];
    if (p >> 13) s.down[from]++;
    put(s, from, take(s, to, count));
  }
  s.idle = 0;
  s.hint = null;
}

export function restart(s: State) {
  if (!s.past.length) refuse('This is the start of the deal');
  Object.assign(s, lay(s.deal), { past: [], plan: [], idle: 0, hint: null });
}

/** Whether every card left can go straight home. */
export function ready(s: State): boolean {
  if (s.down.some((n) => n > 0) || built(s) === 52) return false;
  const home = s.home.slice();
  const t = { home };
  const left = s.stock.concat(s.waste);
  const len = s.cols.map((c) => c.length);
  for (let again = true; again; ) {
    again = false;
    for (let i = 0; i < 7; i++) {
      while (len[i] && goesHome(t, s.cols[i][len[i] - 1])) {
        home[suit(s.cols[i][--len[i]])]++;
        again = true;
      }
    }
    for (let i = left.length - 1; i >= 0; i--)
      if (goesHome(t, left[i])) {
        home[suit(left[i])]++;
        left.splice(i, 1);
        again = true;
      }
  }
  return built(t) === 52;
}

export function complete(s: State) {
  if (!ready(s)) refuse('Not every card can go home yet');
  s.moves += 52 - built(s);
  s.home = [13, 13, 13, 13];
  s.cols = [[], [], [], [], [], [], []];
  s.stock = [];
  s.waste = [];
  s.past = [];
  s.plan = [];
  s.hint = null;
}

// Advice

/** Whether sending `c` home can cost nothing. */
function safe(t: Table, c: number) {
  const r = rank(c);
  if (r < 2) return true;
  const o = suit(c) & 1 ? 0 : 1;
  return t.home[o] >= r && t.home[o + 2] >= r;
}

function landing(t: Table, c: number, skip = -1): number {
  let empty = -1;
  for (let i = 0; i < 7; i++) {
    if (i === skip) continue;
    const u = top(t.cols[i]);
    if (u < 0) {
      if (empty < 0 && rank(c) === 12) empty = i;
    } else if (fits(c, u)) return i;
  }
  return empty;
}

/** A move worth making now, or null. Every suggestion makes progress, so following them ends. */
export function advise(t: Table): Step | null {
  let best: Step | null = null;
  let high = 0;
  const offer = (score: number, from: number, to: number, count = 1) => {
    if (score > high) {
      high = score;
      best = [from, to, count];
    }
  };
  const w = top(t.waste);
  if (goesHome(t, w)) offer(safe(t, w) ? 100 : 40 - rank(w), WASTE, HOME + suit(w));
  if (w >= 0) {
    const to = landing(t, w);
    if (to >= 0) offer(30, WASTE, to);
  }
  for (let i = 0; i < 7; i++) {
    const col = t.cols[i];
    const c = top(col);
    if (c < 0) continue;
    const d = t.down[i];
    const n = col.length - d;
    if (goesHome(t, c))
      offer((safe(t, c) ? 100 : 45 - rank(c)) + (n === 1 ? d : 0), i, HOME + suit(c));
    if (d > 0) {
      const to = landing(t, col[d], i);
      if (to >= 0) offer(60 + d * 3, i, to, n);
    } else if (rank(col[0]) !== 12) {
      // Emptying a column helps only when a king waits for it.
      const to = landing(t, col[0], i);
      const king =
        (w >= 0 && rank(w) === 12) ||
        t.cols.some((k, j) => t.down[j] > 0 && rank(k[t.down[j]]) === 12);
      if (to >= 0 && king) offer(50, i, to, n);
    }
    // Splitting a run to free a card for its foundation.
    for (let k = d + 1; k < col.length; k++) {
      if (!goesHome(t, col[k - 1])) continue;
      const to = landing(t, col[k], i);
      if (to >= 0) offer(20, i, to, col.length - k);
    }
  }
  return best;
}

/** Whether nothing in reach can make progress. */
export function stuck(s: State): boolean {
  if (built(s) === 52 || advise(s)) return false;
  for (const c of s.stock.concat(s.waste)) if (goesHome(s, c) || landing(s, c) >= 0) return false;
  // A card brought back from a foundation may hold a buried run.
  for (let f = 0; f < 4; f++) {
    const c = lifted(s, HOME + f, 1);
    if (c < 0 || landing(s, c) < 0) continue;
    const holds = (x: number) => fits(x, c);
    if (s.cols.some((col, i) => s.down[i] > 0 && holds(col[s.down[i]]))) return false;
    if (s.stock.some(holds) || s.waste.some(holds)) return false;
  }
  return true;
}

function planned(s: State): Step {
  const [from, to, n] = s.plan[0];
  if (from !== WASTE) return [from, to, n];
  return top(s.waste) === n ? [WASTE, to, 1] : [STOCK, WASTE, 1];
}

/** Shows the next step of a winning line, or a sensible move when `solve` finds none. */
export function hint(s: State, solve: (s: State) => Step[] | null) {
  if (s.hint) return;
  if (!s.plan.length) s.plan = solve(s) ?? [];
  let m: Step | null = s.plan.length ? planned(s) : null;
  if (!m) {
    m = advise(s);
    const talon = s.stock.concat(s.waste).some((c) => goesHome(s, c) || landing(s, c) >= 0);
    if (!m && talon && s.idle <= s.stock.length + s.waste.length) m = DRAW;
  }
  if (!m) refuse('No good move from here. Try undoing a few moves.');
  s.hint = [m[0], m[1], m[2]];
  s.hints++;
}

export function see(s: State): View {
  const { deal: _, plan: __, stock, past, ...t } = s;
  return {
    ...t,
    cols: s.cols.map((c, i) => c.map((x, k) => (k < s.down[i] ? -1 : x))),
    stock: stock.length,
    back: past.length > 0,
    stuck: !s.over && stuck(s),
    ready: ready(s),
  };
}

export function outcome(s: State): Result | null {
  const n = built(s);
  if (n === 52) return solved(s.hints, `Won in ${s.moves} moves`);
  return s.over ? { winners: [], label: `Built ${n} of 52 cards` } : null;
}
