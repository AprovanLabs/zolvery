import { bestOf, type Random, type Seat, type Strength } from 'zolvery';
import { bit, type Notes, notesOf, pairs, single } from './notes';
import {
  type Ask,
  choices,
  GUESS,
  type Guess,
  lastRound,
  NONE,
  RING,
  ROUNDS,
  UNSEEN,
  type View,
} from './rules';

export type Play = ['ask', Ask] | ['guess', Guess];

interface Level {
  /** Counts the cards in each hand. */
  deep: boolean;
  /** Guesses once the likeliest pair reaches these odds. */
  risk: number;
  noise: number;
  /** How far it trusts that rivals ask about cards they suspect. */
  read: number;
}

const LEVELS: Record<Strength, Level> = {
  easy: { deep: false, risk: 0.6, noise: 3, read: 0 },
  medium: { deep: false, risk: 0.5, noise: 0.8, read: 0 },
  hard: { deep: true, risk: 0.4, noise: 0.03, read: 0.8 },
};

/** The odds of each pair still possible, and of each card. */
function belief(v: View, k: Notes, me: Seat, read: number) {
  const w = Array<number>(v.known.length).fill(1);
  if (read)
    v.log.forEach((t, i) => {
      if (t.by === me) return;
      const fresh = 0.5 + i / v.log.length;
      const f = 1 + read * (t.to === GUESS ? 1 : (t.shown === NONE ? 0.8 : 0.4) * fresh);
      w[t.stall] *= f;
      if (t.who !== UNSEEN) w[t.who] *= f;
    });
  const list = pairs(k);
  const odds = list.map(([a, b]) => w[a] * w[b]);
  let sum = 0;
  for (const o of odds) sum += o;
  const q = Array<number>(w.length).fill(0);
  for (let i = 0; i < list.length; i++) {
    odds[i] /= sum;
    q[list[i][0]] += odds[i];
    q[list[i][1]] += odds[i];
  }
  return { list, odds, q };
}

/** The chance that seat `p` holds card `c`, at `c * n + p`. */
function holdings(k: Notes, q: number[]) {
  const { n, can } = k;
  const h = bit(n);
  const room = Array<number>(n).fill(k.hand);
  for (let c = 0; c < can.length; c++)
    if (single(can[c])) for (let p = 0; p < n; p++) if (can[c] === bit(p)) room[p]--;
  const hold = Array<number>(can.length * n).fill(0);
  for (let c = 0; c < can.length; c++) {
    const m = can[c] & ~h;
    if (!m) continue;
    let sum = 0;
    for (let p = 0; p < n; p++) if (m & bit(p)) sum += Math.max(0.1, room[p]);
    for (let p = 0; p < n; p++)
      if (m & bit(p)) hold[c * n + p] = ((1 - q[c]) * Math.max(0.1, room[p])) / sum;
  }
  return hold;
}

/** What it is worth to move a card's chance of being hidden from `before` to `after`. */
function gain(before: number, after: number) {
  if (before <= 0 || before >= 0.999) return 0;
  if (after <= 0) return 1.5 * (1 - before);
  return 1.5 * (after - before) + (after > 0.999 ? 1 - before : 0);
}

export function choose(v: View, me: Seat, strength: Strength, random: Random): Play {
  const level = LEVELS[strength] ?? LEVELS.medium;
  const k = notesOf(v, me, level.deep);
  const { list, odds, q } = belief(v, k, me, level.read);
  let top = 0;
  for (const o of odds) if (o > top) top = o;
  const left = ROUNDS - 1 - v.round;
  if (lastRound(v) || list.length === 1 || top >= (left === 1 ? 0.25 : level.risk))
    return ['guess', random.pick(list.filter((_, i) => odds[i] > top - 1e-9))];

  const n = k.n;
  const hold = holdings(k, q);
  const up = (c: number, rest: number) =>
    q[c] <= 0 ? 0 : rest > 1e-9 ? Math.min(1, q[c] / rest) : 1;
  // Learning who holds a card already ruled out helps a little later on.
  const side = (c: number, p: number) => (q[c] <= 0 && p > 0 && p < 1 ? 0.08 : 0);

  const options: { ask: Ask; score: number }[] = [];
  for (const a of choices(v))
    for (let b = RING; b < q.length; b++)
      for (let to = 0; to < n; to++) {
        if (to === me) continue;
        const pa = hold[a * n + to];
        const pb = hold[b * n + to];
        const half = (pa * pb) / 2;
        const sa = pa - half;
        const sb = pb - half;
        let score = 0;
        if (sa > 0) score += sa * (gain(q[a], 0) + side(a, pa) + gain(q[b], up(b, 1 - half / sa)));
        if (sb > 0) score += sb * (gain(q[b], 0) + side(b, pb) + gain(q[a], up(a, 1 - half / sb)));
        // A miss on the first question earns a second.
        const miss =
          gain(q[a], up(a, 1 - pa)) +
          gain(q[b], up(b, 1 - pb)) +
          (side(a, pa) + side(b, pb)) / 2 +
          (v.again ? 0 : 0.3);
        score += (1 - pa) * (1 - pb) * miss;
        options.push({ ask: [a, b, to], score: score + random.next() * level.noise });
      }
  return ['ask', bestOf(options, (o) => o.score, random)!.ask];
}
