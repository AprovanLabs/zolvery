import { type Result, refuse, whim } from 'zolvery';
import { type Count, ITEMS, type Item, indexOf, KIND, plural } from './cards';

export const TURNS = 14;
export const HAND = 4;
/** The most cards one turn can draw. */
export const MOST = 8;
export const START = 6;
export const SHELF = 5;
/** Unspent coins kept for the next turn. */
export const KEEP = 2;
export const PASS = -1;

/** A bakery in progress. Cards in piles are places in `own`. */
export interface Bakery {
  /** The items on sale, as places in ITEMS. */
  shelf: number[];
  /** Every card held, as a place in ITEMS, or -1 once it has left. */
  own: number[];
  /** Top card first. */
  deck: number[];
  used: number[];
  hand: number[];
  /** The order the next shuffle gives every card, settled when the turn begins. */
  next: number[];
  /** From 1. The last turn is played out at once. */
  turn: number;
  /** Coins to spend, kept ones included. */
  coins: number;
  /** Coins kept from the turn before. */
  kept: number;
  score: number;
  /** Coins and points each card in hand gave. */
  gave: [number, number][];
  shuffles: number;
  seed: number;
  /** Points each item on the shelf has earned. */
  earned: number[];
  /** Whether the newest card was bought last turn. */
  fresh: boolean;
}

export interface State extends Bakery {
  /** A good score for this shelf. */
  par: number;
  /** Choices so far, kept where they can be taken back. */
  path: number[] | null;
}

export interface View extends Bakery {
  par: number;
  undo: boolean;
}

export function copy(b: Bakery): Bakery {
  return {
    shelf: b.shelf,
    own: b.own.slice(),
    deck: b.deck.slice(),
    used: b.used.slice(),
    hand: b.hand,
    next: b.next,
    turn: b.turn,
    coins: b.coins,
    kept: b.kept,
    score: b.score,
    gave: b.gave,
    shuffles: b.shuffles,
    seed: b.seed,
    earned: b.earned,
    fresh: b.fresh,
  };
}

/**
 * The order of every owned card in one shuffle. Each kind of card is spread
 * evenly through the pile. A card's place within its kind depends only on the
 * day and on when it was bought, so players who buy alike draw alike.
 */
export function order(own: readonly number[], seed: number, round: number): number[] {
  const groups: number[][] = [[], [], [], []];
  const key: number[] = [];
  for (let i = 0; i < own.length; i++) {
    if (own[i] < 0) continue;
    key[i] = whim(seed, round, i);
    groups[KIND[own[i]]].push(i);
  }
  const at: number[] = [];
  const all: number[] = [];
  for (let g = 0; g < 4; g++) {
    const list = groups[g];
    if (!list.length) continue;
    // Dearer cards of a kind take turns between the halves of the pile.
    list.sort((a, b) => ITEMS[own[b]].cost - ITEMS[own[a]].cost || key[a] - key[b] || a - b);
    const m = list.length;
    const half = Math.ceil(m / 2);
    const shift = whim(seed, round, 100 + g);
    for (let j = 0; j < m; j++) {
      const slot = (j >> 1) + (j & 1 ? half : 0);
      at[list[j]] = (slot + shift) / m + key[list[j]] * 1e-3;
      all.push(list[j]);
    }
  }
  return all.sort((a, b) => at[a] - at[b] || a - b);
}

function deal(b: Bakery) {
  const hand: number[] = [];
  let want = HAND;
  let top = 0;
  while (hand.length < want && hand.length < MOST) {
    if (top === b.deck.length) {
      if (!b.used.length) break;
      const inside: boolean[] = [];
      for (const i of b.used) inside[i] = true;
      b.deck = b.next.filter((i) => inside[i]);
      b.used = [];
      b.shuffles++;
      top = 0;
    }
    const i = b.deck[top++];
    hand.push(i);
    want += ITEMS[b.own[i]].draw ?? 0;
  }
  b.deck = b.deck.slice(top);
  b.hand = hand;
}

export interface Tally {
  kinds: number[];
  same: number[];
  total: number;
}

export function tally(own: readonly number[]): Tally {
  const t: Tally = { kinds: [0, 0, 0, 0], same: [], total: 0 };
  for (const c of own) {
    if (c < 0) continue;
    t.kinds[KIND[c]]++;
    t.total++;
    t.same[c] = (t.same[c] ?? 0) + 1;
  }
  return t;
}

/** How many times an item's bonus pays for `n` counted. */
export function times(it: Item, n: number) {
  const x = it.bonus!;
  if (x.least !== undefined) return n >= x.least ? 1 : 0;
  if (x.most !== undefined) return n <= x.most ? 1 : 0;
  return x.every ? Math.floor(n / x.every) : n;
}

/** The count of something owned, or -1 for something in hand. */
export function owned(count: Count, t: Tally, c: number): number {
  switch (count) {
    case 'ownTools':
      return t.kinds[1];
    case 'ownRecipes':
      return t.kinds[3];
    case 'ownSame':
      return t.same[c] ?? 0;
    case 'own':
      return t.total;
  }
  return -1;
}

/** The kind a bonus counts in hand, or -1. */
export const counted = (count: Count) =>
  count === 'tools' ? 1 : count === 'helpers' ? 2 : count === 'recipes' ? 3 : -1;

/** What a hand of items gives. */
export function yieldOf(hand: readonly number[], t: Tally) {
  const kinds = [0, 0, 0, 0];
  let glaze = 0;
  for (const c of hand) {
    kinds[KIND[c]]++;
    glaze += ITEMS[c].glaze ?? 0;
  }
  const gave: [number, number][] = [];
  let coins = 0;
  let points = 0;
  let later = false;
  for (const c of hand) {
    const it = ITEMS[c];
    const g: [number, number] = [it.coins ?? 0, it.points ?? 0];
    if (KIND[c] === 3) g[1] += glaze;
    const x = it.bonus;
    if (x) {
      const k = counted(x.count);
      let n = 0;
      if (k >= 0) n = kinds[k] - (KIND[c] === k ? 1 : 0);
      else if (x.count === 'hand') n = hand.length;
      else if (x.count === 'coins') later = true;
      else n = owned(x.count, t, c);
      g[x.gives === 'coins' ? 0 : 1] += x.n * times(it, n);
    }
    coins += g[0];
    points += g[1];
    gave.push(g);
  }
  if (later)
    for (let i = 0; i < hand.length; i++) {
      const it = ITEMS[hand[i]];
      if (it.bonus?.count !== 'coins') continue;
      const more = it.bonus.n * times(it, coins);
      gave[i][1] += more;
      points += more;
    }
  return { coins, points, gave };
}

function serve(b: Bakery, keep: boolean) {
  deal(b);
  b.next = order(b.own, b.seed, b.shuffles + 1);
  const y = yieldOf(
    b.hand.map((i) => b.own[i]),
    tally(b.own),
  );
  b.coins = y.coins + b.kept;
  b.score += y.points;
  b.gave = y.gave;
  if (keep)
    b.hand.forEach((i, j) => {
      const at = b.shelf.indexOf(b.own[i]);
      if (at >= 0) b.earned[at] += y.gave[j][1];
    });
}

export function open(shelf: number[], seed: number): Bakery {
  const own = Array<number>(START).fill(0);
  const b: Bakery = {
    shelf,
    own,
    deck: order(own, seed, 0),
    used: [],
    hand: [],
    next: [],
    turn: 1,
    coins: 0,
    kept: 0,
    score: 0,
    gave: [],
    shuffles: 0,
    seed,
    earned: shelf.map(() => 0),
    fresh: false,
  };
  serve(b, true);
  return b;
}

export const over = (b: Bakery) => b.turn >= TURNS;
/** Coins kept for next turn after `pick`. */
export const keeps = (b: Bakery, pick: number) =>
  Math.min(KEEP, b.coins - (pick === PASS ? 0 : ITEMS[b.shelf[pick]].cost));

export const affords = (b: Bakery, pick: number) => ITEMS[b.shelf[pick]].cost <= b.coins;

/** Choices open now: places on the shelf, then PASS. */
export function choices(b: Bakery): number[] {
  const out: number[] = [];
  for (let i = 0; i < b.shelf.length; i++) if (affords(b, i)) out.push(i);
  out.push(PASS);
  return out;
}

/** Buys the card at `pick` on the shelf, or nothing, and plays the next turn. */
export function step(b: Bakery, pick: number, keep = false) {
  b.kept = keeps(b, pick);
  for (const i of b.hand) {
    if (ITEMS[b.own[i]].once) b.own[i] = -1;
    else b.used.push(i);
  }
  b.fresh = pick !== PASS;
  if (b.fresh) {
    b.deck.unshift(b.own.length);
    b.own.push(b.shelf[pick]);
  }
  b.turn++;
  serve(b, keep);
}

/** The bakery one turn on, after `pick`. */
export function after(b: Bakery, pick: number): Bakery {
  const n = copy(b);
  step(n, pick);
  return n;
}

export const gained = (b: Bakery) => b.gave.reduce((sum, g) => sum + g[1], 0);

// Stored shelves

export interface Day {
  shelf: number[];
  seed: number;
  par: number;
}

export const writeDay = (d: Day) =>
  `${d.shelf.map((c) => ITEMS[c].id).join(',')} ${d.seed} ${d.par}`;

export function readDay(text: unknown): Day {
  if (typeof text !== 'string' || text.length > 200)
    throw new Error('A shelf is a short line of text');
  const [names = '', seed = '', par = '0', ...rest] = text.trim().split(/\s+/);
  const shelf = names.split(',').map(indexOf);
  if (shelf.length !== SHELF || shelf.some((c) => c < 1) || new Set(shelf).size !== SHELF)
    throw new Error('A shelf lists five different cards');
  if (rest.length || !/^\d{1,9}$/.test(seed) || !/^\d{1,4}$/.test(par))
    throw new Error('After the cards come a shuffle number and a target score');
  return { shelf, seed: Number(seed), par: Number(par) };
}

// Moves

export function start(d: Day, free: boolean): State {
  return { ...open(d.shelf, d.seed), par: d.par, path: free ? [] : null };
}

export function choose(s: State, pick: unknown) {
  if (over(s)) refuse('The bakery is closed');
  if (pick !== PASS) {
    if (typeof pick !== 'number' || !Number.isInteger(pick) || pick < 0 || pick >= SHELF)
      refuse('Pick a card on the shelf');
    const it = ITEMS[s.shelf[pick]];
    if (it.cost > s.coins) refuse(`${it.name} costs ${plural(it.cost, 'coin')}`);
  }
  step(s, pick as number, true);
  s.path?.push(pick as number);
}

export function undo(s: State): State {
  if (!s.path) refuse("There's no going back in the daily bakery");
  if (!s.path.length) refuse('Nothing to undo');
  const back = start(s, true);
  for (const p of s.path.slice(0, -1)) choose(back, p);
  return back;
}

/** Cards that could come up next turn, whatever is bought. */
function inSight(b: Bakery): Set<number> {
  const seen = new Set<number>();
  if (over(b)) return seen;
  for (let p = PASS; p < SHELF; p++) for (const i of after(b, p).hand) seen.add(i);
  return seen;
}

/** Keeps the order of cards in sight and scrambles the rest. */
function veil(list: number[], seen: Set<number>, own: number[], guess: number) {
  const hidden = order(own, guess, 50).filter((i) => list.includes(i) && !seen.has(i));
  return [...list.filter((i) => seen.has(i)), ...hidden];
}

export function see(s: State): View {
  const seen = inSight(s);
  const guess = s.turn * 7919 + s.score;
  const { path, par, ...b } = s;
  return {
    ...b,
    deck: veil(b.deck, seen, b.own, guess),
    used: b.used.slice().sort((x, y) => x - y),
    next: veil(b.next, seen, b.own, guess),
    seed: guess,
    par,
    undo: !!path?.length,
  };
}

export const outcome = (b: Bakery): Result | null =>
  over(b) ? { winners: [0], label: `Baked ${plural(b.score, 'point')}` } : null;
