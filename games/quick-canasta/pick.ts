// Choosing cards in a hand with few taps: one tap takes every card of a rank.
import type { PlayingCard, Rank } from 'zolvery';
import {
  find,
  isCanasta,
  isWild,
  type Lay,
  type Meld,
  rankIn,
  tryLay,
  WILDS,
  wildsIn,
} from './rules';

export interface Pick {
  /** The matching card that was tapped. Its whole group is chosen. */
  card: PlayingCard | null;
  wilds: PlayingCard[];
}

export const NONE: Pick = { card: null, wilds: [] };

export const groupOf = (hand: PlayingCard[], c: PlayingCard) => hand.filter((x) => x[0] === c[0]);

export const chosen = (hand: PlayingCard[], p: Pick) => [
  ...(p.card ? groupOf(hand, p.card) : []),
  ...p.wilds,
];

/** The one card a discard would throw. */
export const tossed = (p: Pick): PlayingCard | null =>
  p.card ?? (p.wilds.length === 1 ? p.wilds[0] : null);

const lay = (cards: PlayingCard[], onto?: Rank): Lay =>
  onto && cards.every(isWild) ? { cards, onto } : { cards };

const fits = (hand: PlayingCard[], melds: Meld[], l: Lay) =>
  typeof tryLay(hand, melds, [l]) !== 'string';

export function press(hand: PlayingCard[], melds: Meld[], p: Pick, c: PlayingCard): Pick {
  if (isWild(c)) {
    if (p.wilds.includes(c)) return { ...p, wilds: p.wilds.filter((w) => w !== c) };
    const wilds = [...p.wilds, c];
    // A wild card that can't join the chosen cards starts a new choice.
    if (p.card && !fits(hand, melds, lay([...groupOf(hand, p.card), ...wilds])))
      return { card: null, wilds: [c] };
    return { card: p.card, wilds: wilds.length > WILDS ? [c] : wilds };
  }
  if (p.card && p.card[0] === c[0]) return NONE;
  const keep = p.wilds.length > 0 && fits(hand, melds, lay([...groupOf(hand, c), ...p.wilds]));
  return { card: c, wilds: keep ? p.wilds : [] };
}

export interface Offer {
  lay: Lay;
  /** Wild cards the offer adds by itself. */
  extra: number;
  canasta: boolean;
  grows: boolean;
}

function offer(hand: PlayingCard[], melds: Meld[], l: Lay, extra: number): Offer | null {
  const a = tryLay(hand, melds, [l]);
  if (typeof a === 'string') return null;
  const r = rankIn(l.cards) ?? l.onto!;
  const was = find(melds, r);
  return {
    lay: l,
    extra,
    canasta: isCanasta(find(a.melds, r)!) && !(was && isCanasta(was)),
    grows: !!was,
  };
}

/** What the chosen cards can do: the plainest play, and a canasta if more wild cards make one. */
export function offers(hand: PlayingCard[], melds: Meld[], p: Pick): Offer[] {
  if (!p.card) return [];
  const base = chosen(hand, p);
  const spare = p.wilds.length ? [] : hand.filter(isWild);
  const all: Offer[] = [];
  for (let k = 0; k <= Math.min(spare.length, WILDS); k++) {
    const o = offer(hand, melds, lay([...base, ...spare.slice(0, k)]), k);
    if (o) all.push(o);
  }
  if (!all.length) return [];
  const big = all.find((o) => o.canasta);
  return big && big !== all[0] ? [all[0], big] : [all[0]];
}

/** What tapping one of your own sets would add to it. */
export function onto(hand: PlayingCard[], melds: Meld[], p: Pick, m: Meld): Lay | null {
  const r = rankIn(m)!;
  const cards =
    p.card && p.card[0] !== r
      ? p.wilds
      : p.card || p.wilds.length
        ? chosen(hand, p)
        : hand.filter((c) => c[0] === r);
  if (!cards.length) return null;
  const l = lay(cards, r);
  return fits(hand, melds, l) ? l : null;
}

/** Why tapping one of your own sets does nothing. */
export function whyNot(hand: PlayingCard[], melds: Meld[], p: Pick, m: Meld): string {
  const r = rankIn(m)!;
  const cards = p.card && p.card[0] !== r ? p.wilds : chosen(hand, p);
  const some = cards.length ? cards : hand.filter((c) => c[0] === r);
  if (some.length) {
    const a = tryLay(hand, melds, [lay(some, r)]);
    if (typeof a === 'string') return `${a}.`;
  }
  if (hand.some(isWild) && wildsIn(m) < WILDS) return 'Choose a wild 2 first to add it here.';
  return 'You have no cards that fit this set.';
}
