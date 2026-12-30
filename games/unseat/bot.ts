import {
  bestOf,
  type PlayingCard,
  type Random,
  rankValue,
  type Seat,
  type Strength,
} from 'zolvery';
import { FEWEST, HAND, PACK_RANKS, pileOf, topOf, type View, worth } from './rules';

// Cards are numbered color * 16 + rank so that lookahead stays cheap.
const num = (c: PlayingCard) => pileOf(c) * 16 + rankValue(c);
const color = (c: number) => c >> 4;
const rank = (c: number) => c & 15;

/** Positions looked at per decision, worlds guessed, and depth. */
const EFFORT = {
  medium: { nodes: 400, worlds: 2, depth: 2 },
  hard: { nodes: 3000, worlds: 14, depth: 3 },
};

interface World {
  hands: number[][];
  top: number[];
  pot: number[];
  turn: number;
}

/** A quick judgment of one card. */
function hunch(c: number, top: number[], pot: number[]): number {
  const p = color(c);
  const v = rank(c);
  return v > top[p] ? 10 + pot[p] - v * 0.6 : v * 0.8 - pot[p] * 0.5;
}

/** What the side to move can expect from the piles. */
function outlook(w: World): number {
  const hand = w.hands[w.turn];
  let best = 0;
  let all = 0;
  for (let p = 0; p < 2; p++) {
    all += w.pot[p];
    if (w.pot[p] <= best) continue;
    for (let i = 0; i < hand.length; i++)
      if (color(hand[i]) === p && rank(hand[i]) > w.top[p]) {
        best = w.pot[p];
        break;
      }
  }
  return best - all * 0.3;
}

let nodes = 0;

/** Margin for the side to move. */
function look(w: World, depth: number, alpha: number, beta: number): number {
  nodes++;
  const me = w.turn;
  const hand = w.hands[me];
  const n = hand.length;
  if (!n) return 0;
  if (depth <= 0) return outlook(w);
  let best = -1e9;
  for (let i = 0; i < n; i++) {
    const c = hand[i];
    const p = c >> 4;
    const v = c & 15;
    const top = w.top[p];
    const pot = w.pot[p];
    const gain = v > top ? pot : 0;
    w.top[p] = v;
    w.pot[p] = gain ? v : pot + v;
    hand[i] = hand[n - 1];
    hand.pop();
    w.turn = 1 - me;
    const got = gain - look(w, depth - 1, gain - beta, gain - alpha);
    w.turn = me;
    hand.push(hand[i]);
    hand[i] = c;
    w.top[p] = top;
    w.pot[p] = pot;
    if (got > best) best = got;
    if (got > alpha) alpha = got;
    if (alpha >= beta) break;
  }
  return best;
}

/** Guesses the opponent's hand from what this seat has seen. */
function guesser(v: View, me: Seat) {
  // Unseen cards of each color, by rank.
  const unseen = PACK_RANKS.map(() => [2, 2]);
  const held = PACK_RANKS.map(() => true);
  const theirs = [0, 0];
  const note = (c: PlayingCard) => unseen[rankValue(c) - 2][pileOf(c)]--;
  for (const c of v.cards) note(c);
  for (const pile of v.opening) for (const c of pile) note(c);
  for (const { seat, card } of v.played) {
    note(card);
    if (seat === me) continue;
    held[rankValue(card) - 2] = false;
    theirs[pileOf(card)]++;
  }
  return (random: Random) => {
    let out: number[] = [];
    for (let tries = 0; tries < 6; tries++) {
      out = [];
      const count = theirs.slice();
      for (let r = 0; r < HAND; r++) {
        if (!held[r]) continue;
        const [red, black] = unseen[r];
        const p = random.int(1, red + black) <= red ? 0 : 1;
        count[p]++;
        out.push(p * 16 + r + 2);
      }
      if (count[0] >= FEWEST && count[1] >= FEWEST) break;
    }
    return out;
  };
}

export function choose(v: View, me: Seat, strength: Strength, random: Random): PlayingCard {
  if (v.cards.length === 1) return v.cards[0];
  const hand = v.cards.map(num);
  const top = v.piles.map((p) => rankValue(topOf(p)));
  const pot = v.piles.map(worth);
  const back = (c: number) => v.cards[hand.indexOf(c)];
  const pick = bestOf(hand, (c) => hunch(c, top, pot), random)!;
  if (strength === 'easy') return back(random.next() < 0.35 ? random.pick(hand) : pick);

  const { nodes: limit, worlds, depth } = EFFORT[strength];
  const guess = guesser(v, me);
  // Promising cards first, so that cutoffs come early.
  const order = (list: number[]) =>
    list.slice().sort((a, b) => hunch(b, top, pot) - hunch(a, top, pot));
  const mine = order(hand);
  const left = hand.length * 2 - 1;
  const deep = strength === 'hard' && left <= 6 ? left : depth;
  nodes = 0;
  const sums = mine.map(() => 0);
  for (let k = 0; k < worlds && (k < 2 || nodes < limit); k++) {
    const theirs = order(guess(random));
    for (let i = 0; i < mine.length; i++) {
      const c = mine[i];
      const p = color(c);
      const gain = rank(c) > top[p] ? pot[p] : 0;
      const rest = mine.filter((x) => x !== c);
      const w: World = {
        hands: me ? [theirs, rest] : [rest, theirs],
        top: top.slice(),
        pot: pot.slice(),
        turn: 1 - me,
      };
      w.top[p] = rank(c);
      w.pot[p] = gain ? rank(c) : pot[p] + rank(c);
      sums[i] += gain - look(w, deep, -1e9, 1e9) + (c === pick ? 0.1 : 0);
    }
  }
  return back(mine[sums.indexOf(Math.max(...sums))]);
}
