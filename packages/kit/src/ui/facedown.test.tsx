import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Trick } from './cards';
import { arrive, start, type TrickPlay } from './pace';

const hands = [{ name: 'P0' }, { name: 'P1' }, { name: 'P2' }];

it('draws a face-down play without naming its card', () => {
  const plays: TrickPlay[] = [
    { seat: 0, card: '9S' },
    { seat: 1, card: '2H', down: 'Face-down trump' },
  ];
  const html = renderToStaticMarkup(<Trick plays={plays} hands={hands} />);
  expect(html).toContain('data-down');
  expect(html).toContain('P1: Face-down trump');
  expect(html).not.toContain('Two of hearts');
});

it('keeps face-down cards in place when the trick ends', () => {
  const before = start({ plays: [{ seat: 0, card: '2H', down: true }], last: null, id: null });
  const plays: TrickPlay[] = [
    { seat: 0, card: 'KH' },
    { seat: 1, card: '3H' },
  ];
  const after = arrive(before, { plays: [], last: { plays, winner: 0 }, id: 1 }, () => false);
  expect(after.shown).toEqual(plays);
});
