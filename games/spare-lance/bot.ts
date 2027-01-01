import { bestOf, type Random, type Seat, type Strength } from 'zolvery';
import {
  CARDS,
  CLASHES,
  carried,
  handOf,
  type Lineup,
  leader,
  prizeAt,
  prizesIn,
  ROUNDS,
  roundOf,
  shown,
  spareUsed,
  spareWins,
  stake,
  suggest,
  TOTAL,
  type View,
  wins,
  worth,
} from './rules';

export type Choice = ['arrange', Lineup] | ['play', number] | ['spare', boolean];

const sign = (a: number, b: number) => (wins(a, b) ? 1 : wins(b, a) ? -1 : 0);

/** What a point carried past this round is worth to me. */
function carryOn(v: View, r: number) {
  if (r >= ROUNDS - 1) return 0;
  const next = v.mine!.lineup!.rounds[r + 1];
  const avg = next.reduce((t, c) => t + worth(c), 0) / CLASHES;
  const expected = 5.3 + (v.prizes[r + 1] - 2) * 0.8;
  return Math.max(-0.6, Math.min(0.6, (avg - expected) * 0.2));
}

/** Expected margin over the rest of a round when both sides play at random. */
function rest(a: number[], b: number[], pot: number, prize: number[], after: number): number {
  if (!a.length) return pot * after;
  const at = pot + prize[CLASHES - a.length];
  let sum = 0;
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++) sum += then(a, b, i, j, at, prize, after);
  return sum / (a.length * b.length);
}

function then(
  a: number[],
  b: number[],
  i: number,
  j: number,
  at: number,
  prize: number[],
  after: number,
) {
  const w = sign(a[i], b[j]);
  const ra = a.filter((_, k) => k !== i);
  const rb = b.filter((_, k) => k !== j);
  return w * at + rest(ra, rb, w ? 0 : at, prize, after);
}

/** Guesses at the other player's lineup that fit what they have shown. */
function guesses(v: View, me: Seat, n: number, random: Random): Lineup[] {
  const foe = 1 - me;
  const clashes = v.open ? [...v.fought, v.open] : v.fought;
  const seen = [0, 1, 2].map((r) =>
    clashes.slice(r * CLASHES, r * CLASHES + CLASHES).map((c) => c.cards[foe]),
  );
  const theirSpare = clashes.find((c) => c.spares[foe] !== null)?.spares[foe] ?? null;
  const used = shown(clashes, foe);
  const unseen = CARDS.filter((c) => !used.includes(c));
  const out: Lineup[] = [];
  for (let k = 0; k < n; k++) {
    const g = suggest(v.prizes, random);
    // Some players go their own way, so a few guesses wander.
    if (k % 4 === 3) {
      const [i, j] = [random.int(0, 2), random.int(0, 2)];
      const [x, y] = [random.int(0, 2), random.int(0, 2)];
      [g.rounds[i][x], g.rounds[j][y]] = [g.rounds[j][y], g.rounds[i][x]];
    }
    // Keep the guess where it fits and fill the gaps from what is left.
    const spare = theirSpare ?? (unseen.includes(g.spare) ? g.spare : random.pick(unseen));
    const pool = unseen.filter((c) => c !== spare);
    const rounds = seen.map((r, i) => {
      const row = r.slice();
      for (const c of g.rounds[i])
        if (row.length < CLASHES && pool.includes(c)) row.push(...pool.splice(pool.indexOf(c), 1));
      return row;
    });
    for (const row of rounds) while (row.length < CLASHES) row.push(pool.pop()!);
    out.push({ rounds, spare });
  }
  return out;
}

const leftIn = (l: Lineup, v: View, foe: Seat, r: number) =>
  l.rounds[r].filter((c) => !v.fought.slice(r * CLASHES).some((f) => f.cards[foe] === c));

function chooseCard(v: View, me: Seat, strength: Strength, random: Random): number {
  const hand = handOf(v.mine!.lineup!, v.fought, me);
  const r = roundOf(v.fought.length);
  const prize = prizesIn(v.prizes, r);
  const pot = carried(v.fought);
  if (strength === 'easy') {
    if (random.next() < 0.5) return random.pick(hand);
  }
  const after = carryOn(v, r);
  const worlds = guesses(v, me, strength === 'hard' ? 24 : 8, random).map((g) =>
    leftIn(g, v, 1 - me, r),
  );
  const value = hand.map((_, i) => {
    let sum = 0;
    for (const w of worlds) {
      // People tend to save their best card, unless points were carried over.
      let weight = 0;
      let got = 0;
      for (let j = 0; j < w.length; j++) {
        const p = pot ? 1 + w[j] / 8 : 1.6 - w[j] / 10;
        weight += p;
        got += p * then(hand, w, i, j, pot + prizeAt(v.prizes, v.fought.length), prize, after);
      }
      sum += got / weight;
    }
    return sum / worlds.length;
  });
  // Mix close choices so the same position isn't always played the same way.
  const heat = strength === 'hard' ? 0.2 : strength === 'medium' ? 0.8 : 2;
  const best = Math.max(...value);
  const odds = value.map((x) => Math.exp((x - best) / heat));
  let roll = random.next() * odds.reduce((a, b) => a + b, 0);
  for (let i = 0; i < hand.length; i++) {
    roll -= odds[i];
    if (roll <= 0) return hand[i];
  }
  return hand[0];
}

function chooseSpare(v: View, me: Seat, strength: Strength, random: Random): boolean {
  const c = v.open!;
  const foe = 1 - me;
  const mine = v.mine!.lineup!;
  const n = v.fought.length;
  const r = roundOf(n);
  const at = stake(v.prizes, v.fought);
  if (n === TOTAL - 1) return true;
  if (strength === 'easy') return random.next() < (at >= 4 ? 0.6 : 0.3);

  const worlds = guesses(v, me, strength === 'hard' ? 16 : 6, random);
  const foeHas = c.spares[foe] === null && !spareUsed(v.fought, foe);
  const tie = leader(c) === null;
  // Margin gained by sending the spare in, against letting the clash stand.
  const now = tie ? at : 2 * at;
  let risk = 0;
  if (foeHas) {
    for (const w of worlds) if (spareWins(w.spare, mine.spare)) risk += tie ? 0.5 : 0.75;
    risk /= worlds.length;
  }
  const gain = now * (1 - risk) - (tie ? at * risk : 0);

  // What holding it is likely to earn later: the best chance that comes up.
  let later = 0;
  for (const w of worlds) {
    const chances: number[] = [];
    for (let k = r; k < ROUNDS; k++) {
      const a = random.shuffle(leftIn(mine, v, me, k).filter((x) => k > r || x !== c.cards[me]));
      const b = random.shuffle(leftIn(w, v, foe, k).filter((x) => k > r || x !== c.cards[foe]));
      for (let i = 0; i < a.length; i++) {
        if (wins(a[i], b[i]) || !spareWins(mine.spare, b[i])) continue;
        const safe = foeHas && spareWins(w.spare, mine.spare) ? 0.3 : 1;
        chances.push(
          (a[i] === b[i] ? 1 : 2) * prizeAt(v.prizes, k * CLASHES + CLASHES - a.length + i) * safe,
        );
      }
    }
    chances.sort((x, y) => y - x);
    // Nobody knows which chance will be the best, so count a little less.
    if (chances.length) later += chances[0] * 0.6 + (chances[1] ?? 0) * 0.3;
  }
  later /= worlds.length;
  const noise = strength === 'hard' ? 0.3 : 2;
  return gain + (random.next() - 0.5) * noise * 2 >= later;
}

function chooseLineup(v: View, strength: Strength, random: Random): Lineup {
  if (strength === 'easy') {
    const all = random.shuffle(CARDS);
    return { rounds: [0, 3, 6].map((i) => all.slice(i, i + 3)), spare: all[9] };
  }
  if (strength === 'medium') return suggest(v.prizes, random);
  // Try a few plans against a few others and keep the best.
  const field = Array.from({ length: 6 }, () => suggest(v.prizes, random));
  const plans = Array.from({ length: 5 }, () => suggest(v.prizes, random));
  const up = (c: number[]) => c.slice().sort((x, y) => worth(x) - worth(y));
  const rate = (l: Lineup) => {
    let sum = 0;
    for (const f of field)
      for (let r = 0; r < ROUNDS; r++) {
        const a = up(l.rounds[r]);
        const b = up(f.rounds[r]);
        for (let i = 0; i < CLASHES; i++)
          for (let j = 0; j < CLASHES; j++)
            sum += (sign(a[i], b[j]) * (v.prizes[r] + j) * (i === j ? 2 : 1)) / 4;
      }
    return sum + worth(l.spare) * 0.5;
  };
  return bestOf(plans, rate, random)!;
}

export function choose(v: View, me: Seat, strength: Strength, random: Random): Choice {
  if (!v.started) return ['arrange', chooseLineup(v, strength, random)];
  if (v.open) return ['spare', chooseSpare(v, me, strength, random)];
  return ['play', chooseCard(v, me, strength, random)];
}
