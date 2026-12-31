import { describe, expect, it } from 'vitest';
import { parseCards as cards, findSets, groupByRank, isSet, type PlayingCard } from '.';

const wild = (c: PlayingCard) => c[0] === '2';

describe('sets with wild cards', () => {
  it('groups cards by rank', () => {
    expect(groupByRank(cards('KS 7H KD 7C 9D'))).toEqual([
      cards('7H 7C'),
      cards('9D'),
      cards('KS KD'),
    ]);
    expect(groupByRank([])).toEqual([]);
  });

  it('knows a set', () => {
    expect(isSet(cards('7H 7C 7D'))).toBe(true);
    expect(isSet(cards('7H 7C 2D'))).toBe(false);
    expect(isSet(cards('7H 7C 2D'), { wild })).toBe(true);
    expect(isSet(cards('7H 2C 2D'), { wild })).toBe(false);
    expect(isSet(cards('7H 7C 2D 2C 2S'), { wild })).toBe(false);
    expect(isSet(cards('7H 7C 2D 2C 2S'), { wild, wilds: 3 })).toBe(true);
    expect(isSet(cards('2H 2C 2D'), { wild })).toBe(false);
    expect(isSet(cards('7H 7C 8D'), { wild })).toBe(false);
  });

  it('finds sets and grows laid ones', () => {
    const plan = findSets(cards('7H 7C 7D 9C 9D KS QD'), { laid: [cards('KC KH KD')] });
    expect(plan.sets).toEqual([cards('KC KH KD KS'), cards('7H 7C 7D')]);
    expect(plan.rest).toEqual(cards('9C 9D QD'));
    expect(plan.points).toBe(7);
  });

  it('spends wild cards where they score most', () => {
    const score = (set: readonly PlayingCard[]) => set.length + (set.length >= 5 ? 10 : 0);
    const plan = findSets(cards('2H 2C 9C 9D'), {
      wild,
      laid: [cards('KC KH KD KS')],
      score,
    });
    expect(plan.sets).toEqual([cards('KC KH KD KS 2H'), cards('9C 9D 2C')]);
    expect(plan.points).toBe(18);
    const thrifty = findSets(cards('2H 7H 7C 7D'), { wild, score: () => 1 });
    expect(thrifty.rest).toEqual(['2H']);
  });
});
