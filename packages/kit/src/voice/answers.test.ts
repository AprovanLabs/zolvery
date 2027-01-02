import { expect, it } from 'vitest';
import {
  afterLead,
  matchKnown,
  meantAnswer,
  spokenAmount,
  spokenLetter,
  spokenSpan,
  spokenText,
  spokenWord,
} from './answers';

it('keeps the answer without its lead-in', () => {
  expect(spokenText('I think it’s New Zealand.')).toBe('New Zealand');
  expect(spokenText('Um, my answer is the Eiffel Tower')).toBe('the Eiffel Tower');
  expect(spokenText('Is it Peru?')).toBe('Peru');
  expect(spokenText('Salt, pepper and oil')).toBe('Salt, pepper and oil');
  expect(spokenText('maybe')).toBe('maybe');
  expect(meantAnswer('I guess cats')).toBe(true);
  expect(meantAnswer('cats')).toBe(false);
  expect(afterLead('At least: 40', ['at least'])).toBe('40');
  expect(afterLead('40', ['at least'])).toBeNull();
});

it('reads a single word and no phrase', () => {
  expect(spokenWord('I think a Kite.')).toBe('kite');
  expect(spokenWord('K I T E')).toBe('kite');
  expect(spokenWord('café')).toBe('cafe');
  expect(spokenWord('call me tomorrow')).toBe('');
  expect(spokenWord('room 12')).toBe('');
});

it('reads numbers of any size', () => {
  const cases: [string, number][] = [
    ['42', 42],
    ['about 2.5 million', 2.5e6],
    ['25k', 25000],
    ['$1,250,000', 1250000],
    ['minus 3', -3],
    ['-3', -3],
    ['two point five', 2.5],
    ['one hundred and twenty thousand', 120000],
    ['a million', 1e6],
    ['half a million', 5e5],
    ['nineteen ninety four', 1994],
    ['fifteen hundred', 1500],
    ['three and a half billion', 3.5e9],
    ['I think 300 people', 300],
    ['3 times 10 to the 8', 3e8],
    ['0.05', 0.05],
  ];
  for (const [said, n] of cases) expect(spokenAmount(said), said).toBe(n);
  expect(spokenAmount('call me at 5')).toBeNull();
  expect(spokenAmount('call me at 5', true)).toBe(5);
  expect(spokenAmount('2 or 3')).toBeNull();
});

it('reads spans', () => {
  const cases: [string, [number, number]][] = [
    ['between 20 and 50', [20, 50]],
    ['20 to 50', [20, 50]],
    ['20-50', [20, 50]],
    ['from fifty to twenty', [20, 50]],
    ['2 to 5 million', [2e6, 5e6]],
    ['500 to 2 thousand', [500, 2000]],
    ['somewhere between 1,000 and 2,500 years', [1000, 2500]],
    ['one hundred to two hundred and fifty', [100, 250]],
    ['-10 to -5', [-10, -5]],
  ];
  for (const [said, n] of cases) expect(spokenSpan(said), said).toEqual(n);
  expect(spokenSpan('40')).toBeNull();
});

it('reads letters', () => {
  expect(spokenLetter('B')).toBe('b');
  expect(spokenLetter('bee')).toBe('b');
  expect(spokenLetter('B as in bravo')).toBe('b');
  expect(spokenLetter('is there an E?')).toBe('e');
  expect(spokenLetter('the letter Q')).toBe('q');
  expect(spokenLetter('double u')).toBe('w');
  expect(spokenLetter('okay')).toBeNull();
  expect(spokenLetter('skip this one')).toBeNull();
});

it('matches known names', () => {
  const known = [
    'Philippines',
    'Côte d’Ivoire',
    'Niger',
    'Nigeria',
    'North Korea',
    'South Korea',
    'Iran',
    'Iraq',
  ].map((name) => ({ name, aliases: name.startsWith('C') ? ['Ivory Coast'] : undefined }));
  expect(matchKnown('I think Nigeria', known)).toEqual({ names: ['Nigeria'], exact: true });
  expect(matchKnown('ivory coast', known)?.names).toEqual(['Côte d’Ivoire']);
  expect(matchKnown("cote d'ivoire", known)?.exact).toBe(true);
  expect(matchKnown('Filipines', known)?.names).toEqual(['Philippines']);
  expect(matchKnown('Korea', known)?.names).toEqual(['North Korea', 'South Korea']);
  expect(matchKnown('banana', known)).toBeNull();
  expect(matchKnown('definitely looks like Niger to me', known, true)?.names).toEqual(['Niger']);
});
