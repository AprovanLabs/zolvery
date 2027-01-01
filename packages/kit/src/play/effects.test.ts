import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import { deckOf, deckRules } from './decklist';
import { cardEffects, clash, isLane, laneTargets, openLanes } from './effects';
import { planTurn } from './search';

describe('deck rules', () => {
  const rules = deckRules({
    cards: {
      big: { cost: 3, group: 'a' },
      imp: { cost: 1, group: 'a' },
      one: { cost: 2, group: 'a', copies: 1 },
      foe: { cost: 1, group: 'b' },
      any: { cost: 2 },
      out: { cost: 1, copies: 0 },
    },
    size: 5,
  });

  it('adds, removes, and sorts within limits', () => {
    expect(rules.pool).toEqual(['imp', 'foe', 'one', 'any', 'big']);
    let d = rules.add(['big'], 'imp');
    expect(d).toEqual(['imp', 'big']);
    d = rules.add(d, 'one');
    expect(rules.canAdd(d, 'one')).toBe(false);
    expect(rules.canAdd(d, 'foe')).toBe(false);
    expect(rules.add(d, 'foe')).toEqual(d);
    expect(rules.remove(d, 'one')).toEqual(['imp', 'big']);
    expect(rules.curve(d)).toEqual([
      { cost: 1, count: 1 },
      { cost: 2, count: 1 },
      { cost: 3, count: 1 },
    ]);
  });

  it('refuses bad decks', () => {
    expect(rules.problem('x')).toMatch(/list/);
    expect(rules.problem([])).toMatch(/5 cards/);
    expect(rules.problem(deckOf({ imp: 3, big: 2 }))).toMatch(/at most 2/);
    expect(rules.problem(deckOf({ imp: 2, big: 2, foe: 1 }))).toMatch(/one group/);
    for (const bad of ['out', 'nope', '__proto__', 4])
      expect(rules.problem([...deckOf({ imp: 2, big: 2 }), bad])).toMatch(/unknown/);
    expect(() => rules.read(null)).toThrow();
    expect(rules.read(deckOf({ big: 2, one: 1, imp: 2 }))[0]).toBe('imp');
  });

  it('fills a deck', () => {
    const d = rules.fill(['any'], { prefer: ['big', 'any'], group: 'a' });
    expect(rules.problem(d)).toBeNull();
    expect(rules.count(d, 'big')).toBe(1);
    expect(rules.groups(d)).toEqual(['a']);
    expect(rules.same(d, d.slice().reverse())).toBe(true);
    expect(rules.problem(rules.fill(['imp'], { random: chance('ab'.repeat(32)) }))).toBeNull();
    expect(rules.fill([], { group: 'b' })).toHaveLength(4);
  });
});

describe('card effects', () => {
  const book = cardEffects<{ n: number }, 'play' | 'arrive', 'add' | 'take'>({
    when: { play: '', arrive: 'On arrival' },
    actions: {
      add: {
        run: (s, n) => {
          s.n += n;
        },
        say: (n) => `add ${n}`,
        tag: (n) => `+${n}`,
      },
      take: {
        run: (s, n) => {
          s.n -= n;
        },
        say: (n) => `take ${n}`,
        useful: (s) => s.n > 0,
      },
    },
  });
  const fx = [
    { when: 'arrive' as const, do: 'add' as const, n: 2 },
    { when: 'arrive' as const, do: 'take' as const },
  ];

  it('runs and words effects from one table', () => {
    const s = { n: 0 };
    const from = { seat: 0, at: -1 };
    expect(book.useful(s, [fx[1]], 'arrive', from)).toBe(false);
    book.run(s, fx, 'play', from);
    expect(s.n).toBe(0);
    book.run(s, fx, 'arrive', from);
    expect(s.n).toBe(1);
    expect(book.say(fx)).toBe('On arrival: add 2 and take 1.');
    expect(book.say([{ when: 'play', do: 'add' }])).toBe('Add 1.');
    expect(book.tag(fx)).toBe('+2');
    expect(book.say(undefined)).toBe('');
  });

  it('finds pieces in lanes', () => {
    const sides = [
      [1, 1, 1],
      [null, 1, 1],
    ];
    const at = (aim: Parameters<typeof laneTargets>[3]) =>
      laneTargets(sides, 0, 1, aim).map((p) => `${p.seat}${p.lane}`);
    expect(at('here')).toEqual(['01']);
    expect(at('across')).toEqual(['11']);
    expect(at('beside')).toEqual(['00', '02']);
    expect(at('others')).toEqual(['00', '02']);
    expect(at('theirs')).toEqual(['11', '12']);
    expect(at('all')).toHaveLength(5);
    expect(laneTargets(sides, 0, 0, 'beside')).toHaveLength(1);
    expect(openLanes(sides[1])).toEqual([0]);
    expect([isLane(2, 3), isLane(3, 3), isLane('1', 3)]).toEqual([true, false, false]);
    expect(clash(5, 3)).toEqual([2, 0]);
    expect(clash(3, 3, 1)).toEqual([1, 0]);
  });
});

describe('planTurn', () => {
  type S = { left: number; got: number[] };
  const plan = (root: S, worth: number[]) =>
    planTurn(root, {
      moves: (s) => worth.map((_, i) => i).filter((i) => !s.got.includes(i) && s.left > 0),
      apply: (s, i) => ({ left: s.left - 1, got: [...s.got, i] }),
      score: (s) => s.got.reduce((n, i) => n + worth[i], 0),
      key: (s) => s.got.slice().sort().join(),
    });

  it('plans several moves and stops when more would hurt', () => {
    expect(plan({ left: 2, got: [] }, [1, 5, 3]).moves).toEqual([1, 2]);
    expect(plan({ left: 3, got: [] }, [2, -1]).moves).toEqual([0]);
    expect(plan({ left: 3, got: [] }, [-2]).moves).toEqual([]);
  });
});
