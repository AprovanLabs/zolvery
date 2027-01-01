// Stronger bots try each card in a few imagined deals.
import { deck, type PlayingCard, type Random, rankValue, type Seat, sample } from 'zolvery';
import { handWinner, KOT, type View } from './rules';

// Cards as numbers: suit * 16 + rank.
const PACK = deck();
const code = (c: PlayingCard) => 'CDHS'.indexOf(c[1]) * 16 + rankValue(c);
const CODE: Record<string, number> = {};
for (const c of PACK) CODE[c] = code(c);
const ALL = PACK.map((c) => CODE[c]);
const suit = (c: number) => c >> 4;
const ten = (c: number) => (c & 15) === 10;

interface World {
  hands: number[][];
  trump: number;
  lead: number;
  n: number;
  led: number;
  best: number;
  winner: number;
  pot: number;
  streak: number;
  tens: number[];
  left: number;
}

const worth = (c: number, trump: number) => (c & 15) + (suit(c) === trump ? 20 : 0);
const beats = (c: number, b: number, trump: number) =>
  suit(c) === suit(b) ? c > b : suit(c) === trump;

function step(w: World, c: number) {
  const seat = (w.lead + w.n) & 3;
  const h = w.hands[seat];
  h[h.indexOf(c)] = h[h.length - 1];
  h.pop();
  if (!w.n) {
    w.led = suit(c);
    w.best = c;
    w.winner = seat;
  } else if (beats(c, w.best, w.trump)) {
    w.best = c;
    w.winner = seat;
  }
  if (ten(c)) w.pot++;
  if (++w.n < 4) return;
  w.n = 0;
  w.left--;
  w.lead = w.winner;
  if (w.streak === w.winner || !w.left) {
    w.tens[w.winner & 1] += w.pot;
    w.pot = 0;
    w.streak = -1;
  } else w.streak = w.winner;
}

/** A quick, sensible card for the seat to play. */
function quick(w: World): number {
  const seat = (w.lead + w.n) & 3;
  const h = w.hands[seat];
  if (h.length === 1) return h[0];
  const t = w.trump;
  let follow = false;
  if (w.n) for (const c of h) if (suit(c) === w.led) follow = true;
  let low = -1;
  let high = -1;
  let cheapWin = -1;
  let topWin = -1;
  let gift = -1;
  for (const c of h) {
    if (follow && suit(c) !== w.led) continue;
    const v = worth(c, t);
    const cost = v + (ten(c) ? 50 : 0);
    if (low < 0 || cost < worth(low, t) + (ten(low) ? 50 : 0)) low = c;
    if (!ten(c) && (high < 0 || v > worth(high, t))) high = c;
    if (ten(c)) gift = c;
    if (w.n && beats(c, w.best, t)) {
      if (cheapWin < 0 || v < worth(cheapWin, t)) cheapWin = c;
      if (topWin < 0 || v > worth(topWin, t)) topWin = c;
    }
  }
  if (high < 0) high = low;
  const takes = w.streak === seat;
  if (!w.n) return takes ? high : (high & 15) === 14 && suit(high) !== t ? high : low;
  const last = w.n === 3;
  const friend = (w.winner & 1) === (seat & 1);
  const safe = last || (w.n === 2 && friend) || (w.best & 15) >= 13 || suit(w.best) === t;
  if (friend && safe) {
    if (w.streak === w.winner && gift >= 0 && (last || w.n === 2)) return gift;
    if (!(takes && w.pot && cheapWin >= 0)) return low;
  }
  if (cheapWin < 0) return low;
  const stops = w.streak >= 0 && (w.streak & 1) !== (seat & 1);
  if (takes || (stops && w.pot) || w.pot >= 2 || (cheapWin & 15) >= 13)
    return last ? cheapWin : ten(topWin) ? cheapWin : topWin;
  return low;
}

export function searchCard(
  v: View,
  me: Seat,
  options: PlayingCard[],
  guess: PlayingCard,
  random: Random,
  work: number,
): PlayingCard {
  const trump = 'CDHS'.indexOf(v.trump!);
  const seen = new Set(v.history.map((p) => CODE[p.card]));
  for (const c of v.cards) seen.add(CODE[c]);
  const lacks = [0, 0, 0, 0];
  for (let i = v.dealt * 4; i < v.history.length; i++) {
    const led = suit(CODE[v.history[i - (i % 4)].card]);
    if (suit(CODE[v.history[i].card]) !== led) lacks[v.history[i].seat] |= 1 << led;
  }
  const unseen = ALL.filter((c) => !seen.has(c));
  const size = [0, 1, 2, 3].map((s) => 13 - v.history.filter((p) => p.seat === s).length);
  const order = [0, 1, 2, 3].filter((s) => s !== me).sort((a, b) => lacks[b] - lacks[a]);
  const base: World = {
    hands: [[], [], [], []],
    trump,
    lead: v.trick[0]?.seat ?? me,
    n: v.trick.length,
    led: 0,
    best: 0,
    winner: me,
    pot: v.potTens.length,
    streak: v.streak ?? -1,
    tens: [v.tens[0].length, v.tens[1].length],
    left: 13 - Math.floor(v.history.length / 4),
  };
  v.trick.forEach((p, i) => {
    const c = CODE[p.card];
    if (!i) base.led = suit(c);
    if (!i || beats(c, base.best, trump)) {
      base.best = c;
      base.winner = p.seat;
    }
    if (ten(c)) base.pot++;
  });

  // Of cards side by side in a suit, try only one.
  const sorted = options.slice().sort((a, b) => CODE[a] - CODE[b]);
  const moves = [guess];
  for (const c of sorted) {
    const x = CODE[c];
    const twin = moves.some((m) => {
      const y = CODE[m];
      if (suit(x) !== suit(y) || ten(x) || ten(y)) return false;
      for (let k = Math.min(x, y) + 1; k < Math.max(x, y); k++) if (!seen.has(k)) return false;
      return true;
    });
    if (!twin) moves.push(c);
  }
  if (moves.length === 1) return guess;
  const us = me & 1;
  const rounds = Math.max(2, Math.min(12, Math.floor(work / (moves.length * base.left))));
  return sample({
    moves,
    random,
    nodes: moves.length * rounds,
    world: (r) => {
      const pool = r.shuffle(unseen);
      const hands: number[][] = [[], [], [], []];
      hands[me] = v.cards.map((c) => CODE[c]);
      for (const s of order) {
        for (let i = pool.length - 1; i >= 0 && hands[s].length < size[s]; i--) {
          if (lacks[s] & (1 << suit(pool[i]))) continue;
          hands[s].push(pool[i]);
          pool.splice(i, 1);
        }
        while (hands[s].length < size[s]) hands[s].push(pool.pop()!);
      }
      return { ...base, hands };
    },
    playout: (world, card) => {
      const w = { ...world, hands: world.hands.map((h) => h.slice()), tens: world.tens.slice() };
      step(w, CODE[card]);
      while (w.left && w.tens[0] + w.tens[1] < 4) step(w, quick(w));
      const won = handWinner(w.tens, v.dealer);
      const pts = (w.tens[won] === 4 ? KOT : 1) * (won === us ? 1 : -1);
      return pts + (w.tens[us] - w.tens[1 - us]) * 0.15;
    },
  }).move!;
}
