import {
  dayNumber,
  type PlayingCard,
  type PuzzleBank,
  type Random,
  type Result,
  refuse,
  type Strength,
  type Suit,
} from 'zolvery';

const SUIT_ORDER: Suit[] = ['C', 'D', 'S', 'H'];
const LETTERS = 'A23456789TJQK';
export const rank = (c: number) => c % 13;
export const face = (c: number) => `${LETTERS[c % 13]}${SUIT_ORDER[(c / 13) | 0]}` as PlayingCard;
export const letter = (r: number) => (r === 9 ? '10' : LETTERS[(r + 13) % 13]);
/** One rank apart, with aces between kings and twos. */
export const near = (a: number, b: number) => {
  const d = Math.abs(rank(a) - rank(b));
  return d === 1 || d === 12;
};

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

/** The same deal with ranks shifted and suits swapped. Ranks wrap, so it plays the same. */
export function disguise(d: number[], random: Random): number[] {
  const by = random.int(0, 12);
  const suits = random.shuffle([0, 1, 2, 3]);
  return d.map((c) => suits[(c / 13) | 0] * 13 + ((rank(c) + by) % 13));
}

// The layout

export const SIZE = 28;
export const PEAK_BONUS = 10;
export const SPARE_BONUS = 2;

/** Where each card lies: `x` in half cards and `row` from the top. */
export const SPOTS: { x: number; row: number }[] = [
  ...[3, 9, 15].map((x) => ({ x, row: 0 })),
  ...[2, 4, 8, 10, 14, 16].map((x) => ({ x, row: 1 })),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ x: 1 + i * 2, row: 2 })),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({ x: i * 2, row: 3 })),
];

/** The two cards lying on each card. */
export const COVERS: number[][] = SPOTS.map((a) =>
  SPOTS.flatMap((b, j) => (b.row === a.row + 1 && Math.abs(b.x - a.x) === 1 ? [j] : [])),
);
/** For each card, the cards it lies on. */
export const UNDER: number[][] = SPOTS.map((_, j) =>
  COVERS.flatMap((c, i) => (c.includes(j) ? [i] : [])),
);

/** A cleared card is GONE. A hidden one is HIDDEN in the view. */
export const GONE = -1;
export const HIDDEN = -2;
export const DRAW = -1;

export const open = (t: number[], i: number) => COVERS[i].every((j) => t[j] === GONE);

interface Table {
  cards: number[];
  waste: number[];
  /** Every step taken: a card's place, or DRAW. */
  steps: number[];
  /** Steps before this can't be undone. */
  floor: number;
  strict: boolean;
  level: Strength | null;
  over: boolean;
}
export interface State extends Table {
  /** The next card to draw is last. */
  stock: number[];
}
export interface View extends Table {
  stock: number;
}

export function start(d: number[], level: Strength | null, strict: boolean): State {
  return {
    cards: d.slice(0, SIZE),
    waste: [d[SIZE]],
    stock: d.slice(SIZE + 1),
    steps: [],
    floor: 0,
    strict,
    level,
    over: false,
  };
}

export const left = (t: { cards: number[] }) => t.cards.filter((c) => c !== GONE).length;
export const topOf = (t: { waste: number[] }) => t.waste[t.waste.length - 1];
export const canPlay = (t: { cards: number[]; waste: number[] }, i: number) =>
  t.cards[i] >= 0 && open(t.cards, i) && near(t.cards[i], topOf(t));

export function playable(t: { cards: number[]; waste: number[] }): number[] {
  const out: number[] = [];
  for (let i = 0; i < SIZE; i++) if (canPlay(t, i)) out.push(i);
  return out;
}

/** Points so far. The nth card of a run scores n. */
export function tally(steps: number[], spare: number) {
  let score = 0;
  let run = 0;
  let longest = 0;
  let cleared = 0;
  for (const s of steps) {
    if (s === DRAW) {
      run = 0;
      continue;
    }
    run++;
    cleared++;
    score += run + (s < 3 ? PEAK_BONUS : 0);
    if (run > longest) longest = run;
  }
  const bonus = cleared === SIZE ? spare * SPARE_BONUS : 0;
  return { score: score + bonus, run, longest, cleared, bonus };
}
export const scoreOf = (s: State) => tally(s.steps, s.stock.length).score;

export function play(s: State, i: unknown) {
  if (!Number.isInteger(i) || (i as number) < 0 || (i as number) >= SIZE)
    refuse('Pick a card on the table');
  const at = i as number;
  const c = s.cards[at];
  if (c === GONE) refuse('That card is gone');
  if (!open(s.cards, at)) refuse('That card is covered');
  if (!near(c, topOf(s))) refuse(needs(topOf(s)));
  const reveals = UNDER[at].some((u) => COVERS[u].every((j) => j === at || s.cards[j] === GONE));
  s.cards[at] = GONE;
  s.waste.push(c);
  s.steps.push(at);
  if (s.strict && reveals) s.floor = s.steps.length;
}

export const needs = (c: number) =>
  `This ${letter(rank(c))} needs ${letter(rank(c) - 1)} or ${letter(rank(c) + 1)}`;

export function draw(s: State) {
  const c = s.stock.pop();
  if (c === undefined) refuse('The stock is empty');
  s.waste.push(c);
  s.steps.push(DRAW);
  if (s.strict) s.floor = s.steps.length;
}

export function undo(s: State) {
  if (s.steps.length <= s.floor)
    refuse(
      s.strict && s.steps.length
        ? "A move that showed a new card can't be undone"
        : 'Nothing to undo',
    );
  const at = s.steps.pop()!;
  const c = s.waste.pop()!;
  if (at === DRAW) s.stock.push(c);
  else s.cards[at] = c;
}

export const stuck = (t: { cards: number[]; waste: number[] }, spare: number) =>
  !spare && left(t) > 0 && !playable(t).length;

export function see(s: State): View {
  return {
    ...s,
    cards: s.cards.map((c, i) => (c === GONE || open(s.cards, i) ? c : HIDDEN)),
    stock: s.stock.length,
  };
}

export function outcome(s: State): Result | null {
  const n = left(s);
  if (n && !s.over && !(s.steps.length <= s.floor && stuck(s, s.stock.length))) return null;
  const t = tally(s.steps, s.stock.length);
  const pts = `${t.score} ${t.score === 1 ? 'point' : 'points'}`;
  return n
    ? { winners: [], label: `${pts}, ${t.cleared} of 28 cards cleared` }
    : { winners: [0], label: `${pts}, all three peaks cleared` };
}

/** The card to play next: the start of the longest run in sight. */
export function advise(t: { cards: number[]; waste: number[] }): number | null {
  const cards = t.cards.slice();
  let work = 0;
  const walk = (on: number): number => {
    let best = 0;
    for (let i = 0; i < SIZE && work > 0; i++) {
      const c = cards[i];
      if (c < 0 || !near(c, on) || !open(cards, i)) continue;
      work--;
      cards[i] = GONE;
      let v = 10 + (i < 3 ? 6 : 0);
      for (const u of UNDER[i]) v += open(cards, u) ? 3 : 1;
      v += walk(c);
      cards[i] = c;
      if (v > best) best = v;
    }
    return best;
  };
  let pick: number | null = null;
  let high = -1;
  for (const i of playable(t)) {
    const c = cards[i];
    cards[i] = GONE;
    work = 150;
    let v = (i < 3 ? 6 : 0) + walk(c);
    for (const u of UNDER[i]) v += open(cards, u) ? 3 : 1;
    cards[i] = c;
    if (v > high) [pick, high] = [i, v];
  }
  return pick;
}
