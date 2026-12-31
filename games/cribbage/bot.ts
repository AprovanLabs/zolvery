import {
  aceLow,
  bestOf,
  combinations,
  deck,
  type PlayingCard,
  type Random,
  type Seat,
  type Strength,
  sample,
} from 'zolvery';
import { open, type View } from './rules';
import { pegPoints, pip, worth } from './score';

export type Choice = ['lay', PlayingCard[]] | ['play', PlayingCard];

const DECK = deck('standard');

/** Roughly what two cards add to an average crib. */
function cribValue(a: PlayingCard, b: PlayingCard) {
  const x = Math.min(aceLow(a), aceLow(b));
  const y = Math.max(aceLow(a), aceLow(b));
  let v = 0;
  if (x === y) v += 3.5;
  if (pip(x) + pip(y) === 15) v += 3;
  if (x === 5 || y === 5) v += 1.6;
  if (y - x === 1) v += 1.2;
  else if (y - x === 2) v += 0.7;
  if (x === 11) v += 0.4;
  if (y === 11) v += 0.4;
  if (a[1] === b[1]) v += 0.2;
  if (y === 13 && y - x > 2) v -= 0.5;
  if (x === 1 && y - x > 4) v -= 0.4;
  return v;
}

function discard(v: View, seat: Seat, strength: Strength, random: Random): PlayingCard[] {
  const mine = seat === v.dealer;
  const unseen = DECK.filter((c) => !v.cards.includes(c));
  // One starter of each rank, weighted by how many are left.
  const cuts: [PlayingCard, number][] = [];
  for (let r = 1; r <= 13; r++) {
    const of = unseen.filter((c) => aceLow(c) === r);
    if (of.length) cuts.push([random.pick(of), of.length]);
  }
  const options = combinations(v.cards, 2).map((gave) => {
    const keep = v.cards.filter((c) => !gave.includes(c));
    let total = 0;
    for (const [cut, n] of cuts) total += n * worth(keep, cut);
    let score = total / unseen.length;
    if (strength !== 'easy') score += (mine ? 0.8 : -0.8) * cribValue(gave[0], gave[1]);
    score += random.next() * (strength === 'easy' ? 6 : strength === 'medium' ? 2.5 : 0.2);
    return { gave, score };
  });
  return bestOf(options, (o) => o.score, random)!.gave;
}

interface Pegging {
  hands: number[][];
  seq: number[];
  total: number;
  turn: number;
  net: number;
}

const fits = (p: Pegging, i: number) => p.hands[i].filter((r) => p.total + pip(r) <= 31);

function advance(p: Pegging, r: number, me: number) {
  const i = p.turn;
  const o = 1 - i;
  p.hands[i].splice(p.hands[i].indexOf(r), 1);
  p.seq.push(r);
  p.total += pip(r);
  let got = pegPoints(p.seq, p.total);
  const theirs = fits(p, o).length > 0;
  const mine = fits(p, i).length > 0;
  if (theirs) p.turn = o;
  else if (!mine) {
    if (p.total < 31) got += 1;
    p.seq = [];
    p.total = 0;
    p.turn = p.hands[o].length ? o : i;
  }
  p.net += i === me ? got : -got;
}

/** A quick choice: take points, else shed high cards. */
function greedy(p: Pegging) {
  const list = fits(p, p.turn);
  let best = list[0];
  let top = -1;
  for (const r of list) {
    p.seq.push(r);
    const s = pegPoints(p.seq, p.total + pip(r)) * 20 + r;
    p.seq.pop();
    if (s > top) {
      top = s;
      best = r;
    }
  }
  return best;
}

function choose(v: View, seat: Seat, strength: Strength, random: Random): PlayingCard {
  const seq = open(v.pegs).map((p) => aceLow(p.card));
  const total = seq.reduce((t, r) => t + pip(r), 0);
  const moves = v.cards.filter((c) => total + pip(aceLow(c)) <= 31);
  if (moves.length === 1) return moves[0];
  const now = (c: PlayingCard) => {
    const r = aceLow(c);
    return pegPoints([...seq, r], total + pip(r));
  };
  const win = moves.find((c) => v.scores[seat] + now(c) >= v.target);
  if (win) return win;

  const seen = new Set<PlayingCard>([...v.cards, ...v.gave, ...v.pegs.map((p) => p.card)]);
  if (v.starter) seen.add(v.starter);
  const unseen = DECK.filter((c) => !seen.has(c)).map(aceLow);
  const mine = v.cards.map(aceLow);
  const theirs = v.left[1 - seat];

  if (strength === 'hard') {
    const res = sample<number[], PlayingCard>({
      moves,
      random,
      nodes: 160,
      world: (rnd) => rnd.shuffle(unseen).slice(0, theirs),
      playout: (world, c) => {
        const hands = [mine.slice(), mine.slice()];
        hands[1 - seat] = world.slice();
        const p: Pegging = { hands, seq: seq.slice(), total, turn: seat, net: 0 };
        advance(p, aceLow(c), seat);
        while (p.hands[0].length || p.hands[1].length) advance(p, greedy(p), seat);
        return p.net;
      },
    });
    return res.move!;
  }

  return bestOf(
    moves,
    (c) => {
      const r = aceLow(c);
      const t = total + pip(r);
      let s = now(c) * 2;
      if (strength === 'easy') return s + random.next() * 6;
      if (theirs && t < 31) {
        const after = [...seq, r];
        let risk = 0;
        for (const o of unseen) if (t + pip(o) <= 31) risk += pegPoints([...after, o], t + pip(o));
        s -= ((risk / unseen.length) * 2 * Math.min(theirs, 3)) / 1.5;
      }
      return s + r * 0.03 + random.next() * 2.5;
    },
    random,
  )!;
}

export function decide(v: View, seat: Seat, strength: Strength, random: Random): Choice {
  return v.phase === 'crib'
    ? ['lay', discard(v, seat, strength, random)]
    : ['play', choose(v, seat, strength, random)];
}
