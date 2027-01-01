import { expect, it } from 'vitest';
import { brief, chipsFit, optionsRow, pickChips, spread } from './chips';
import type { Choice } from './choices';

it('draws cards and journeys briefly', () => {
  expect(brief('Lead the four of spades')).toMatchObject(['Lead ', { rank: '4', red: false }]);
  expect(brief('Move from a5 to b5')).toEqual(['Move a5 → b5']);
  expect(brief('Choose a stake from 1 to 100')).toEqual(['Choose a stake from 1 to 100']);
});

it('says shared words once', () => {
  expect(spread(['Give the socks to Dev', 'Give the socks to June'])).toEqual({
    lead: 'Give the socks to',
    parts: ['Dev', 'June'],
  });
  expect(spread(['Roll', 'Bank'])).toEqual({ parts: ['Roll', 'Bank'] });
});

it('keeps short options on one row', () => {
  expect(optionsRow(['Knight to c3', 'Knight to f3'], 360)).not.toBeNull();
  const long = 'Move piece from row 6, column 1 to row 5, column 2';
  expect(optionsRow([long, `${long} again`, 'Get a hint'], 360)).toBeNull();
});

it('draws numbered things as tiles', () => {
  const c = (thing: string) => ({ label: `Choose ${thing}`, thing }) as Choice;
  const chips = pickChips([c('3'), c('7')]);
  expect(chips.map((x) => x.look)).toEqual(['tile', 'tile']);
  expect(chipsFit(chips, 360)).toBe(true);
  expect(
    chipsFit(pickChips([c('A rather long answer indeed'), c('Another long answer')]), 360),
  ).toBe(false);
});
