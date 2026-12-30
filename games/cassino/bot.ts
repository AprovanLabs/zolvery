import { bestOf, deck, type PlayingCard, type Random, type Seat, type Strength } from 'zolvery';
import { type Act, acts, apply, hauls, type Spot, type View, value } from './rules';

const ALL = deck();

/** What a card is worth in points, counting its share of the card and spade majorities. */
export function worth(c: PlayingCard) {
  let w = 0.25;
  if (c[1] === 'S') w += 0.15;
  if (c[0] === 'A') w += 1;
  if (c === 'TD') w += 2;
  if (c === '2S') w += 1;
  return w;
}
export const worthOf = (cards: readonly PlayingCard[]) => cards.reduce((n, c) => n + worth(c), 0);

const SAMPLE: PlayingCard[] = [
  'AC',
  '2C',
  '3C',
  '4C',
  '5C',
  '6C',
  '7C',
  '8C',
  '9C',
  'TC',
  'JC',
  'QC',
  'KC',
];

/** For each rank, the most a card of that rank could take from the table. */
function threats(table: readonly Spot[]) {
  const out = [0];
  for (const c of SAMPLE) {
    let best = 0;
    for (const g of hauls(c, table)) {
      const w = worthOf(g.flatMap((s) => s.cards)) + (g.length === table.length ? 1 : 0);
      if (w > best) best = w;
    }
    out.push(best);
  }
  return out;
}

export function choose(v: View, seat: Seat, strength: Strength, random: Random): Act {
  const all = acts(v.cards, v.spots, seat);
  if (all.length === 1) return all[0];
  const opp = 1 - seat;
  const seen = new Set([...v.cards, ...v.taken.flat(), ...v.spots.flatMap((s) => s.cards)]);
  const unseen = ALL.filter((c) => !seen.has(c));
  const byRank = Array<number>(14).fill(0);
  for (const c of unseen) byRank[value(c)]++;
  const n = v.left[opp] || (v.stock ? 4 : 0);
  // The chance the opponent holds a rank.
  const chance = byRank.map((k) => {
    if (!n || !k) return 0;
    let miss = 1;
    for (let i = 0; i < n; i++) miss *= Math.max(0, unseen.length - k - i) / (unseen.length - i);
    return 1 - miss;
  });
  // An opponent who built holds that rank.
  for (const s of v.spots) if (s.owner === opp) chance[s.value] = 1;

  const final = !v.stock && v.cards.length + n === 1;
  const quick = (act: Act) => {
    const r = apply(v.spots, seat, act);
    let w = worthOf(r.took);
    if (r.took.length && !r.table.length && !final) w += 1;
    if (act.build !== undefined) w += worthOf([...r.used, act.card]) * 0.6;
    if (!act.on.length) w -= worth(act.card);
    return w;
  };
  if (strength === 'easy') return bestOf(all, (m) => quick(m) + random.next() * 4, random)!;

  const ranked = all
    .map((m) => ({ m, w: quick(m) }))
    .sort((x, y) => y.w - x.w)
    .slice(0, strength === 'hard' ? 10 : 6);
  const care = strength === 'hard' ? 1 : 0.4;
  const noise = strength === 'hard' ? 0 : 0.8;

  return bestOf(
    ranked,
    ({ m, w }) => {
      const r = apply(v.spots, seat, m);
      const hand = v.cards.filter((c) => c !== m.card);
      let score = r.took.length ? w : 0;
      if (r.took.length && !v.stock) score += v.cards.length <= 1 ? 0.6 : 0.1;
      if (!r.table.length) return score;

      // What the opponent is likely to take back.
      const t = threats(r.table);
      let risk = 0;
      let safe = 1;
      const order = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]
        .filter((k) => t[k] > 0 && chance[k] > 0)
        .sort((x, y) => t[y] - t[x]);
      for (const k of order) {
        risk += safe * chance[k] * t[k];
        safe *= 1 - chance[k];
      }
      score -= risk * care * 0.8;

      // What is likely left for the next turn.
      let later = 0;
      for (const c of hand) later = Math.max(later, t[value(c)]);
      score += later * 0.7;
      if (m.build !== undefined) {
        const b = r.table.find((s) => s.cards.includes(m.card))!;
        if (!b.fixed) score -= 0.15 * care;
      }
      // Keep high cards and scoring cards back while there is time.
      if (!r.took.length) score -= worth(m.card) * 0.5;
      if (value(m.card) <= 10) score -= value(m.card) * 0.01;
      score += random.next() * noise;
      return score;
    },
    random,
  )!.m;
}
