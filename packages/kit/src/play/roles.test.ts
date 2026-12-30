import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import {
  anonymousVotes,
  awaitingVotes,
  type Ballot,
  castVote,
  countVotes,
  deduce,
  forTable,
  hasMajority,
  hasVoted,
  hiddenRoles,
  isSeat,
  mostVotes,
  privateVotes,
  readClaim,
  readSeats,
  readStance,
  readStatement,
  seatOrder,
  suspectCount,
  votesBySeat,
  whim,
} from './roles';

const random = chance('ab'.repeat(32));

describe('seats', () => {
  it('reads and orders seats', () => {
    expect(isSeat(2, 3)).toBe(true);
    expect(isSeat(3, 3)).toBe(false);
    expect(isSeat('1', 3)).toBe(false);
    expect(readSeats([3, 1], 5, 2)).toEqual([1, 3]);
    expect(() => readSeats([1, 1], 5, 2)).toThrow(/once/);
    expect(() => readSeats([1], 5, 2)).toThrow(/Choose 2/);
    expect(readSeats([2, 0], 5, 1, 3)).toEqual([0, 2]);
    expect(() => readSeats([], 5, 1, 3)).toThrow(/1 to 3/);
    expect(() => readSeats([9], 5, 1)).toThrow(/no such/);
    expect(seatOrder(4, 2)).toEqual([2, 3, 0, 1]);
    expect(forTable({ 5: 'a', 7: 'b' }, 6)).toBe('a');
    expect(forTable({ 5: 'a', 7: 'b' }, 9)).toBe('b');
  });
});

describe('hidden roles', () => {
  type R = 'seer' | 'folk' | 'spy';
  const cast = hiddenRoles<R, 'good' | 'bad', 'foe'>({
    sides: { seer: 'good', folk: 'good', spy: 'bad' },
    sees: (viewer, _, side) => (viewer !== 'folk' && side === 'bad' ? 'foe' : null),
  });
  const roles: R[] = ['seer', 'folk', 'spy', 'spy'];

  it('deals, hides, and reveals', () => {
    expect(cast.deal(4, ['seer', 'spy'], 'folk', random).sort()).toEqual([
      'folk',
      'folk',
      'seer',
      'spy',
    ]);
    expect(cast.see(roles, 0)).toEqual(['seer', null, 'foe', 'foe']);
    expect(cast.see(roles, 1)).toEqual([null, 'folk', null, null]);
    expect(cast.see(roles, null)).toEqual([null, null, null, null]);
    expect(cast.see(roles, null, true)).toEqual(roles);
    expect(cast.see(roles, 0, (i) => (i === 2 ? 'spy' : i === 1))).toEqual([
      'seer',
      'folk',
      'spy',
      'foe',
    ]);
    expect(cast.win(roles, 'bad', 'Spies win')).toEqual({ winners: [2, 3], label: 'Spies win' });
  });
});

describe('votes', () => {
  it('collects secret ballots', () => {
    const b: Ballot<boolean>[] = [];
    castVote(b, 2, true);
    castVote(b, 0, false);
    expect(() => castVote(b, 2, false)).toThrow(/already/);
    expect(hasVoted(b, 0)).toBe(true);
    expect(awaitingVotes(b, [0, 1, 2])).toEqual([1]);
    expect(privateVotes(b, 0)).toEqual([{ seat: 0, vote: false }]);
    expect(privateVotes(b, null, () => true)).toEqual([]);
    expect(votesBySeat(b, 3)).toEqual([false, null, true]);
    expect(countVotes(anonymousVotes(b, random), true)).toBe(1);
  });

  it('decides', () => {
    expect(hasMajority([true, true, false])).toBe(true);
    expect(hasMajority([true, false])).toBe(false);
    expect(mostVotes([1, 1, 2])).toBe(1);
    expect(mostVotes([1, 2])).toBe(null);
    expect(mostVotes([1, null])).toBe(null);
    expect(mostVotes([1, 2], 'latest')).toBe(2);
    expect(mostVotes([1, null, null], 'ignore')).toBe(1);
    expect(mostVotes([1, 2], 'ignore')).toBe(null);
  });
});

describe('talk', () => {
  it('checks statements', () => {
    expect(() => readStatement('hi')).toThrow();
    expect(readStance(undefined, 5)).toBe(null);
    expect(readStance({ kind: 'trust', target: 1, x: 1 }, 5)).toEqual({ kind: 'trust', target: 1 });
    expect(() => readStance({ kind: 'hate', target: 1 }, 5)).toThrow();
    expect(readClaim('seer', ['seer'])).toBe('seer');
    expect(() => readClaim('spy', ['seer'])).toThrow();
    expect(
      suspectCount([{ kind: 'suspect', target: 1 }, null, { kind: 'trust', target: 1 }], 1),
    ).toBe(1);
  });
});

describe('deduction', () => {
  it('weighs every possible side', () => {
    const known = [false, null, null, null, null];
    const even = deduce({ known, count: 2 });
    expect(even.odds[0]).toBe(0);
    expect(even.odds[1]).toBeCloseTo(0.5);
    expect(even.risk([1, 2])).toBeCloseTo(5 / 6);
    expect(deduce({ known, count: [0, 1] }).odds[1]).toBeCloseTo(0.2);
    expect(even.risk([1, 2], 2)).toBeCloseTo(1 / 6);
    const sure = deduce({
      known,
      count: 2,
      groups: [{ seats: [1, 2], weights: [-Infinity, -Infinity, 0] }],
    });
    expect(sure.odds).toEqual([0, 1, 1, 0, 0]);
    const lean = deduce({ known, count: 1, lean: [0, 2, 0, 0, 0], pairs: [[2, 3, 0, -9, -9, 0]] });
    expect(lean.odds[1]).toBeGreaterThan(0.8);
    expect(lean.odds[2]).toBeLessThan(0.01);
    expect(
      deduce({ known, count: 1, groups: [{ seats: [1], weights: [-Infinity] }] }).risk([1]),
    ).toBe(0);
  });

  it('keeps whims stable', () => {
    expect(whim(1, 2, 3)).toBe(whim(1, 2, 3));
    expect(whim(1, 2, 3)).not.toBe(whim(1, 2, 4));
    expect(whim(7)).toBeLessThan(1);
  });
});
