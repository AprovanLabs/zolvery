import { bestOf, type Random, type Seat, type Strength, sample } from 'zolvery';
import {
  copy,
  crawl,
  FINISH,
  JOIN,
  leader,
  mustCall,
  OFFERS,
  open,
  payout,
  placeOf,
  room,
  SNAILS,
  type State,
  type Step,
  TIERS,
  type Track,
  worth,
  worthFor,
} from './rules';

export type Choice = ['forecast', number] | ['crawl', number];
type Roll = (n: number) => number;

/** A cheap generator for imagined races. */
function dice(seed: number): Roll {
  let x = Math.floor((seed % 1) * 4294967295) | 1;
  return (n) => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) % n;
  };
}

interface World {
  t: Track;
  /** The snail each seat backs, or -1. */
  back: number[];
  turn: Seat;
}

const WORTH = [10, 5, 1.5, 0];
const ALL = [0, 1, 2, 3];

/** How a position looks to one seat before the finish. */
function feel(t: Track, back: number[], seat: Seat, spite: number) {
  let v = 0;
  for (let i = 0; i < back.length; i++) {
    const k = back[i];
    if (k < 0) continue;
    const f = WORTH[placeOf(t, k)] + t.at[k] * 0.5;
    v += i === seat ? f : -f * spite;
  }
  return v;
}

/** Plays a race out, with each seat steering for its own snail. */
function run(w: World, known: Step[] | null, spite: number, roll: Roll) {
  const { t, back } = w;
  const at = t.at.slice();
  const up = t.up.slice();
  let keen = false;
  for (const k of back) if (k >= 0) keen = true;
  let now = known;
  while (leader(t) < FINISH) {
    const skip = roll(SNAILS);
    let snail = 0;
    let steps = 1;
    let top = -1e9;
    if (keen)
      for (let j = 0; j < SNAILS; j++) {
        at[j] = t.at[j];
        up[j] = t.up[j];
      }
    const lucky = roll(OFFERS);
    for (let i = 0; i < OFFERS; i++) {
      const k = now ? now[i][0] : (skip + 1 + i) % SNAILS;
      const d = now ? now[i][1] : roll(3) + 1;
      let v = i === lucky ? 0.1 : 0;
      if (keen) {
        crawl(t, k, d);
        v += feel(t, back, w.turn, spite);
        for (let j = 0; j < SNAILS; j++) {
          t.at[j] = at[j];
          t.up[j] = up[j];
        }
      }
      if (v > top) {
        top = v;
        snail = k;
        steps = d;
      }
    }
    now = null;
    crawl(t, snail, steps);
    w.turn = (w.turn + 1) % back.length;
  }
}

/** The share of a forecast's worth each snail is expected to earn. */
function odds(w: World, known: Step[], runs: number, spite: number, seed: number) {
  const sum = [0, 0, 0, 0];
  for (let r = 0; r < runs; r++) {
    const x = { t: copy(w.t), back: w.back, turn: w.turn };
    run(x, known, spite, dice(seed + r * 0.618034));
    for (let k = 0; k < SNAILS; k++) sum[k] += payout(placeOf(x.t, k), 1);
  }
  return sum.map((v) => v / runs);
}

/** Gives every undecided seat the likeliest snail still open. */
function fill(back: number[], guess: number[], from: Seat, value: number[]) {
  const out = back.slice();
  const n = back.length;
  for (let j = 0; j < n; j++) {
    const i = (from + j) % n;
    if (out[i] >= 0) continue;
    let pick = -1;
    let top = -1;
    let price = 0;
    for (const k of ALL) {
      let on = 0;
      for (const b of out) if (b === k) on++;
      if (on >= room(n)) continue;
      const w = value[i] - (on ? JOIN : 0);
      if (guess[k] * w > top) {
        top = guess[k] * w;
        pick = k;
        price = w;
      }
    }
    out[i] = pick;
    value[i] = price;
  }
  return out;
}

/** How sure a bot wants to be before it forecasts, by table size. */
const NEED = [0, 0, 0.7, 0.55, 0.45];

export function choose(s: State, strength: Strength, random: Random): Choice {
  const me = s.turn;
  const seats = s.calls.length;
  const spite = seats === 2 ? 1 : 1.2 / (seats - 1);
  const back = s.calls.map((c) => (c ? c.snail : -1));
  const seed = random.next();
  const runs = strength === 'hard' ? 40 : strength === 'medium' ? 20 : 8;
  const free = open(s);
  const lead = leader(s);
  let guess: number[] | null = null;

  if (!s.calls[me]) {
    if (strength === 'easy') {
      if (mustCall(s) || (lead >= 3 && random.next() < 0.35))
        return [
          'forecast',
          random.next() < 0.4 ? random.pick(free) : bestOf(free, (k) => -placeOf(s, k))!,
        ];
    } else {
      const g = odds({ t: s, back, turn: me }, s.offer, runs, spite, seed);
      guess = g;
      // Try the likeliest two as if backed, with rivals taking what is left.
      const now = worth(s);
      const rel = (k: number) => worthFor(s, k) / now;
      const shortlist = free.slice().sort((a, b) => g[b] * rel(b) - g[a] * rel(a));
      let snail = shortlist[0];
      let chance = -1;
      for (const k of shortlist.slice(0, 2)) {
        const mine = back.slice();
        mine[me] = k;
        const b = fill(
          mine,
          g,
          me,
          back.map(() => now),
        );
        const o = odds({ t: s, back: b, turn: me }, s.offer, runs, spite, seed)[k] * rel(k);
        if (o > chance) {
          chance = o;
          snail = k;
        }
      }
      const need = NEED[seats] - Math.max(0, lead - 4) * 0.03;
      const closing = TIERS.some((t) => t.from > lead && t.from - lead <= 2);
      if (mustCall(s) || chance >= need || (closing && chance >= need - 0.08))
        return ['forecast', snail];
    }
  }

  const moves = s.offer.map((_, i) => i);
  const after = moves.map((i) => {
    const t = copy(s);
    crawl(t, s.offer[i][0], s.offer[i][1]);
    return t;
  });

  if (strength === 'easy') {
    if (random.next() < 0.35) return ['crawl', random.pick(moves)];
    return ['crawl', bestOf(moves, (i) => feel(after[i], back, me, spite), random)!];
  }

  const value = s.calls.map((c) => (c ? c.worth : worth(s)));
  const plan = back.includes(-1)
    ? fill(back, guess ?? odds({ t: s, back, turn: me }, s.offer, runs, spite, seed), me, value)
    : back;
  const next = (me + 1) % seats;
  const known = strength === 'hard' ? s.next : null;
  const found = sample({
    moves,
    world: (r) => r.next(),
    nodes: strength === 'hard' ? 180 : 120,
    strength,
    random,
    playout: (sd, i) => {
      const w = { t: copy(after[i]), back: plan, turn: next };
      run(w, known, spite, dice(sd));
      let v = feel(after[i], plan, me, spite) * 0.02;
      for (let j = 0; j < seats; j++) {
        const p = payout(placeOf(w.t, plan[j]), value[j]);
        v += j === me ? p : -p * spite;
      }
      return v;
    },
  });
  return ['crawl', found.move!];
}
