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

const SUIT_ORDER: Suit[] = ['C', 'D', 'S', 'H'];
const LETTERS = 'A23456789TJQK';
/** Aces count 1, jacks 11, queens 12, and kings 13. */
export const value = (c: number) => (c % 13) + 1;
export const face = (c: number) => `${LETTERS[c % 13]}${SUIT_ORDER[(c / 13) | 0]}` as PlayingCard;
export const letter = (v: number) => (v === 10 ? '10' : LETTERS[v - 1]);
export const isKing = (c: number) => c >= 0 && value(c) === 13;
export const pairs = (a: number, b: number) => a >= 0 && b >= 0 && value(a) + value(b) === 13;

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
export const resuit = (d: number[], random: Random): number[] => {
  const suits = random.shuffle([0, 1, 2, 3]);
  return d.map((c) => suits[(c / 13) | 0] * 13 + (c % 13));
};

// The layout

export const SIZE = 28;
export const PASSES = 3;
/** Places beyond the pyramid. */
export const STOCK = 28;
export const WASTE = 29;
export const DRAW = 30;

/** Where each card lies: `x` in half cards and `row` from the top. */
export const SPOTS: { x: number; row: number }[] = [];
for (let row = 0; row < 7; row++)
  for (let i = 0; i <= row; i++) SPOTS.push({ x: 6 - row + i * 2, row });

/** The two cards lying on each card. */
export const COVERS: number[][] = SPOTS.map(({ row }, i) =>
  row < 6 ? [i + row + 1, i + row + 2] : [],
);
/** For each card, the cards it lies on. */
export const UNDER: number[][] = SPOTS.map((_, j) =>
  COVERS.flatMap((c, i) => (c.includes(j) ? [i] : [])),
);

export const GONE = -1;

/** One place for a king, two for a pair, or DRAW alone. */
export type Step = number[];

export interface Table {
  cards: number[];
  /** The next card is last. Its face shows. */
  stock: number[];
  waste: number[];
  /** Passes through the stock left after this one. */
  passes: number;
}

export interface State extends Table {
  deal: number[];
  /** A known way to clear the deal, one letter per step. */
  plan: string;
  /** The rest of a line found off the plan. */
  line: Step[];
  past: number[];
  hints: number;
  hint: Step | null;
  level: Strength | null;
  over: boolean;
}

export interface View extends Table {
  /** Cards left under the top of the stock. */
  spare: number;
  back: boolean;
  stuck: boolean;
  hints: number;
  hint: Step | null;
  level: Strength | null;
}

export const lay = (d: number[]): Table => ({
  cards: d.slice(0, SIZE),
  stock: d.slice(SIZE).reverse(),
  waste: [],
  passes: PASSES - 1,
});

export const start = (d: number[], level: Strength | null, plan = ''): State => ({
  ...lay(d),
  deal: d,
  plan,
  line: [],
  past: [],
  hints: 0,
  hint: null,
  level,
  over: false,
});

export const left = (t: { cards: number[] }) => {
  let n = 0;
  for (let i = 0; i < SIZE; i++) if (t.cards[i] !== GONE) n++;
  return n;
};
export const top = (p: number[]) => (p.length ? p[p.length - 1] : GONE);
export const open = (t: number[], i: number) => {
  const c = COVERS[i];
  return !c.length || (t[c[0]] === GONE && t[c[1]] === GONE);
};

/** The card that can be taken from a place, or GONE. */
export function cardAt(t: Table, p: number): number {
  if (p === STOCK) return top(t.stock);
  if (p === WASTE) return top(t.waste);
  return t.cards[p] !== GONE && open(t.cards, p) ? t.cards[p] : GONE;
}

export function places(t: Table): number[] {
  const out: number[] = [];
  for (let i = 0; i <= WASTE; i++) if (cardAt(t, i) !== GONE) out.push(i);
  return out;
}

/** Every way to remove cards now. */
export function removals(t: Table): Step[] {
  const all = places(t);
  const out: Step[] = [];
  for (let i = 0; i < all.length; i++) {
    const a = cardAt(t, all[i]);
    if (isKing(a)) {
      out.push([all[i]]);
      continue;
    }
    for (let j = i + 1; j < all.length; j++)
      if (pairs(a, cardAt(t, all[j]))) out.push([all[i], all[j]]);
  }
  return out;
}

export const canDraw = (t: Table) => t.stock.length > 0 || (t.passes > 0 && t.waste.length > 0);

function take(t: Table, p: number): number {
  if (p === STOCK) return t.stock.pop()!;
  if (p === WASTE) return t.waste.pop()!;
  const c = t.cards[p];
  t.cards[p] = GONE;
  return c;
}
function put(t: Table, p: number, c: number) {
  if (p === STOCK) t.stock.push(c);
  else if (p === WASTE) t.waste.push(c);
  else t.cards[p] = c;
}
function turn(t: Table) {
  if (t.stock.length) t.waste.push(t.stock.pop()!);
  else {
    t.stock = t.waste.reverse();
    t.waste = [];
    t.passes--;
  }
}

/** Makes a legal step on a bare table. */
export function step(t: Table, m: Step) {
  if (m[0] === DRAW) turn(t);
  else for (const p of m) take(t, p);
}

const isPlace = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= WASTE;

/** A rank with its article, such as "an 8". */
export const one = (v: number) => `${v === 1 || v === 8 ? 'an' : 'a'} ${letter(v)}`;

export function play(s: State, m: unknown) {
  if (!Array.isArray(m) || m.length < 1 || m.length > 2 || !m.every(isPlace))
    refuse('Pick cards on the table');
  const [a, b] = m as number[];
  for (const p of m as number[]) {
    if (p < SIZE && s.cards[p] === GONE) refuse('That card is gone');
    if (cardAt(s, p) === GONE) refuse(p < SIZE ? 'That card is covered' : 'That pile is empty');
  }
  const c = cardAt(s, a);
  if (m.length === 1) {
    if (!isKing(c)) refuse('Only a king goes alone');
    s.past.push(a | (take(s, a) << 5));
  } else {
    if (a === b) refuse('Pick two different cards');
    const d = cardAt(s, b);
    if (isKing(c) || isKing(d)) refuse('A king goes alone');
    if (!pairs(c, d))
      refuse(`${letter(value(c))} and ${letter(value(d))} make ${value(c) + value(d)}`);
    take(s, a);
    take(s, b);
    s.past.push((a | (c << 5) | (b << 11) | (d << 16)) + 2 ** 22);
  }
  follow(s, m as number[]);
}

/** Keeps the found line while play follows it. */
function follow(s: State, m: Step) {
  const next = s.line[0];
  if (next && next.length === m.length && next.every((p) => m.includes(p))) s.line.shift();
  else if (next) s.line = [];
  s.hint = null;
}

export function draw(s: State) {
  if (!canDraw(s)) refuse(s.waste.length ? 'No passes left' : 'The stock is empty');
  s.past.push(s.stock.length ? -1 : -2);
  const led = s.hint?.[0] === DRAW;
  turn(s);
  follow(s, [DRAW]);
  // A hint to draw stays on until the wanted card turns up.
  if (led) s.hint = (s.line[0] ?? planned(s))?.slice() ?? null;
}

export function undo(s: State) {
  const e = s.past.pop();
  if (e === undefined) refuse('Nothing to undo');
  if (e === -1) s.stock.push(s.waste.pop()!);
  else if (e === -2) {
    s.waste = s.stock.reverse();
    s.stock = [];
    s.passes++;
  } else {
    put(s, e & 31, (e >> 5) & 63);
    if (e >= 2 ** 22) put(s, (e >> 11) & 31, (e >> 16) & 63);
  }
  s.line = [];
  s.hint = null;
}

export function restart(s: State) {
  if (!s.past.length) refuse('This is the start of the deal');
  Object.assign(s, lay(s.deal), { past: [], line: [], hint: null });
}

/** Whether no card in the pyramid can be removed from here on. */
export function stuck(t: Table): boolean {
  if (!left(t)) return false;
  const free = places(t)
    .filter((p) => p < SIZE)
    .map((p) => t.cards[p]);
  const reach = t.passes > 0 ? t.stock.concat(t.waste) : t.stock.concat(t.waste.slice(-1));
  for (let i = 0; i < free.length; i++) {
    const c = free[i];
    if (isKing(c)) return false;
    for (let j = i + 1; j < free.length; j++) if (pairs(c, free[j])) return false;
    if (reach.some((x) => pairs(c, x))) return false;
  }
  return true;
}

// Advice

/** How much removing these cards helps, judging only by what shows. */
export function worth(t: Table, m: Step): number {
  let v = m.length === 1 ? 100 : 10;
  for (const p of m) {
    if (p >= SIZE) {
      v += p === WASTE ? 4 : 3;
      continue;
    }
    v += 12 + SPOTS[p].row;
    for (const u of UNDER[p]) {
      const o = COVERS[u][0] === p ? COVERS[u][1] : COVERS[u][0];
      v += t.cards[o] === GONE || m.includes(o) ? 8 : 3;
    }
    // A card with few partners left is worth spending a partner on.
    const want = 13 - value(t.cards[p]);
    for (let i = 0; i < SIZE; i++) if (t.cards[i] !== GONE && value(t.cards[i]) === want) v -= 1.5;
  }
  return v;
}

/** The best removal in sight, or null. */
export function advise(t: Table): Step | null {
  let best: Step | null = null;
  let high = -Infinity;
  for (const m of removals(t)) {
    const v = worth(t, m);
    if (v > high) [best, high] = [m, v];
  }
  return best;
}

// The stored plan

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** Removals one letter can choose among. */
const WAYS = 10;

/**
 * The letters for `draws` draws followed by removal `m`, or null when the
 * plan can't hold it. Each letter counts up to five draws and picks one of
 * the first ten removals.
 */
export function lettersFor(t: Table, draws: number, m: Step): string | null {
  const i = removals(t).findIndex((c) => c.length === m.length && c.every((p) => m.includes(p)));
  if (i < 0 || i >= WAYS) return null;
  let out = '';
  for (; draws > 5; draws -= 6) out += ABC[60];
  return out + ABC[draws * WAYS + i];
}

/** Reads a stored deal: a seed, then its plan. */
export function unpack(text: string): [number[], string] {
  const [seed, plan = ''] = text.split(' ');
  return [seeded(seed), plan];
}

const same = (a: number[], b: number[]) => a.length === b.length && a.every((c, i) => c === b[i]);

const onLine = (t: Table, s: Table) =>
  s.passes >= t.passes &&
  t.stock.length === s.stock.length &&
  t.waste.length === s.waste.length &&
  same(t.cards, s.cards) &&
  same(t.stock, s.stock) &&
  same(t.waste, s.waste);

/** The planned step when the table lies on the stored line. */
export function planned(s: State): Step | null {
  const t = lay(s.deal);
  for (let i = 0; i < s.plan.length; i++) {
    const k = ABC.indexOf(s.plan[i]);
    for (let n = k === 60 ? 6 : (k / WAYS) | 0; n > 0; n--) {
      if (onLine(t, s)) return [DRAW];
      turn(t);
    }
    if (k === 60) continue;
    const m = removals(t)[k % WAYS];
    if (!m) return null;
    if (onLine(t, s)) return m;
    step(t, m);
  }
  return null;
}

/** Shows the next step of a winning line, or a sensible move when `solve` finds none. */
export function hint(s: State, solve: (t: Table) => Step[] | null) {
  if (s.hint) return;
  let m: Step | null = s.line[0] ?? planned(s);
  if (!m) {
    s.line = solve(s) ?? [];
    m = s.line[0] ?? advise(s) ?? (canDraw(s) && !stuck(s) ? [DRAW] : null);
  }
  if (!m) refuse('No good move from here. Try undoing a few moves.');
  s.hint = m.slice();
  s.hints++;
}

export function see(s: State): View {
  return {
    cards: s.cards,
    stock: s.stock.slice(-1),
    spare: Math.max(0, s.stock.length - 1),
    waste: s.waste,
    passes: s.passes,
    back: s.past.length > 0,
    stuck: !s.over && stuck(s),
    hints: s.hints,
    hint: s.hint,
    level: s.level,
  };
}

export function outcome(s: State): Result | null {
  const n = left(s);
  if (!n) return solved(s.hints, 'Pyramid cleared');
  return s.over ? { winners: [], label: `Cleared ${SIZE - n} of 28 cards` } : null;
}
