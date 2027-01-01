import { bestOf, type Random, type Seat, type Strength, sample } from 'zolvery';
import {
  DRAW,
  KINDS,
  PRIZE,
  ROUNDS,
  SIZE,
  type State,
  SUPPLY,
  score,
  splits,
  splitter,
} from './rules';

/** Both collections in one list: seat 0's four counts, then seat 1's. */
type Held = number[];

const TOTAL = SUPPLY.reduce((a, b) => a + b, 0);
/** Tokens of each kind a determined player can expect per remaining split. */
const PACE = SUPPLY.map((n) => (n / TOTAL) * 3.2);

/** What `n` tokens of kind `k` are worth with `left` splits to come, counting part-filled sets. */
function worthOf(k: number, n: number, left: number) {
  const size = SIZE[k];
  const part = n % size;
  const v = ((n - part) / size) * PRIZE[k];
  if (!part || left <= 0) return v;
  const odds = (left * PACE[k] - (size - part) + 1.5) / 3;
  return odds > 0 ? v + PRIZE[k] * (part / size) * Math.min(1, odds) : v;
}

type Table = number[][];
const tables: Table[] = [];
function tableFor(left: number): Table {
  tables[left] ??= KINDS.map((k) =>
    Array.from({ length: SUPPLY[k] + 5 }, (_, n) => worthOf(k, n, left)),
  );
  return tables[left];
}
const value = (h: Held, s: number, t: Table) => {
  const o = s * 4;
  return t[0][h[o]] + t[1][h[o + 1]] + t[2][h[o + 2]] + t[3][h[o + 3]];
};

interface Offer {
  at: number[];
  piles: number[][];
}

const cut = (draw: readonly number[], at: number[]): Offer => ({
  at,
  piles: [draw.filter((_, i) => at.includes(i)), draw.filter((_, i) => !at.includes(i))],
});

const known = new Map<string, Offer[]>();
function offers(draw: number[]) {
  const key = draw.join('');
  let list = known.get(key);
  if (!list) {
    list = splits(draw).map((at) => cut(draw, at));
    known.set(key, list);
  }
  return list;
}

function give(h: Held, by: Seat, piles: number[][], p: number, d = 1) {
  const a = piles[p];
  const b = piles[1 - p];
  for (let i = 0; i < a.length; i++) h[4 - by * 4 + a[i]] += d;
  for (let i = 0; i < b.length; i++) h[by * 4 + b[i]] += d;
}

/** The picker's lead if they take pile `p`. */
function after(h: Held, by: Seat, piles: number[][], p: number, t: Table) {
  give(h, by, piles, p);
  const v = value(h, 1 - by, t) - value(h, by, t);
  give(h, by, piles, p, -1);
  return v;
}

/** The picker's best answer to an offer, and their lead after it. */
function answer(h: Held, by: Seat, piles: number[][], t: Table) {
  const a = after(h, by, piles, 0, t);
  const b = after(h, by, piles, 1, t);
  return a >= b ? { p: 0, v: a } : { p: 1, v: b };
}

/** Plays out the rest of the game and returns seat 0's lead. */
function playout(from: Held, round: number, deck: Offer[][]) {
  const h = from.slice();
  for (let r = round; r < ROUNDS; r++) {
    const by = splitter(r);
    const t = tableFor(ROUNDS - r - 1);
    let low = Infinity;
    let pick: Offer | null = null;
    let p = 0;
    for (const o of deck[r - round]) {
      const a = answer(h, by, o.piles, t);
      if (a.v < low) {
        low = a.v;
        pick = o;
        p = a.p;
      }
    }
    give(h, by, pick!.piles, p);
  }
  return score(h.slice(0, 4)) - score(h.slice(4));
}

export type Choice = ['split', number[]] | ['take', number];

export function choose(s: State, seat: Seat, strength: Strength, random: Random): Choice {
  const by = splitter(s.round);
  const left = ROUNDS - s.round - 1;
  const h = [...s.held[0], ...s.held[1]];
  const t = tableFor(left);
  const all = s.piles ? [] : offers(s.draw);

  if (strength === 'hard' && left > 0) {
    const unseen = KINDS.flatMap((k) => Array<number>(s.bag[k]).fill(k));
    const world = (r: Random) => {
      const deck = [...s.next, ...r.shuffle(unseen)];
      return Array.from({ length: left }, (_, i) =>
        offers(deck.slice(i * DRAW, i * DRAW + DRAW).sort((a, b) => a - b)),
      );
    };
    const sign = seat === 0 ? 1 : -1;
    const play = (deck: Offer[][], piles: number[][], p: number) => {
      give(h, by, piles, p);
      const d = sign * playout(h, s.round + 1, deck);
      give(h, by, piles, p, -1);
      return d + Math.sign(d) * 2;
    };
    // About the same work however many splits remain.
    const rounds = (n: number) => Math.max(10, Math.min(40, Math.floor(900 / left / n)));
    if (s.piles) {
      const piles = s.piles;
      const found = sample({
        moves: [0, 1],
        world,
        playout: (deck, p) => play(deck, piles, p),
        random,
        nodes: 2 * rounds(2),
      });
      return ['take', found.move!];
    }
    const found = sample({
      moves: all,
      world,
      playout: (deck, o) => Math.min(play(deck, o.piles, 0), play(deck, o.piles, 1)),
      random,
      nodes: all.length * rounds(all.length * 2),
    });
    return ['split', found.move!.at];
  }

  const easy = strength === 'easy';
  const now = tableFor(0);
  const judge = easy ? t.map((row, k) => row.map((v, n) => (v + now[k][n]) / 2)) : t;
  const noise = easy ? 3.5 : strength === 'medium' ? 1.5 : 0;
  const jitter = () => random.next() * noise;
  if (s.piles) {
    const piles = s.piles;
    return ['take', bestOf([0, 1], (p) => after(h, by, piles, p, judge) + jitter(), random)!];
  }
  const o = bestOf(all, (o) => jitter() - answer(h, by, o.piles, judge).v, random)!;
  return ['split', o.at];
}
