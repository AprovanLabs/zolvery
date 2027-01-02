import { bestOf, deck, type PlayingCard, type Random, type Seat, type Strength } from 'zolvery';
import { escapes, HAND, type Play, TOP, totals, turns, type View } from './rules';

const DECK = deck();

/** The chance that a hand of `n` cards from `pool` has no play at `total`. */
function danger(pool: readonly PlayingCard[], total: number, n = HAND) {
  if (total <= TOP - 10) return 0;
  const bad = pool.filter((c) => !totals(c, total).length).length;
  let p = 1;
  for (let i = 0; i < n; i++) p *= Math.max(0, bad - i) / Math.max(1, pool.length - i);
  return p;
}

/** How much a card is worth keeping. */
function keep(c: PlayingCard) {
  switch (c[0]) {
    case 'T':
      return 1.3;
    case 'K':
      return 1.1;
    case '4':
    case '9':
      return 1;
    case 'A':
      return 0.6;
    case '2':
      return 0.3;
    case '3':
      return 0.2;
    default:
      return 0;
  }
}

export function decide(v: View, seat: Seat, strength: Strength, random: Random): Play {
  const options = v.cards.flatMap((card) => totals(card, v.total).map((to) => ({ card, to })));
  if (options.length === 1) return options[0];
  const n = v.counts.length;

  if (strength === 'easy')
    return bestOf(options, (o) => random.next() * 3 - keep(o.card) * 0.6, random)!;

  const hard = strength === 'hard';
  const pool = hard ? turns.unseen(v, DECK) : DECK;
  // Players hoard escape cards, so real hands are safer than random ones.
  const hoard = hard ? 0.55 : 0.7;
  const risk = (t: number, k = HAND) => danger(pool, t, k) * hoard;
  const leader = Math.max(...v.scores);

  const rate = ({ card, to }: Required<Play>) => {
    const rest = v.cards.filter((c) => c !== card);
    const dir = card[0] === '4' ? -v.direction : v.direction;
    const foe = (seat + dir + n) % n;
    const hit = risk(to, v.counts[foe]);
    const spare = rest.reduce((a, c) => a + keep(c), 0);
    const safe = rest.filter(escapes).length;

    // How likely the total comes back high with nothing left to answer it.
    const near = Math.max(0, (to - 70) / 29);
    const back = n === 2 ? 1 : 1.6 / n;
    const mine = safe ? 0.04 * near : (0.25 + 0.5 * back) * near * (to >= 90 ? 1.2 : 0.6);

    let gain = hit * (n === 2 ? 1.4 : 1.1);
    if (hard && n > 2) {
      if (v.scores[foe] === leader && leader > 0) gain *= 1.25;
    }
    const climb = hard ? 0 : (to - v.total) * 0.01;
    return gain - mine * (hard ? 0.8 : 0.6) + spare * (hard ? 0.22 : 0.15) + climb;
  };
  const noise = hard ? 0.03 : 0.12;
  return bestOf(options, (o) => rate(o) + random.next() * noise, random)!;
}
