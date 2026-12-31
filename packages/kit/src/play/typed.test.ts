import { describe, expect, it } from 'vitest';
import { entryName, matchTyped, typedKey, typedText } from './typed';

describe('typed answers', () => {
  const list = ['Côte d’Ivoire|Ivory Coast', 'Iran', 'Iraq', 'Saint Lucia', 'Gambia', 'Apollo 11'];

  it('ignores case, accents, and punctuation', () => {
    expect(typedKey("  The Côte d'Ivoire ")).toBe('cotedivoire');
    expect(typedKey('Trinidad & Tobago')).toBe(typedKey('trinidad and tobago'));
    expect(entryName(list[0])).toBe('Côte d’Ivoire');
  });

  it('finds exact names and aliases first', () => {
    expect(matchTyped('ivory coast', list)).toBe(0);
    expect(matchTyped('cote divoire', list)).toBe(0);
    expect(matchTyped('iraq', list)).toBe(2);
    expect(matchTyped('St. Lucia', list)).toBe(3);
    expect(matchTyped('the gambia', list)).toBe(4);
  });

  it('forgives small slips that point one way', () => {
    expect(matchTyped('gmabia', list)).toBe(4);
    expect(matchTyped('ivory coaast', list)).toBe(0);
    expect(matchTyped('irag', list)).toBe(-1);
    expect(matchTyped('apollo 12', list)).toBe(-1);
    expect(matchTyped('zambia', ['Gambia', 'Zambia'])).toBe(1);
    expect(matchTyped('kambia', ['Gambia', 'Zambia'])).toBe(-1);
  });

  it('reads only real text', () => {
    expect(typedText('  New   York ')).toBe('New York');
    expect(typedText(4)).toBe('');
    expect(typedText('?!')).toBe('');
  });
});
