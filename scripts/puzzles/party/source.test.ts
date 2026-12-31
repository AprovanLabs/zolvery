import { describe, expect, it } from 'vitest';
import { promptBank, writePrompts } from '../../../packages/kit/src/play/party';
import { bankProblems, checkedDecks, partyDecks, taggedDecks } from './source';

describe('party prompt source', () => {
  it('tags a good supply for each use', () => {
    for (const use of ['act', 'describe', 'draw'] as const) {
      const decks = partyDecks({ use, leveled: true });
      expect(bankProblems(decks)).toEqual([]);
      expect(promptBank(writePrompts(decks)).size).toBeGreaterThan(400);
    }
    expect(taggedDecks().every((d) => d.figure)).toBe(true);
  });

  it('reads the checked decks', () => {
    const [d] = partyDecks({ from: checkedDecks(), decks: ['movies'] });
    expect(d.prompts.length).toBeGreaterThan(100);
  });

  it('finds problems', () => {
    const deck = (prompts: any[]) => [{ id: 'x', name: 'X', prompts }];
    expect(bankProblems(deck(['Cat', 'the cat']))).toHaveLength(1);
    expect(bankProblems(deck(['Cat']), { pairs: true })).toHaveLength(1);
    expect(
      bankProblems(
        deck([
          { text: 'A', pair: 'B' },
          { text: 'B', pair: 'A' },
        ]),
      ),
    ).toHaveLength(1);
  });
});
