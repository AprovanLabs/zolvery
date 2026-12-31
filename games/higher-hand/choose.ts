// Turns one press on a card into a sensible choice of cards.
import type { PlayingCard } from 'zolvery';
import { cardsFor, count, holds, isBomb, power, type Shape, shapeOf, sorted, TWO } from './shapes';

const same = (a: Shape, b: Shape) => a.run === b.run && a.size === b.size;

/** The choice after pressing `card` while answering `on`. */
export function answer(
  hand: readonly PlayingCard[],
  picked: readonly PlayingCard[],
  card: PlayingCard,
  on: Shape,
  options: readonly Shape[],
): PlayingCard[] {
  if (picked.includes(card)) return [];
  const rank = power(card);
  const now = shapeOf(picked);
  const fits = options.filter((s) => holds(s, rank));
  if (!fits.length) return picked.slice();
  if (now && !now.run && now.rank === rank) {
    const bigger = fits.find((s) => !s.run && s.size > now.size);
    if (bigger) return cardsFor(hand, bigger, [...picked, card]);
  }
  const match = fits.filter((s) => same(s, on));
  const pick = match.find((s) => s.rank === rank) ?? match[match.length - 1] ?? fits[0];
  return cardsFor(hand, pick, [card]);
}

/** The choice after pressing `card` while leading. */
export function opening(
  hand: readonly PlayingCard[],
  picked: readonly PlayingCard[],
  card: PlayingCard,
): PlayingCard[] {
  if (picked.includes(card)) return picked.filter((c) => c !== card);
  const more = sorted([...picked, card]);
  if (shapeOf(more)) return more;
  const ranks = more.map(power);
  const lo = ranks[0];
  const hi = ranks[ranks.length - 1];
  const apart = ranks.every((r, i) => !i || r !== ranks[i - 1]);
  if (apart && hi < TWO && hi - lo >= 2) {
    const c = count(hand);
    const run = { run: true, rank: lo, size: hi - lo + 1 };
    let whole = true;
    for (let r = lo; r <= hi; r++) if (!c[r]) whole = false;
    if (whole) return cardsFor(hand, run, more);
  }
  return more;
}

/** Whether a card belongs to any answer. */
export const usable = (options: readonly Shape[], card: PlayingCard) =>
  options.some((s) => holds(s, power(card)));

export const onlyBombs = (options: readonly Shape[], on: Shape) =>
  !isBomb(on) && options.length > 0 && options.every(isBomb);
