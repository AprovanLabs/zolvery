import { describe, expect, it } from 'vitest';
import { aceLow, combinations, findMelds, isMeld, parseCards, pipValue, sortByRank } from '.';

const cards = parseCards;

describe('card sets', () => {
  it('counts and orders cards', () => {
    expect(cards('AS 7H KD').map(aceLow)).toEqual([1, 7, 13]);
    expect(cards('AS 7H TD QC').map(pipValue)).toEqual([1, 7, 10, 10]);
    expect(sortByRank(cards('2H AS 9C 9S'))).toEqual(cards('AS 9S 9C 2H'));
    expect(sortByRank(cards('2H AS 9C'), { low: true, power: aceLow })).toEqual(cards('AS 2H 9C'));
  });

  it('lists combinations', () => {
    expect(combinations([1, 2, 3], 2)).toEqual([
      [1, 2],
      [1, 3],
      [2, 3],
    ]);
    expect(combinations([1, 2, 3, 4, 5, 6], 4)).toHaveLength(15);
    expect(combinations([1], 0)).toEqual([[]]);
    expect(combinations([1], 2)).toEqual([]);
  });

  it('knows sets and runs', () => {
    expect(isMeld(cards('7H 7C 7D'))).toBe(true);
    expect(isMeld(cards('3S AS 2S'))).toBe(true);
    expect(isMeld(cards('QS KS AS'))).toBe(false);
    expect(isMeld(cards('3S 4S 6S'))).toBe(false);
    expect(isMeld(cards('3S 4H 5S'))).toBe(false);
    expect(isMeld(cards('3S 4S'))).toBe(false);
  });

  it('finds the melds that leave the least deadwood', () => {
    const m = findMelds(cards('KD 3S AS 7H 2S 7D 9C 7C TC JC'));
    expect(m.melds).toEqual([cards('AS 2S 3S'), cards('7C 7D 7H'), cards('9C TC JC')]);
    expect(m.deadwood).toEqual(['KD']);
    expect(m.points).toBe(10);
    // The seven of spades serves the run, leaving the cheaper sevens over.
    const shared = findMelds(cards('7S 7H 7D 8S 9S'));
    expect(shared.melds).toEqual([cards('7S 8S 9S')]);
    expect(shared.points).toBe(14);
    // Four of a kind can spare one for a run.
    expect(findMelds(cards('5S 5H 5D 5C 6S 7S')).points).toBe(0);
    expect(findMelds([])).toEqual({ melds: [], deadwood: [], points: 0 });
    expect(findMelds(cards('2C 9H'), () => 1).points).toBe(2);
  });
});
