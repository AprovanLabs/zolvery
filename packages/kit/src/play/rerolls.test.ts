import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import {
  closeRound,
  endTurn,
  faceCounts,
  handOver,
  hasPlayed,
  keepSets,
  keptDice,
  lastTurn,
  miniKeep,
  miniReroll,
  openDice,
  penalize,
  readRival,
  rerollOdds,
  rerollTurn,
  reward,
  rivalsOf,
  rollsLeft,
  roundLeaders,
  roundsResult,
  roundsSummary,
  roundWords,
  seatAfter,
  startRounds,
} from './rerolls';

const random = chance('ab'.repeat(32));

describe('rerolls', () => {
  it('counts faces and distinct choices', () => {
    expect(faceCounts([2, 2, 5])).toEqual([0, 0, 2, 0, 0, 1, 0]);
    expect(keepSets([3, 3, 1])).toHaveLength(6);
    expect(keepSets([3, 3, 1], 1, 1)).toEqual([[0], [2]]);
    const odds = rerollOdds([6], 1, (d) => d[0] + d[1]);
    expect(odds.map((o) => o.value)).toEqual([7, 8, 9, 10, 11, 12]);
    expect(rerollOdds([], 2, (d) => d[0] + d[1]).reduce((a, o) => a + o.p, 0)).toBeCloseTo(1);
  });

  it('holds chosen dice and limits rolls', () => {
    const r = rerollTurn({ dice: 3, rolls: 3 });
    const t = r.start();
    expect(() => r.roll(t, [0], random)).toThrow();
    expect(() => r.keep(t, [])).toThrow();
    r.roll(t, [], random, [4, 2, 6]);
    for (const bad of ['x', [3], [0, 0], [0.5], [-1]])
      expect(() => r.roll(t, bad, random)).toThrow();
    expect(() => r.roll(t, [0, 1, 2], random)).toThrow();
    expect(r.roll(t, [0, 1], random, [1, 1, 1])).toEqual([4, 2]);
    expect(t.dice).toEqual([4, 2, 1]);
    expect(rollsLeft(t)).toBe(1);
    r.roll(t, [2], random, [5, 5, 5]);
    expect(t.dice).toEqual([5, 5, 1]);
    expect(() => r.roll(t, [], random)).toThrow();
    r.reset(t, 1);
    expect([t.dice.length, t.limit, t.throws]).toEqual([0, 1, 3]);
  });

  it('locks kept dice at the front', () => {
    const r = rerollTurn({ dice: 4, lock: true, sort: true });
    const t = r.start();
    r.roll(t, null, random, [1, 6, 3, 5]);
    expect(t.dice).toEqual([6, 5, 3, 1]);
    expect(() => r.roll(t, [], random)).toThrow();
    r.roll(t, [1], random, [2, 2, 4, 2]);
    expect(t.dice).toEqual([5, 4, 2, 2]);
    expect(openDice(t)).toEqual([1, 2, 3]);
    expect(() => r.roll(t, [0], random)).toThrow();
    expect(r.choices(t)).toHaveLength(5);
    r.roll(t, [2, 3], random, [1, 1, 1, 6]);
    expect(keptDice(t)).toEqual([5, 2, 2]);
    expect(rollsLeft(t)).toBe(0);
    expect(r.keep(t, [3])).toEqual([6]);
  });

  it('checks what may be kept', () => {
    const r = rerollTurn({ dice: 2, lock: true, check: (d) => !d.includes(1) && 'Keep a 1' });
    const t = r.start();
    r.roll(t, [], random, [1, 3]);
    expect(r.choices(t, 1)).toEqual([[0]]);
    expect(() => r.roll(t, [1], random)).toThrow('Keep a 1');
  });

  it('offers rolls in a mini view', () => {
    const r = rerollTurn({ dice: 3 });
    const t = r.start();
    const ctx = { myTurn: true, result: null };
    expect(miniReroll(t, ctx, { submit: 'act:roll' }).moves).toEqual([
      { auto: ['roll', []], to: 'act:roll', a11y: 'Roll the dice' },
    ]);
    r.roll(t, [], random, [2, 2, 5]);
    const m = miniReroll(t, ctx, { submit: 'act:roll' }).moves[0] as any;
    expect(m.pick.sets).toHaveLength(5);
    expect(m.pick.alike).toEqual([[0, 1]]);
    expect(miniReroll(t, { myTurn: false, result: null }, { submit: 'x' }).moves).toEqual([]);
    expect((miniKeep(t, 'bank', { submit: 'b', sets: [[0]] }) as any).pick.sets).toEqual([
      { set: [0] },
    ]);
  });
});

describe('rounds', () => {
  it('runs a fixed number of rounds for the fewest penalties', () => {
    const t = startRounds(3, { rounds: 2, rotate: true });
    expect(roundsResult(t)).toBeNull();
    penalize(t, 0, 4);
    expect(endTurn(t)).toBe(false);
    expect(t.turn).toBe(1);
    expect([hasPlayed(t, 0), hasPlayed(t, 1)]).toEqual([true, false]);
    endTurn(t);
    expect(lastTurn(t)).toBe(true);
    expect(endTurn(t)).toBe(true);
    expect([t.round, t.lead, t.turn]).toEqual([2, 1, 1]);
    expect(roundWords(t)).toBe('Last round');
    expect(roundsSummary(t)).toEqual({
      scores: [4, 0, 0],
      unit: 'penalties',
      note: 'Round 2 of 2',
    });
    penalize(t, 1, 2);
    reward(t, 1, 1);
    expect(roundLeaders(t, true)).toEqual([0]);
    expect(closeRound(t)).toBe(true);
    expect(t.past).toEqual([
      [4, 0, 0],
      [0, 1, 0],
    ]);
    expect(roundsResult(t, 'Done')).toEqual({ winners: [2], label: 'Done' });
  });

  it('ends when the first player runs out of lives', () => {
    const t = startRounds(2, { rounds: 9, scoring: 'lives' });
    expect(penalize(t, 1)).toBe(1);
    expect(closeRound(t, 1)).toBe(false);
    expect(t.turn).toBe(1);
    expect([hasPlayed(t, 0), hasPlayed(t, 1)]).toEqual([false, false]);
    expect(roundWords(t)).toBe('Round 2');
    expect(penalize(t, 1, 5)).toBe(2);
    expect(closeRound(t)).toBe(true);
    expect(roundsResult(t)).toEqual({ winners: [0] });
  });

  it('hands tokens over and stops at a target', () => {
    const t = startRounds(3, { rounds: 9, start: 5, stop: 0 });
    expect(handOver(t, 0, 1, 3)).toBe(3);
    expect(handOver(t, 0, 2, 8)).toBe(2);
    expect(handOver(t, 0, 2, 1)).toBe(0);
    expect(t.scores).toEqual([0, 8, 7]);
    expect(closeRound(t)).toBe(true);
    const p = startRounds(2, { rounds: 9, scoring: 'points', stop: 10 });
    reward(p, 1, 12);
    expect(closeRound(p)).toBe(true);
    expect(roundsResult(p)).toEqual({ winners: [1] });
  });

  it('finds rivals', () => {
    const t = startRounds(4, { rounds: 1, lead: 2 });
    expect(seatAfter(t, 3)).toBe(0);
    expect(rivalsOf(t)).toEqual([3, 0, 1]);
    expect(readRival(t, 2, 0)).toBe(0);
    expect(() => readRival(t, 2, 2)).toThrow();
    expect(() => readRival(t, 2, '1')).toThrow();
  });
});
