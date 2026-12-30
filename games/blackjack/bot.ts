import type { Random, Seat, Strength } from 'zolvery';
import { canDouble, count, HANDS, type View, worth } from './table';

export type Action = 'hit' | 'stand' | 'double';

/** How many points a bot stakes. */
export function stakeFor(v: View, seat: Seat, strength: Strength): number {
  const mine = v.players[seat].points;
  if (strength === 'easy') return Math.min(5, mine);
  if (strength === 'medium') return Math.min(10, mine);
  let want = Math.max(5, Math.round(mine / 10));
  // Near the end, a bot that trails stakes enough to catch the leader.
  const left = HANDS - v.hand + 1;
  const top = Math.max(
    0,
    ...v.players.flatMap((p, i) => (i === seat ? [] : [p.points + (p.stake ?? 0)])),
  );
  const gap = top - mine;
  if (gap > 0 && left <= 3) want = Math.max(want, Math.ceil(gap / left) + 1);
  return Math.min(want, mine);
}

/** Basic strategy for one deck where the dealer stands on soft 17. */
export function strategy(total: number, soft: boolean, up: number, doubles: boolean): Action {
  const d = up === 1 ? 11 : up;
  const dbl = (ok: boolean, otherwise: Action): Action => (ok && doubles ? 'double' : otherwise);
  if (soft) {
    if (total >= 20) return 'stand';
    if (total === 19) return dbl(d === 6, 'stand');
    if (total === 18) return dbl(d <= 6, d >= 9 ? 'hit' : 'stand');
    if (total === 17) return dbl(d <= 6, 'hit');
    return dbl(d >= 4 && d <= 6, 'hit');
  }
  if (total >= 17) return 'stand';
  if (total >= 13) return d <= 6 ? 'stand' : 'hit';
  if (total === 12) return d >= 4 && d <= 6 ? 'stand' : 'hit';
  if (total === 11) return dbl(true, 'hit');
  if (total === 10) return dbl(d <= 9, 'hit');
  if (total === 9) return dbl(d <= 6, 'hit');
  if (total === 8) return dbl(d === 5 || d === 6, 'hit');
  return 'hit';
}

export function actionFor(v: View, seat: Seat, strength: Strength, random: Random): Action {
  const p = v.players[seat];
  const { total, soft } = count(p.cards);
  const doubles = canDouble(p, v.left);
  if (strength === 'hard') return strategy(total, soft, worth(v.dealer[0]!), doubles);
  if (strength === 'easy') {
    const stop = random.int(15, 18);
    return total >= stop ? 'stand' : 'hit';
  }
  if (doubles && !soft && (total === 10 || total === 11)) return 'double';
  return total >= 17 ? 'stand' : 'hit';
}
