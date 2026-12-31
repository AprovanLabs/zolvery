import { bestOf, type Random, type Strength } from 'zolvery';
import {
  apply,
  countOf,
  hoards,
  hoardWorth,
  isRaid,
  kindOf,
  legal,
  looseIn,
  type Nest,
  type NestCard,
  type Play,
  SET,
  score,
  TOP,
  turnsLeft,
  type View,
} from './rules';

const copy = (nests: Nest[]) => nests.map((n) => ({ ...n, held: n.held.slice() }));

/** What a nest is likely to be worth with `left` turns to go. */
function worth(n: Nest, left: number, hand: readonly NestCard[] | null) {
  let v = score(n);
  if (left <= 0) return v;
  const time = Math.min(1, left / 4);
  const bonus = hoardWorth(n) - SET;
  let coming = 0;
  let exposed = 0;
  for (let k = 0; k < 3; k++) {
    const l = looseIn(n.held[k]);
    if (!l) continue;
    let odds = (l === 2 ? 0.65 : 0.2) * time;
    if (hand) {
      let ready = 0;
      for (const c of hand) if (kindOf(c) === k) ready += countOf(c);
      if (l + ready >= SET) odds += (0.9 - odds) * 0.3;
    }
    coming += odds;
    v += odds * bonus;
    exposed += l + odds * bonus;
  }
  const h = hoards(n);
  v += n.height * left * 0.08;
  exposed += Math.min(n.height, 2) * (h + coming) * 0.7;
  const cover = n.thorns === 0 ? 0 : n.thorns === 1 ? 0.7 : 0.9;
  v -= Math.min(exposed, 6) * 0.2 * time * (1 - cover);
  if (n.thorns) v += (Math.min(exposed, 6) * 0.25 - 0.2) * time * (n.thorns > 1 ? 1.3 : 1);
  return v;
}

/** How much a card is missed once woven away. */
function kept(c: NestCard, n: Nest) {
  const k = kindOf(c);
  if (k >= 0) return 0.25 * countOf(c) + 0.15 * looseIn(n.held[k]);
  if (c === 'twigs') return n.height < TOP - 1 ? 0.6 : 0.1;
  return 0.4;
}

export function choose(v: View, seat: number, strength: Strength, random: Random): Play {
  const moves = legal(v.nests, seat, v.hand);
  const n = v.nests.length;

  if (strength === 'easy') {
    const real = moves.filter((m) => !m.weave);
    if (random.next() < 0.5) return random.pick(real.length ? real : moves);
  }
  const noise = strength === 'easy' ? 3 : strength === 'medium' ? 2.2 : 0;
  const sharp = strength === 'hard';
  const left = v.nests.map((_, i) => turnsLeft(v, i) - (i === seat ? 1 : 0));
  const before = v.nests.map((x, i) => worth(x, left[i], sharp && i === seat ? v.hand : null));
  // Rivals who have yet to move this round are a turn behind.
  const pace = (i: number) => before[i] + 1.8 * left[i];
  let lead = -1;
  for (let i = 0; i < n; i++) if (i !== seat && (lead < 0 || pace(i) > pace(lead))) lead = i;

  return bestOf(
    moves,
    (m) => {
      const after = copy(v.nests);
      const news = apply(after, seat, m);
      let rest: NestCard[] | null = null;
      if (sharp) {
        rest = v.hand.slice();
        rest.splice(rest.indexOf(m.card), 1);
      }
      let d = worth(after[seat], left[seat], rest) - before[seat];
      if (m.at !== undefined) {
        const hurt = before[m.at] - worth(after[m.at], left[m.at], null);
        d += hurt * (n === 2 ? 1 : m.at === lead ? 0.75 : 0.65);
        // Clearing thorns opens the way for another raid in hand.
        if (news.blocked && rest && left[seat] > 0 && rest.some(isRaid)) d += n === 2 ? 1 : 0.3;
      }
      if (m.weave) d -= 0.05 + (sharp && left[seat] > 0 ? kept(m.card, after[seat]) : 0);
      return d + random.next() * noise;
    },
    random,
  )!;
}
