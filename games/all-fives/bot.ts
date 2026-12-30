import {
  bestOf,
  type Domino,
  type DominoLine,
  type DominoPlay,
  dominoId,
  dominoPips,
  dominoSet,
  hasPips,
  isDouble,
  layDomino,
  lineEnds,
  type Random,
  type Seat,
  type Strength,
} from 'zolvery';
import { choices, points, type View, weight } from './rules';

const ALL = dominoSet();

/** What each domino of `hand` would score on `line`. */
function offers(line: DominoLine, hand: readonly Domino[]) {
  const [l, r] = lineEnds(line)!;
  const t = line.tiles;
  const L = isDouble(t[0]) ? l * 2 : l;
  const R = isDouble(t[t.length - 1]) ? r * 2 : r;
  const out: number[] = [];
  for (const d of hand) {
    const a = d.charCodeAt(0) - 48;
    const b = d.charCodeAt(1) - 48;
    let top = -1;
    if (a === l || b === l) {
      const c = (a === b ? a * 2 : a === l ? b : a) + R;
      top = c % 5 ? 0 : c;
    }
    if (l !== r && (a === r || b === r)) {
      const c = (a === b ? a * 2 : a === r ? b : a) + L;
      top = Math.max(top, c % 5 ? 0 : c);
    }
    if (top >= 0) out.push(top);
  }
  return out;
}

/** The chance that none of `k` dominoes drawn from `n` is among `m` marked ones. */
function none(n: number, m: number, k: number) {
  let p = 1;
  for (let i = 0; i < k; i++) {
    if (n - m - i <= 0) return 0;
    p *= (n - m - i) / (n - i);
  }
  return p;
}

/** The points a hidden hand of `k` from `pool` can expect to score. */
function threat(line: DominoLine, pool: readonly Domino[], k: number) {
  const got = offers(line, pool);
  const n = pool.length;
  let sum = 0;
  let before = 0;
  for (const v of [20, 15, 10, 5]) {
    const m = got.filter((x) => x >= v).length;
    if (!m) continue;
    const p = 1 - none(n, m, k);
    sum += (p - before) * v;
    before = p;
  }
  return { sum, stuck: none(n, got.length, k) };
}

export function choose(v: View, seat: Seat, strength: Strength, random: Random): DominoPlay {
  const all = choices(v.line, v.tiles);
  if (all.length === 1) return all[0];
  const n = v.left.length;
  const opp = (seat + 1) % n;
  const seen = new Set([...v.tiles, ...v.line.tiles.map(dominoId)]);
  const unseen = ALL.filter((d) => !seen.has(d));
  const likely = unseen.filter((d) => !v.lacks[opp].some((k) => hasPips(d, k)));
  const k = v.left[opp];
  const pool = likely.length >= k ? likely : unseen;
  const hard = strength === 'hard';

  return bestOf(
    all,
    (p) => {
      const line = layDomino(v.line, p.tile, p.end);
      const got = points(line);
      if (v.scores[seat] + got >= v.target) return 1000;
      if (strength === 'easy') return got * 0.6 + random.next() * 12;
      const rest = v.tiles.filter((d) => d !== p.tile);
      if (!rest.length) return 500 + got;
      let score = got + dominoPips(p.tile) * 0.35 + (isDouble(p.tile) ? 1 : 0);
      // Avoid leaving the next player an easy score, or an easy way out.
      const t = threat(line, pool, k);
      score += t.stuck * 5 - t.sum * (hard ? 1.1 : 0.6);
      if (k <= 2) score -= ((1 - t.stuck) * weight(rest)) / k;
      // Keep dominoes that still fit.
      score += offers(line, rest).length * 1.4;
      return hard ? score : score + random.next() * 14;
    },
    random,
  )!;
}
