// Computer players for Even Keel. They see only their own seat's view.
import {
  bestOf,
  deduce,
  followSuit,
  type PairClue,
  type Play,
  type PlayingCard,
  type Random,
  rankValue,
  type Seat,
  type Strength,
  type Suit,
  sample,
  seatOrder,
  suitOf,
  whim,
} from 'zolvery';
import {
  type Done,
  GOAL,
  inRange,
  isSteady,
  LIMIT,
  legal,
  legOf,
  PACK,
  PER_LEG,
  type Range,
  type Statement,
  TRICKS,
  tally,
  total,
  type View,
} from './rules';

/** How wary the stowaway is, and how fast that fades as tricks run out. */
const CAUTION = 2.3;
const PUSH = 1;
/** Weight of the cards kept for the next trick. */
const KEEP = 0.2;
/** Playouts a hard bot spends guessing hidden hands. */
const NODES = 100;
/** How much one point of blame, and one statement, weigh as evidence. */
const SCALE = 3;
const TALK = 1;

/** Chance that the best of about two random cards is the i-th worst of eight. */
const PICKS = Array.from({ length: 8 }, (_, i) => ((i + 1) / 8) ** 2.2 - (i / 8) ** 2.2);

type Odds = (left: number, sum: number) => number;

/** The chance that a trick at `sum` ends in range with `left` helpful cards still to come. */
function oddsFor([low, high]: Range, seats: number): Odds {
  const max = 9 * seats;
  const table: number[][] = [];
  const end: number[] = [];
  for (let sum = 0; sum <= max; sum++) end.push(sum >= low && sum <= high ? 1 : 0);
  table.push(end);
  const opts = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let left = 1; left <= seats; left++) {
    const prev = table[left - 1];
    const row: number[] = [];
    const top = max - 9 * left;
    for (let sum = 0; sum <= top; sum++) {
      if (sum + 2 * left > high || sum + 9 * left < low) {
        row.push(0);
        continue;
      }
      // Insertion sort of the eight choices.
      for (let i = 0; i < 8; i++) {
        const o = prev[sum + i + 2] ?? 0;
        let j = i;
        while (j > 0 && opts[j - 1] > o) {
          opts[j] = opts[j - 1];
          j--;
        }
        opts[j] = o;
      }
      let e = 0;
      for (let i = 0; i < 8; i++) e += opts[i] * PICKS[i];
      row.push(e);
    }
    table.push(row);
  }
  return (left, sum) => table[left][sum] ?? 0;
}

/** How much a card hurt the crew, against what a helpful player would likely manage. */
function blame(odds: Odds, left: number, sum: number, value: number) {
  return odds(left + 1, sum) - odds(left, sum + value);
}

/** Each seat's blame in one trick. */
function blameIn(d: Done, seats: number) {
  const odds = oddsFor(d.range, seats);
  const out: number[] = Array(seats).fill(0);
  let sum = 0;
  d.plays.forEach((p, i) => {
    const value = rankValue(p.card);
    out[p.seat] = blame(odds, seats - i - 1, sum, value);
    sum += value;
  });
  return out;
}

/** Suits each seat refused to follow, and seats later seen holding one. */
function suits(done: readonly Done[], trick: readonly Play[], seats: number) {
  const caught: boolean[] = Array(seats).fill(false);
  let voids: Suit[][] = [];
  const fresh = () => Array.from({ length: seats }, () => [] as Suit[]);
  const read = (plays: readonly Play[], i: number) => {
    if (i % PER_LEG === 0) voids = fresh();
    const led = suitOf(plays[0].card);
    for (const p of plays) {
      const s = suitOf(p.card);
      if (voids[p.seat].includes(s)) caught[p.seat] = true;
      if (s !== led && !voids[p.seat].includes(led)) voids[p.seat].push(led);
    }
  };
  done.forEach((d, i) => {
    read(d.plays, i);
  });
  if (trick.length) read(trick, done.length);
  else if (done.length % PER_LEG === 0) voids = fresh();
  return { caught, voids };
}

const NOISE: Record<Strength, number> = { easy: 1.8, medium: 1, hard: 0.4 };

/** A number that stays the same for one bot through one voyage. */
const mind = (v: View, me: Seat, about: number) =>
  whim(me, about, v.ranges[0][0], v.ranges[1]?.[0] ?? 0, v.seats);

/** What the public play says about each seat, as log weights. */
function evidence(v: View) {
  const each = v.done.map((d) => blameIn(d, v.seats));
  const lean: number[] = Array(v.seats).fill(0);
  v.done.forEach((d, i) => {
    const steady = isSteady(d);
    for (let s = 0; s < v.seats; s++)
      lean[s] += SCALE * (steady ? each[i][s] * 0.6 : Math.max(each[i][s], -0.1));
  });
  return { each, lean, caught: suits(v.done, v.trick, v.seats).caught };
}

/** The chance, as `me` sees it, that each seat is the stowaway. */
export function suspicion(v: View, me: Seat, strength: Strength = 'hard'): number[] {
  return weigh(v, me, strength, evidence(v));
}

function weigh(v: View, me: Seat, strength: Strength, e: ReturnType<typeof evidence>) {
  const noise = 1.6 * NOISE[strength];
  const lean = e.lean.map((w, s) => w + (e.caught[s] ? 20 : 0) + mind(v, me, s) * noise);
  const pairs: PairClue[] = [];
  v.said.forEach((said, by) => {
    const st = said?.stance;
    if (!st || by === me) return;
    let w = TALK * (st.kind === 'suspect' ? 1 : -0.6);
    // A cited trick counts for more when it backs the statement up.
    if (said!.trick != null && st.kind === 'suspect')
      w += Math.max(-0.3, Math.min(0.6, e.each[said!.trick][st.target]));
    // A crew member's word counts. The stowaway's word points the other way.
    pairs.push([by, st.target, 0, w, -w * 0.3, 0]);
  });
  const known = seatOrder(v.seats).map((s) => (s === me ? false : null));
  return deduce({ known, count: 1, lean, pairs }).odds;
}

export function chooseCard(v: View, me: Seat, strength: Strength, random: Random): PlayingCard {
  const free = v.roles[me] === 'stowaway';
  const moves = legal(v.cards, v.trick, free);
  if (moves.length === 1) return moves[0];
  const honest = free ? legal(v.cards, v.trick, false) : moves;
  if (strength === 'easy' && random.next() < 0.12) return random.pick(honest);

  const i = v.done.length;
  const odds = oddsFor(v.ranges[i], v.seats);
  const next = v.ranges[i + 1];
  const later = next && legOf(i + 1) === legOf(i) ? oddsFor(next, v.seats) : null;
  const sum = total(v.trick);
  const left = v.seats - v.trick.length - 1;
  const { voids } = suits(v.done, v.trick, v.seats);
  const jitter = strength === 'hard' ? 0.01 : strength === 'medium' ? 0.05 : 0.15;

  // How well the rest of the hand suits the next range.
  const keep = (card: PlayingCard) => {
    if (!later || strength === 'easy') return 0;
    let best = 0;
    let all = 0;
    for (const c of v.cards) {
      if (c === card) continue;
      const o = later(v.seats - 1, rankValue(c));
      all += o;
      if (o > best) best = o;
    }
    return best * 0.5 + all / Math.max(1, v.cards.length - 1);
  };

  const tried = new Map<PlayingCard, number>();
  if (left > 0 && strength !== 'easy') {
    const seen = new Set<PlayingCard>(v.cards);
    for (let k = legOf(i) * PER_LEG; k < i; k++) for (const p of v.done[k].plays) seen.add(p.card);
    for (const p of v.trick) seen.add(p.card);
    const unseen = PACK.filter((c) => !seen.has(c));
    const after = seatOrder(v.seats, me + 1).slice(0, left);
    const range = v.ranges[i];
    const res = sample<PlayingCard[][], PlayingCard>({
      moves,
      random,
      nodes: NODES,
      strength,
      world(r) {
        const pool = r.shuffle(unseen);
        return after.map((o) => {
          const hand: PlayingCard[] = [];
          for (let k = pool.length - 1; k >= 0 && hand.length < v.held[o]; k--)
            if (!voids[o].includes(suitOf(pool[k]))) hand.push(pool.splice(k, 1)[0]);
          while (hand.length < v.held[o] && pool.length) hand.push(pool.pop()!);
          return hand;
        });
      },
      playout(hands, c) {
        const trick = v.trick.length ? v.trick : [{ seat: me, card: c }];
        let t = sum + rankValue(c);
        for (let k = 0; k < left; k++) {
          const rest = left - k - 1;
          let best = -1;
          let pick = 0;
          for (const x of followSuit(hands[k], trick)) {
            const val = rankValue(x);
            const o = odds(rest, t + val);
            if (o > best) {
              best = o;
              pick = val;
            }
          }
          t += pick;
        }
        return inRange(t, range) ? 1 : 0;
      },
    });
    for (const m of res.ranked) tried.set(m.move, m.score);
  }
  const chanceOf = (c: PlayingCard) => {
    const guess = odds(left, sum + rankValue(c));
    const got = tried.get(c);
    return got === undefined ? guess : guess + (got - guess) * 0.7;
  };

  if (!free)
    return bestOf(moves, (c) => {
      let s = chanceOf(c) + KEEP * keep(c) + random.next() * jitter;
      // Leading a suit a crewmate lacks gives them a free choice.
      if (!v.trick.length && strength === 'hard')
        for (let o = 0; o < v.seats; o++) if (o !== me && voids[o].includes(suitOf(c))) s += 0.03;
      return s;
    })!;

  const { steady, tipped } = tally(v.done);
  const toTip = LIMIT - tipped;
  const toHome = GOAL - steady;
  // The share of the remaining tricks that must tip.
  const pressure = Math.max(toTip / (TRICKS - i), toHome === 1 ? 0.8 : 0);
  const caution = CAUTION * (1 - Math.min(0.95, pressure * PUSH));
  return bestOf(moves, (c) => {
    const value = rankValue(c);
    let cost = Math.max(0, blame(odds, left, sum, value)) * caution;
    if (voids[me].includes(suitOf(c))) cost += 5;
    if (!honest.includes(c)) cost += 0.1 * caution;
    return -chanceOf(c) - cost + random.next() * jitter;
  })!;
}

/** The trick in which `seat` looks worst, or best. */
function cited(v: View, each: number[][], seat: Seat, worst: boolean) {
  const all = v.done.map((_, i) => i);
  const pool = worst ? all.filter((i) => !isSteady(v.done[i])) : all;
  return bestOf(pool.length ? pool : all, (i) => (worst ? each[i][seat] : -each[i][seat]))!;
}

export function chooseStatement(v: View, me: Seat, strength: Strength, random: Random): Statement {
  const e = evidence(v);
  const p = weigh(v, me, strength, e);
  const others = seatOrder(v.seats).filter((s) => s !== me);
  const top = bestOf(others, (s) => p[s], random)!;
  const free = v.roles[me] === 'stowaway';
  const accused = v.said.some((s) => s?.stance?.kind === 'suspect' && s.stance.target === me);
  if (accused && random.next() < 0.3) return { trick: cited(v, e.each, me, true) };
  if (strength === 'easy' && random.next() < 0.3) return {};
  const sure = p[top] > 1.3 / others.length;
  if (!sure && !free) {
    if (random.next() < 0.4) return {};
    const low = bestOf(others, (s) => -p[s], random)!;
    return { stance: { kind: 'trust', target: low }, trick: cited(v, e.each, low, false) };
  }
  return { stance: { kind: 'suspect', target: top }, trick: cited(v, e.each, top, true) };
}

export function chooseVote(v: View, me: Seat, strength: Strength, random: Random): Seat {
  const others = seatOrder(v.seats).filter((s) => s !== me);
  if (strength === 'easy' && random.next() < 0.2) return random.pick(others);
  const p = suspicion(v, me, strength);
  return bestOf(others, (s) => p[s], random)!;
}

export function choose(
  v: View,
  me: Seat,
  strength: Strength,
  random: Random,
): ['play', PlayingCard] | ['speak', Statement] | ['vote', Seat] {
  if (v.phase === 'talk') return ['speak', chooseStatement(v, me, strength, random)];
  if (v.phase === 'vote') return ['vote', chooseVote(v, me, strength, random)];
  return ['play', chooseCard(v, me, strength, random)];
}
