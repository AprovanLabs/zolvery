import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import {
  BINARY,
  chanceOf,
  countLots,
  diceThrows,
  diceTotals,
  distanceLeft,
  lotOdds,
  type Race,
  raceStart,
  raceTurns,
  rollDice,
  stepAlong,
  sumDice,
  withDoubles,
} from './dice';

const random = chance('cd'.repeat(32));

describe('dice', () => {
  it('rolls ordinary and custom dice', () => {
    for (const d of rollDice(random, 50)) expect(d >= 1 && d <= 6).toBe(true);
    expect(rollDice(random, 50, BINARY).every((d) => d === 0 || d === 1)).toBe(true);
    expect(sumDice([2, 3, 4])).toBe(9);
    expect(withDoubles([4, 4])).toEqual([4, 4, 4, 4]);
    expect(withDoubles([4, 2])).toEqual([4, 2]);
  });

  it('counts a blank throw of lots as one more than the dice', () => {
    expect(countLots([])).toBe(0);
    expect(countLots([0, 1, 1, 0])).toBe(2);
    expect(countLots([0, 0, 0, 0])).toBe(5);
    expect(lotOdds(4).map((o) => o.value)).toEqual([1, 2, 3, 4, 5]);
    expect(chanceOf(lotOdds(4), [5])).toBe(1 / 16);
  });

  it('lists the odds', () => {
    const all = diceThrows();
    expect(all).toHaveLength(21);
    expect(all.reduce((a, o) => a + o.p, 0)).toBeCloseTo(1);
    expect(all.find((o) => o.value.join() === '3,3')!.p).toBeCloseTo(1 / 36);
    expect(diceTotals(4, BINARY).map((o) => o.p * 16)).toEqual([1, 4, 6, 4, 1]);
    expect(chanceOf(diceTotals(2), [7])).toBeCloseTo(6 / 36);
  });

  it('measures tracks', () => {
    expect(stepAlong(12, 3, 15)).toBe(15);
    expect(stepAlong(13, 3, 15)).toBe(-1);
    expect(stepAlong(13, 3, 15, false)).toBe(15);
    expect(distanceLeft([2, 0, 1, 5])).toBe(7);
  });
});

describe('race turns', () => {
  const scripted = (rolls: number[], auto?: boolean) =>
    raceTurns<Race>({
      roll: () => [rolls.shift() ?? 1],
      canMove: (s) => s.dice[0] > 0,
      auto,
    });

  it('waits for a roll and passes dead throws', () => {
    const t = scripted([0, 3]);
    const s = raceStart();
    t.start(s, random);
    expect(() => t.ready(s)).toThrow(/Roll first/);
    t.roll(s, random);
    expect(s).toMatchObject({ turn: 1, dice: [], passed: [{ seat: 0, dice: [0] }] });
    t.roll(s, random);
    expect(s).toMatchObject({ turn: 1, dice: [3], passed: [], throws: 2 });
    expect(() => t.roll(s, random)).toThrow(/Play the dice/);
    t.done(s, random, true);
    expect(s).toMatchObject({ turn: 1, dice: [], thrown: { seat: 1, dice: [3] } });
  });

  it('throws by itself', () => {
    const t = scripted([0, 2, 0, 4, 1], true);
    const s = raceStart();
    t.start(s, random);
    expect(s).toMatchObject({ turn: 1, dice: [2], passed: [{ seat: 0 }] });
    t.done(s, random);
    expect(s).toMatchObject({ turn: 1, dice: [4], passed: [{ seat: 0 }] });
    t.done(s, random, true);
    expect(s).toMatchObject({ turn: 1, dice: [1], passed: [] });
  });

  it('stops passing when nobody can move', () => {
    const t = raceTurns<Race>({ roll: () => [1], canMove: () => false, auto: true });
    const s = raceStart();
    t.start(s, random);
    expect(s.dice).toEqual([]);
    expect(s.passed.length).toBeLessThanOrEqual(6);
  });
});
