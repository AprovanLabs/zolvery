import { expect, it } from 'vitest';
import {
  type Bout,
  beatsAttack,
  boutCards,
  boutTargets,
  coverAttacks,
  fewestWins,
  markOut,
  nextInPlay,
  openBouts,
  seatsInPlay,
  shedOrdinal,
  shedPlace,
  shedResult,
  sortByTrump,
  stillInPlay,
} from './bouts';
import type { PlayingCard } from './cards';

const can = (c: PlayingCard, a: PlayingCard) => beatsAttack(c, a, { trump: 'H' });

it('beats an attack with a higher card or a trump', () => {
  expect(can('9S', '7S')).toBe(true);
  expect(can('6S', '7S')).toBe(false);
  expect(can('6H', 'AS')).toBe(true);
  expect(can('AS', '6H')).toBe(false);
  expect(can('AD', '6S')).toBe(false);
});

it('finds the attacks a card can answer', () => {
  const bouts: Bout[] = [
    { attack: '7S', defense: '8S' },
    { attack: '7D' },
    { attack: '9S' },
    { attack: null, hidden: true },
  ];
  expect(openBouts(bouts)).toEqual([1, 2]);
  expect(boutTargets(bouts, 'TS', can)).toEqual([2]);
  expect(boutTargets(bouts, '6H', can)).toEqual([1, 2]);
  expect(boutCards(bouts)).toEqual(['7S', '8S', '7D', '9S']);
});

it('covers several attacks at once', () => {
  expect(coverAttacks<PlayingCard>(['6H', '9S'], ['7S', '8D'], can)).toEqual(['9S', '6H']);
  expect(coverAttacks<PlayingCard>(['6H', '6D'], ['7S', '8D'], can)).toBeNull();
  expect(coverAttacks<PlayingCard>([], ['7S'], can)).toBeNull();
});

it('passes turns around seats that went out', () => {
  const out = [2];
  expect(seatsInPlay(4, out, 3)).toEqual([3, 0, 1]);
  expect(nextInPlay(1, 4, out)).toBe(3);
  expect(stillInPlay(2, 4, out)).toBe(3);
  expect(stillInPlay(1, 4, out)).toBe(1);
  expect(markOut(out, [0, 3, 0, 0], 3)).toEqual([3, 0]);
  expect(shedPlace(out, 3)).toBe(2);
  expect(shedPlace(out, 1)).toBe(0);
  expect([1, 2, 3, 4, 11, 22].map(shedOrdinal)).toEqual([
    '1st',
    '2nd',
    '3rd',
    '4th',
    '11th',
    '22nd',
  ]);
});

it('ends once one seat is left', () => {
  expect(shedResult([2], 3)).toBeNull();
  expect(shedResult([2, 0], 3)).toEqual({ winners: [2] });
  expect(shedResult([2, 0], 3, { all: true, label: 'Done' })).toEqual({
    winners: [0, 2],
    label: 'Done',
  });
  expect(shedResult([0, 1], 2)).toEqual({ winners: [] });
  expect(fewestWins([3, 1, 4])).toEqual({ winners: [1] });
  expect(fewestWins([1, 1, 4])).toEqual({ winners: [] });
  expect(fewestWins([0, 0, 4], [1, 0])).toEqual({ winners: [1] });
});

it('puts trumps last', () => {
  expect(sortByTrump(['AS', '7H', '6S'], 'S')).toEqual(['7H', '6S', 'AS']);
});
