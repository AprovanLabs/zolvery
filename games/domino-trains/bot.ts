import {
  bestOf,
  type Domino,
  dominoHalves,
  dominoId,
  dominoPips,
  dominoSet,
  otherHalf,
  type Random,
  type Seat,
  type Strength,
} from 'zolvery';
import { endOf, MOST, mayUse, type Play, plays, type View, weight } from './rules';

const ALL = dominoSet(undefined, MOST);

/** How much of a hand can follow `end` in one chain, searched within a budget. */
function chain(hand: readonly Domino[], end: number, budget: number) {
  const by: number[][] = Array.from({ length: MOST + 1 }, () => []);
  const halves = hand.map(dominoHalves);
  halves.forEach(([a, b], i) => {
    if (a === b) by[a].unshift(i);
    else {
      by[a].push(i);
      by[b].push(i);
    }
  });
  const used = hand.map(() => false);
  let best = 0;
  let left = budget;
  const walk = (at: number, got: number) => {
    if (got > best) best = got;
    for (const i of by[at]) {
      if (used[i]) continue;
      if (left-- <= 0) return;
      const [a, b] = halves[i];
      used[i] = true;
      // Each domino counts, and a double is worth a little more for its extra turn.
      walk(a === at ? b : a, got + 10 + (a + b) * 0.25 + (a === b ? 3 : 0));
      used[i] = false;
    }
  };
  walk(end, 0);
  return best;
}

/** The chance that a hidden hand of `k` from `n` holds none of `m`. */
function none(n: number, m: number, k: number) {
  let p = 1;
  for (let i = 0; i < k && i < n; i++) {
    if (n - m - i <= 0) return 0;
    p *= (n - m - i) / (n - i);
  }
  return p;
}

export function choose(v: View, seat: Seat, strength: Strength, random: Random): Play {
  const all = plays(v, seat, v.tiles);
  if (all.length === 1) return all[0];
  if (strength === 'easy')
    return bestOf(
      all,
      (p) => {
        const after = String(otherHalf(p.tile, endOf(v, p.train)));
        const follows = v.tiles.some((d) => d !== p.tile && d.includes(after));
        return (
          dominoPips(p.tile) * 0.5 +
          (p.train === seat ? 3 : 0) +
          (follows ? 6 : 0) +
          random.next() * 14
        );
      },
      random,
    )!;

  const hard = strength === 'hard';
  const n = v.left.length;
  const shared = n;
  const ends = v.trains.map((_, i) => endOf(v, i));
  const seen = new Set<Domino>([...v.tiles, `${v.hub}${v.hub}` as Domino]);
  for (const t of v.trains) for (const d of t.tiles) seen.add(dominoId(d));
  const unseen = ALL.filter((d) => !seen.has(d));

  // How likely each rival is to be stuck facing a set of ends.
  const rivals = Array.from({ length: n - 1 }, (_, k) => (seat + 1 + k) % n).map((r) => {
    const likely = unseen.filter((d) => {
      const [a, b] = dominoHalves(d);
      return !v.lacks[r].includes(a) && !v.lacks[r].includes(b);
    });
    const pool = (likely.length >= v.left[r] ? likely : unseen).map(dominoHalves);
    const mine = ends.flatMap((_, i) => (mayUse(v, r, i) ? [i] : []));
    return { r, pool, mine, k: v.left[r] };
  });
  const fewest = Math.min(...rivals.map((o) => o.k));
  const budget = hard ? Math.min(120, Math.ceil(1200 / all.length)) : 15;
  const memo = new Map<string, number>();

  return bestOf(
    all,
    (p) => {
      const rest = v.tiles.filter((d) => d !== p.tile);
      if (!rest.length) return 10000;
      const after = otherHalf(p.tile, ends[p.train]);
      const double = p.tile[0] === p.tile[1];
      const own = p.train === seat;
      const mine = own ? after : ends[seat];
      const key = `${p.tile}${mine}`;
      let plan = memo.get(key);
      if (plan === undefined) {
        plan = chain(rest, mine, budget);
        memo.set(key, plan);
      }
      const urgency = fewest <= 3 ? 1.2 : 0.45;
      let score = plan + dominoPips(p.tile) * urgency;
      if (double) score += 8;
      if (own && v.trains[seat].open) score += 5;
      if (!own) {
        // Keep a way back onto the shared train, but count on it less.
        let spare = 0;
        for (const d of rest) if (d.includes(String(after))) spare++;
        score += Math.min(spare, 2) * (p.train === shared ? 2 : 1);
      }
      if (hard) {
        const now = ends.slice();
        now[p.train] = after;
        rivals.forEach((o, k) => {
          const open = new Set<number>();
          for (const i of o.mine) if (!(own && i === seat)) open.add(now[i]);
          let m = 0;
          for (const [a, b] of o.pool) if (open.has(a) || open.has(b)) m++;
          const stuck = none(o.pool.length, m, o.k);
          const near = k === 0 ? 1 : 0.5;
          score += stuck * 8 * near;
          if (o.k <= 2) score -= (1 - stuck) * (weight(rest) / o.k) * 0.5;
        });
        // Leave few unseen answers on a shared end.
        if (!own) {
          let m = 0;
          for (const d of unseen) if (d.includes(String(after))) m++;
          score -= m * 0.6;
        }
        return score;
      }
      return score + random.next() * 20;
    },
    random,
  )!;
}
