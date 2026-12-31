import {
  dayNumber,
  type PlayingCard,
  type Random,
  type Result,
  refuse,
  type Suit,
  solved,
} from 'zolvery';

// A card is a number from 0 to 25: spades, then hearts.
const SUIT_ORDER: Suit[] = ['S', 'H'];
const LETTERS = 'A23456789TJQK';
export const rank = (c: number) => c % 13;
export const suit = (c: number) => (c / 13) | 0;
export const suitAt = (s: number) => SUIT_ORDER[s];
export const face = (c: number) => `${LETTERS[c % 13]}${SUIT_ORDER[(c / 13) | 0]}` as PlayingCard;
/** Whether `c` may lie on `under`. */
export const fits = (c: number, under: number) => (c % 13) + 1 === under % 13;
/** Whether `c` and `under` move together. */
export const joins = (c: number, under: number) => c + 1 === under && under % 13 !== 0;

/** Moves `count` cards from one column to another. */
export type Step = [from: number, to: number, count: number];
export const STOCK = 10;
export const DEAL: Step = [STOCK, STOCK, 0];

// Kinds of deal

export type Kind = 'short1' | 'short2' | 'full1' | 'full2';
export const KINDS: Record<Kind, { title: string; suits: number; cols: number[]; runs: number }> = {
  short1: { title: 'Short, 1 suit', suits: 1, cols: [4, 4, 3, 3, 3, 3, 3, 3, 3, 3], runs: 4 },
  short2: { title: 'Short, 2 suits', suits: 2, cols: [4, 4, 3, 3, 3, 3, 3, 3, 3, 3], runs: 4 },
  full1: { title: 'Full, 1 suit', suits: 1, cols: [6, 6, 6, 6, 5, 5, 5, 5, 5, 5], runs: 8 },
  full2: { title: 'Full, 2 suits', suits: 2, cols: [6, 6, 6, 6, 5, 5, 5, 5, 5, 5], runs: 8 },
};
export const kindOf = (k: unknown): Kind =>
  typeof k === 'string' && Object.hasOwn(KINDS, k) ? (k as Kind) : 'short1';

// Deals

/** Monday to Sunday: one suit opens the week and two suits close it. */
const WEEK: Kind[] = ['short1', 'short1', 'short1', 'short1', 'short2', 'short2', 'short2'];
const times = (k: Kind) => WEEK.filter((x) => x === k).length;

export type Bank = Record<Kind, string[]>;
const ORDER: Kind[] = ['short1', 'short2', 'full1', 'full2'];

export function readBank(text: string): Bank {
  const groups = text
    .trim()
    .split(/\n\s*\n/)
    .map((g) => g.trim().split('\n'));
  return Object.fromEntries(ORDER.map((k, i) => [k, groups[i] ?? groups[0]])) as Bank;
}

export function forDay(bank: Bank, day: string): [Kind, string] {
  const n = dayNumber(day) + 3; // 1970-01-01 was a Thursday.
  const week = Math.floor(n / 7);
  const at = n - week * 7;
  const kind = WEEK[at];
  const i = week * times(kind) + WEEK.slice(0, at).filter((k) => k === kind).length;
  return [kind, bank[kind][i % bank[kind].length]];
}

export const distinctDays = (bank: Bank) =>
  Math.min(...WEEK.map((k) => Math.floor((bank[k].length * 7) / times(k))));

/** The cards a stored seed stands for. */
export function seeded(seed: string, kind: Kind): number[] {
  const { suits, runs } = KINDS[kind];
  let x = Math.imul(Number.parseInt(seed, 36) + 1, 2654435761) >>> 0;
  const next = () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = Math.imul(x ^ (x >>> 15), x | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const d = Array.from({ length: runs * 13 }, (_, i) => (((i / 13) | 0) % suits) * 13 + (i % 13));
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    const t = d[i];
    d[i] = d[j];
    d[j] = t;
  }
  return d;
}

/** The same deal with its two suits swapped, which changes nothing about how it plays. */
export const resuit = (d: number[], kind: Kind, random: Random): number[] =>
  KINDS[kind].suits === 2 && random.int(0, 1) ? d.map((c) => (c + 13) % 26) : d;

// The table

export interface Table {
  /** Bottom card first. */
  cols: number[][];
  /** How many cards at the bottom of each column lie face down. */
  down: number[];
  /** The suit of each finished run. */
  home: number[];
}

export interface State extends Table {
  kind: Kind;
  daily: boolean;
  deal: number[];
  /** The next card dealt is last. */
  stock: number[];
  past: number[];
  /** A known way to win, one letter per step. */
  plan: string;
  /** Steps of the plan followed so far. */
  at: number;
  /** Length of `past` before the move that left the plan, or -1. */
  off: number;
  /** Where each column of the plan lies, after empty columns were swapped. */
  swap: number[];
  /** Moves looked up ahead while off the plan. */
  line: Step[];
  moves: number;
  hints: number;
  hint: Step | null;
  over: boolean;
}

export interface View extends Table {
  kind: Kind;
  daily: boolean;
  /** Deals left in the stock. */
  deals: number;
  back: boolean;
  stuck: boolean;
  moves: number;
  hints: number;
  hint: Step | null;
}

export function lay(d: number[], kind: Kind) {
  const cols: number[][] = [];
  let at = 0;
  for (const n of KINDS[kind].cols) {
    cols.push(d.slice(at, at + n));
    at += n;
  }
  return {
    cols,
    down: cols.map((c) => c.length - 1),
    home: [] as number[],
    stock: d.slice(at).reverse(),
  };
}

const fresh = () => ({
  past: [],
  at: 0,
  off: -1,
  swap: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  line: [],
  hint: null,
});

export function start(d: number[], kind: Kind, daily = false, plan = ''): State {
  return {
    ...lay(d, kind),
    kind,
    daily,
    deal: d,
    plan,
    ...fresh(),
    moves: 0,
    hints: 0,
    over: false,
  };
}

export const top = (p: number[]) => (p.length ? p[p.length - 1] : -1);
export const won = (t: { home: number[]; kind: Kind }) => t.home.length >= KINDS[t.kind].runs;

/** Length of the same-suit run at the end of a column. */
export function runOf(col: number[], down = 0): number {
  if (!col.length) return 0;
  let i = col.length - 1;
  while (i > down && joins(col[i], col[i - 1])) i--;
  return col.length - i;
}

export function legal(t: Table, from: number, to: number, n: number): boolean {
  if (from === to || n < 1) return false;
  const col = t.cols[from];
  if (n > runOf(col, t.down[from])) return false;
  const u = top(t.cols[to]);
  return u < 0 || fits(col[col.length - n], u);
}

export function why(t: Table, from: number, n: number): string {
  if (n > runOf(t.cols[from], t.down[from])) return 'Only a run of one suit moves together';
  return 'Build down one rank at a time';
}

// Past entries: a move or a deal, each followed by negative entries for the
// runs it finished and the cards it turned up.
const pack = (from: number, to: number, n: number) => from | (to << 4) | (n << 8);
const FLIP = 16;
const CLEAR = 32;

function settle(s: State, i: number) {
  const col = s.cols[i];
  const c = top(col);
  if (c >= 0 && rank(c) === 0 && runOf(col, s.down[i]) === 13) {
    col.length -= 13;
    s.home.push(suit(c));
    s.past.push(-(CLEAR + i) - 1);
  }
  if (s.down[i] > 0 && s.down[i] === col.length) {
    s.down[i]--;
    s.past.push(-(FLIP + i) - 1);
  }
}

/** Moves worth trying. Stored plans count through these, so their order is fixed. */
export function moves(p: Table): Step[] {
  const out: Step[] = [];
  const count = p.cols.length;
  const empty = p.cols.findIndex((c) => !c.length);
  const runs = p.cols.map((c, i) => runOf(c, p.down[i]));
  for (let i = 0; i < count; i++) {
    const col = p.cols[i];
    if (!col.length) continue;
    const run = runs[i];
    const base = col.length - run;
    const low = rank(top(col));
    const lead = col[base];
    const under = base > p.down[i] ? col[base - 1] : -1;
    const loose = under >= 0 && fits(lead, under);
    let other = -1;
    for (let j = 0; j < count; j++) {
      const u = top(p.cols[j]);
      if (j === i || u < 0) continue;
      const n = rank(u) - low;
      if (n < 1 || n > run) continue;
      const same = joins(col[col.length - n], u);
      if (n === run) {
        if (same) out.push([i, j, n]);
        else if (!loose && (other < 0 || p.cols[j].length < p.cols[other].length)) other = j;
      } else if (same && (runs[j] + n === 13 || runs[j] > run - n)) out.push([i, j, n]);
    }
    if (other >= 0) out.push([i, other, run]);
    if (empty >= 0 && base > 0) out.push([i, empty, run]);
  }
  return out;
}

// The stored plan

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const choices = (t: Table): Step[] => [DEAL, ...moves(t)];
const alike = (a: Step, b: Step) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/** The letter a stored plan writes for a step, or ''. */
export const letterFor = (t: Table, m: Step) => ABC[choices(t).findIndex((c) => alike(c, m))] ?? '';

/** Reads a stored deal: a seed, then its plan. */
export function unpack(text: string, kind: Kind): [number[], string] {
  const [seed, plan = ''] = text.split(' ');
  return [seeded(seed, kind), plan];
}

/** The next planned step, while play has followed the plan. */
export function planned(s: State): Step | null {
  if (s.off >= 0 || s.at >= s.plan.length) return null;
  const t = {
    cols: s.swap.map((i) => s.cols[i]),
    down: s.swap.map((i) => s.down[i]),
    home: s.home,
  };
  const m = choices(t)[ABC.indexOf(s.plan[s.at])];
  if (!m) return null;
  return m[2] ? [s.swap[m[0]], s.swap[m[1]], m[2]] : DEAL;
}

function follow(s: State, m: Step) {
  const next = planned(s);
  if (next) {
    const from = next[0];
    let to = next[1];
    const n = next[2];
    if (
      n &&
      !s.stock.length &&
      to !== m[1] &&
      from === m[0] &&
      n === m[2] &&
      !s.cols[to].length &&
      !s.cols[m[1]].length
    ) {
      // Once the stock is gone, later steps follow the empty column the player chose.
      const a = s.swap.indexOf(to);
      const b = s.swap.indexOf(m[1]);
      s.swap[a] = m[1];
      s.swap[b] = to;
      to = m[1];
    }
    if (from === m[0] && to === m[1] && n === m[2]) s.at++;
    else s.off = s.past.length;
  } else if (s.off < 0) s.off = s.past.length;
  if (s.line.length && alike(s.line[0], m)) s.line.shift();
  else s.line = [];
}

const isCol = (t: Table, v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < t.cols.length;

export function apply(s: State, step: unknown) {
  if (!Array.isArray(step) || step.length !== 3) refuse("That card can't go there");
  const [from, to, n] = step as Step;
  if (!isCol(s, from) || !isCol(s, to) || !Number.isInteger(n) || n < 1 || n > 13)
    refuse("That card can't go there");
  if (!legal(s, from, to, n)) refuse(why(s, from, n));
  follow(s, [from, to, n]);
  const col = s.cols[from];
  s.cols[to].push(...col.splice(col.length - n, n));
  s.past.push(pack(from, to, n));
  settle(s, to);
  settle(s, from);
  s.moves++;
  s.hint = null;
}

export function deal(s: State) {
  if (!s.stock.length) refuse('The stock is empty');
  follow(s, DEAL);
  s.past.push(pack(STOCK, STOCK, 0));
  for (let i = 0; i < s.cols.length; i++) {
    s.cols[i].push(s.stock.pop()!);
    settle(s, i);
  }
  s.moves++;
  s.hint = null;
}

export function undo(s: State) {
  if (!s.past.length) refuse('Nothing to undo');
  for (;;) {
    const e = s.past.pop()!;
    if (e < 0) {
      const k = -e - 1;
      if (k >= CLEAR) {
        const king = s.home.pop()! * 13 + 12;
        for (let r = 0; r < 13; r++) s.cols[k - CLEAR].push(king - r);
      } else s.down[k - FLIP]++;
      continue;
    }
    const from = e & 15;
    const to = (e >> 4) & 15;
    const n = e >> 8;
    if (from === STOCK) for (let i = s.cols.length - 1; i >= 0; i--) s.stock.push(s.cols[i].pop()!);
    else s.cols[from].push(...s.cols[to].splice(s.cols[to].length - n, n));
    break;
  }
  if (s.off < 0) s.at--;
  else if (s.past.length <= s.off) s.off = -1;
  s.line = [];
  s.hint = null;
}

export function restart(s: State) {
  if (!s.past.length) refuse('This is the start of the deal');
  Object.assign(s, lay(s.deal, s.kind), fresh());
}

/** Whether no card can move and nothing is left to deal. */
export function stuck(t: Table, spare: number): boolean {
  if (spare > 0) return false;
  const n = t.cols.length;
  for (let i = 0; i < n; i++) {
    const col = t.cols[i];
    if (!col.length) continue;
    const low = rank(top(col));
    const run = runOf(col, t.down[i]);
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const u = top(t.cols[j]);
      if (u < 0 ? run < col.length : rank(u) - low >= 1 && rank(u) - low <= run) return false;
    }
  }
  return true;
}

// Advice

/**
 * A move that plainly helps, or null. Each one turns up a card, empties a
 * column, or joins cards of one suit, so following them ends.
 */
export function advise(t: Table): Step | null {
  let best: Step | null = null;
  let high = 0;
  const offer = (score: number, from: number, to: number, n: number) => {
    if (score > high) {
      high = score;
      best = [from, to, n];
    }
  };
  const count = t.cols.length;
  const empty = t.cols.findIndex((c) => !c.length);
  for (let i = 0; i < count; i++) {
    const col = t.cols[i];
    if (!col.length) continue;
    const d = t.down[i];
    const run = runOf(col, d);
    const base = col.length - run;
    const lead = col[base];
    const low = rank(top(col));
    const under = base > d ? col[base - 1] : -1;
    for (let j = 0; j < count; j++) {
      const u = top(t.cols[j]);
      if (j === i || u < 0) continue;
      const n = rank(u) - low;
      if (n < 1 || n > run) continue;
      const c = col[col.length - n];
      const same = joins(c, u);
      const whole = same ? runOf(t.cols[j], t.down[j]) + n : n;
      if (whole === 13) offer(200, i, j, n);
      else if (n < run) continue;
      else if (base === d && d > 0) offer(100 + d * 4 + (same ? 20 + whole : 0), i, j, n);
      else if (base === 0) offer(80 + (same ? 20 + whole : 0), i, j, n);
      else if (same) offer(60 + whole, i, j, n);
      else if (!fits(lead, under)) offer(20 + run, i, j, n);
    }
    if (empty >= 0 && base > 0) {
      // An empty column is worth spending to turn up a card or to free a useful one.
      if (base === d) offer(10 + d, i, empty, run);
      else if (under >= 0 && !fits(lead, under)) {
        let gain = 0;
        for (let j = 0; j < count; j++) {
          const o = t.cols[j];
          if (j === i || !o.length) continue;
          const r = runOf(o, t.down[j]);
          const k = rank(under) - rank(top(o));
          if (k < 1 || k > r) continue;
          if (joins(o[o.length - k], under)) gain = Math.max(gain, 8);
          else if (k === r && o.length - r === t.down[j]) gain = Math.max(gain, 6);
        }
        if (gain) offer(gain, i, empty, run);
      }
    }
  }
  return best;
}

/** Shows the next step of the known line, or looks ahead with `ahead`. */
export function hint(s: State, ahead: (s: State) => Step[]) {
  if (s.hint) return;
  let m = planned(s);
  if (!m) {
    if (!s.line.length) s.line = ahead(s);
    m = s.line[0] ?? advise(s);
  }
  if (!m) refuse('No good move from here. Try undoing a few moves.');
  s.hint = [m[0], m[1], m[2]];
  s.hints++;
}

export function see(s: State): View {
  return {
    cols: s.cols.map((c, i) => c.map((x, k) => (k < s.down[i] ? -1 : x))),
    down: s.down,
    home: s.home,
    kind: s.kind,
    daily: s.daily,
    deals: s.stock.length / s.cols.length,
    back: s.past.length > 0,
    stuck: !s.over && !won(s) && stuck(s, s.stock.length),
    moves: s.moves,
    hints: s.hints,
    hint: s.hint,
  };
}

export function outcome(s: State): Result | null {
  if (won(s)) return solved(s.hints, `Won in ${s.moves} ${s.moves === 1 ? 'move' : 'moves'}`);
  return s.over
    ? { winners: [], label: `Finished ${s.home.length} of ${KINDS[s.kind].runs} runs` }
    : null;
}
