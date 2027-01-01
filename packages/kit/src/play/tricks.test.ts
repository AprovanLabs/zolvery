import { describe, expect, it } from 'vitest';
import { parseCards, rankValue } from './cards';
import { judgeTrick, matchRules, rankRules } from './tricks';

const trick = (text: string) => parseCards(text).map((card, seat) => ({ seat, card }));

describe('judgeTrick', () => {
  it('follows suits without a judge', () => {
    expect(judgeTrick(trick('5H AS 9H'))!.seat).toBe(2);
    expect(judgeTrick(trick('5H 2C AH'), { trump: 'C' })!.seat).toBe(1);
    expect(judgeTrick([], rankRules())).toBeNull();
  });

  it('ignores suits and settles equal cards', () => {
    const t = trick('5H 9S 9C 3D');
    expect(judgeTrick(t, rankRules())!.seat).toBe(1);
    expect(judgeTrick(t, rankRules({ ties: 'last' }))!.seat).toBe(2);
    expect(judgeTrick(t, rankRules({ ties: 'tie' }))).toBeNull();
    expect(judgeTrick(trick('9S 9C TS'), rankRules({ ties: 'tie' }))!.seat).toBe(2);
    expect(judgeTrick(t, rankRules({ power: (c) => -rankValue(c) }))!.seat).toBe(3);
  });

  it('gives the trick to the last match or wild card', () => {
    const r = matchRules(['7']);
    expect(judgeTrick(trick('9H AS KC'), r)!.seat).toBe(0);
    expect(judgeTrick(trick('9H 9S KC'), r)!.seat).toBe(1);
    expect(judgeTrick(trick('9H 9S 7C KC'), r)!.seat).toBe(2);
    expect(judgeTrick(trick('9H 7S 9C'), r)!.seat).toBe(2);
    expect(judgeTrick(trick('9H 7S'), matchRules())!.seat).toBe(0);
  });
});
