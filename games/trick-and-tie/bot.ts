import { type PlayingCard, type Random, type Seat, type Strength, whim } from 'zolvery';
import { GOAL, HAND, pending, power, toPlay, tricksOf, type View } from './rules';

type Move = ['play', PlayingCard] | ['dare'] | ['accept'] | ['fold'];

const sign = (d: number) => (d > 0 ? 1 : d < 0 ? -1 : 0);

/** Outcome for the holder of `a`, from -1 to 1, with both hands known. `led` is 0 on a lead. */
function solve(a: number[], b: number[], mine: boolean, led: number, diff: number): number {
  const left = mine ? a.length : b.length;
  if (Math.abs(diff) > left || !left) return sign(diff);
  const hand = mine ? a : b;
  let best = mine ? -2 : 2;
  for (let i = 0; i < hand.length; i++) {
    const c = hand[i];
    const rest = hand.length === 1 ? [] : hand.filter((_, j) => j !== i);
    const na = mine ? rest : a;
    const nb = mine ? b : rest;
    let v: number;
    if (!led) v = solve(na, nb, !mine, c, diff);
    else {
      const d = mine ? sign(c - led) : sign(led - c);
      v = solve(na, nb, d ? d > 0 : !mine, 0, diff + d);
    }
    if (mine ? v > best : v < best) best = v;
    if (best === (mine ? 1 : -1)) break;
  }
  return best;
}

/** Chance of winning the match from here. */
function odds(me: number, them: number): number {
  if (me >= GOAL) return 1;
  if (them >= GOAL) return 0;
  return 0.5 * odds(me + 1, them) + 0.5 * odds(me, them + 1);
}
const ODDS: number[][] = [];
for (let i = 0; i <= GOAL; i++) {
  ODDS[i] = [];
  for (let j = 0; j <= GOAL; j++) ODDS[i][j] = odds(i, j);
}

interface Guess {
  hand: number[];
  weight: number;
}

export function choose(v: View, me: Seat, strength: Strength, random: Random): Move {
  const them = 1 - me;
  const mine = v.cards.map(power);
  const led = v.trick.length ? power(v.trick[0].card) : 0;
  const leads = toPlay(v) === me;
  const diff = tricksOf(v.done, me) - tricksOf(v.done, them);
  const us = v.scores[me];
  const it = v.scores[them];
  const card = (p: number): Move => ['play', v.cards[mine.indexOf(p)]];

  if (strength === 'easy') {
    const top = mine[mine.length - 1];
    if (pending(v))
      return [it === GOAL - 1 || top >= 13 || random.next() < 0.3 ? 'accept' : 'fold'];
    if (
      v.dare === null &&
      (it === GOAL - 1 ? random.next() < 0.5 : random.next() < (top >= 15 ? 0.4 : 0.04))
    )
      return ['dare'];
    return ['play', random.pick(v.cards)];
  }

  // Guess their hand, leaning toward the kind of hand that would have played this way.
  const seen = new Map<number, number>();
  const note = (c: PlayingCard) => seen.set(power(c), (seen.get(power(c)) ?? 0) + 1);
  v.cards.forEach(note);
  for (const p of [...v.done.flatMap((t) => t.plays), ...v.trick]) note(p.card);
  const pool: number[] = [];
  for (let p = 4; p <= 16; p++) for (let k = seen.get(p) ?? 0; k < 4; k++) pool.push(p);
  const size = HAND - v.done.length - (leads && led ? 1 : 0);
  const hard = strength === 'hard';
  const theirDare = v.dare === them;
  const theirAccept = v.dare === me && v.accepted;
  const guesses: Guess[] = [];
  const n = hard ? 120 : 40;
  for (let g = 0; g < n; g++) {
    const hand: number[] = [];
    const used: number[] = [];
    while (hand.length < size) {
      const k = random.int(0, pool.length - 1);
      if (!used.includes(k)) {
        used.push(k);
        hand.push(pool[k]);
      }
    }
    hand.sort((x, y) => x - y);
    const avg = hand.reduce((x, y) => x + y, 0) / size;
    let weight = 1;
    if (theirDare && us < GOAL - 1) weight = 0.15 + Math.max(0, (avg - 9) / 4) ** 2;
    else if (theirAccept && it < GOAL - 1) weight = 0.3 + Math.max(0, (avg - 8) / 5) ** 2;
    else if (v.done.length) weight = 1 + Math.max(0, 12 - avg) / 6;
    guesses.push({ hand, weight });
  }
  const total = guesses.reduce((x, g) => x + g.weight, 0);

  /** Chances of a win, a draw, and a loss. */
  const chances = (judge: (g: number[]) => number) => {
    const out = [0, 0, 0];
    for (const g of guesses) out[1 - judge(g.hand)] += g.weight / total;
    return out;
  };
  const plain = (c: number[]) =>
    c[0] * ODDS[us + 1][it] + c[1] * ODDS[us][it] + c[2] * ODDS[us][it + 1];
  const dared = (c: number[]) => c[0] + c[1] * ODDS[us][it];
  const gain = ODDS[us + 1][it];
  const loss = ODDS[us][it + 1];

  if (pending(v)) {
    if (it === GOAL - 1) return ['accept'];
    const c = chances((g) => solve(mine, g, leads, led, diff));
    // Giving way every time invites more dares, so lean a little toward accepting.
    const lean = 0.03 + (whim(v.hand, me, mine[0], mine.length) - 0.5) * 0.04;
    return [dared(c) + lean >= loss ? 'accept' : 'fold'];
  }

  let pick = mine[0];
  let best = -1;
  let odds0 = [0, 0, 0];
  for (const p of new Set(mine)) {
    const rest = mine.slice();
    rest.splice(rest.indexOf(p), 1);
    const c = chances((g) => {
      if (!led) return solve(rest, g, false, p, diff);
      const d = sign(p - led);
      return solve(rest, g, d > 0, 0, diff + d);
    });
    const score = (v.accepted ? dared(c) : plain(c)) + (c[0] - c[2]) * 0.01;
    if (score > best + 1e-9) {
      best = score;
      pick = p;
      odds0 = c;
    }
  }
  if (v.dare !== null) return card(pick);

  // Whether to dare.
  const mood = whim(v.hand, me, mine[0] * 31 + mine[mine.length - 1], us * 7 + it);
  if (it === GOAL - 1) return odds0[2] > 0.05 || mine.length === 1 ? ['dare'] : card(pick);
  if (us === GOAL - 1) return card(pick);
  const edge = odds0[0] - odds0[2];
  const bold = (hard ? 0.55 : 0.65) + (us - it) * 0.04 + (mood - 0.5) * 0.2;
  if (edge > bold) return ['dare'];
  // Now and then, a bluff.
  const bluff = hard ? 0.1 + (it - us) * 0.03 : 0.05;
  if (edge < -0.3 && mine.length > 1 && mood < bluff) return ['dare'];
  if (hard && edge > 0.2 && dared(odds0) > plain(odds0) + 0.12 && gain < 0.9 && mood < 0.5)
    return ['dare'];
  return card(pick);
}
