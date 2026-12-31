import { describe, expect, it } from 'vitest';
import { toShot } from 'zolvery';
import { play } from 'zolvery/test';
import { pointsFor, type State, shotsLeft, start } from './contest';
import { game } from './game';
import { COURTS, flight, rangeOf, sureShot } from './hoop';

const from = (s: State) =>
  play<typeof game>({ ...game, setup: () => s }, { seats: s.scores.length });
const good = (court: number, spot = 0) => ({ ...sureShot(COURTS[court], spot), spot });
const miss = (spot = 0) => ({ ...toShot(1, -1, 0.05), spot });
const named = (name: string) => COURTS.findIndex((c) => c.name === name);

describe('basketball', () => {
  it('opens on a clear court and refuses bad shots', async () => {
    const m = await play(game, { seats: 2 });
    expect(m.state.courts).toHaveLength(5);
    expect(new Set(m.state.courts).size).toBe(5);
    const first = COURTS[m.state.courts[0]];
    expect(!!(first.guard || first.beam)).toBe(false);
    const long = await play(game, { daily: false, settings: { shots: '16' } });
    expect(new Set(long.state.courts).size).toBe(8);
    expect(await m.refused(['shoot', { x: 1, y: -1, power: 5000, spot: 0 }])).toMatch(/strength/);
    expect(await m.refused(['shoot', { ...good(0), spot: 3 }])).toMatch(/spot/);
  });

  it('has a clean shot from every spot on every court', () => {
    COURTS.forEach((c, i) => {
      for (let spot = 0; spot < 3; spot++) {
        const shot = sureShot(c, spot);
        const [lo, hi] = rangeOf(c, spot);
        expect(flight(i, spot, shot).outcome, `${c.name} ${spot}`).toBe('swish');
        expect(shot.power / 1000).toBeGreaterThan(lo);
        expect(shot.power / 1000).toBeLessThan(hi);
      }
    });
  });

  it('tells misses apart', () => {
    const s = sureShot(COURTS[0], 1);
    expect(flight(0, 1, { ...s, power: s.power - 120 }).outcome).toBe('short');
    expect(flight(0, 1, { ...s, power: s.power + 200 }).outcome).toBe('long');
    expect(flight(named('Paint patrol'), 0, toShot(1, -0.5, 0.3)).outcome).toBe('block');
    expect(flight(named('Low ceiling'), 2, toShot(0.3, -1, 0.5)).outcome).toBe('block');
    const seen = flight(0, 1, s, { record: true });
    expect(seen.outcome).toBe(flight(0, 1, s).outcome);
    expect(seen.time).toBeGreaterThan(seen.at);
  });

  it('scores by distance, swish, and streak', () => {
    expect(pointsFor(0, 'roll', 0)).toBe(1);
    expect(pointsFor(2, 'bank', 0)).toBe(3);
    expect(pointsFor(1, 'swish', 2)).toBe(5);
    expect(pointsFor(2, 'swish', 9)).toBe(7);
    expect(pointsFor(2, 'rim', 3)).toBe(0);
  });

  it('builds a streak and loses it on a miss', async () => {
    const m = await from(start(1, [0, 1]));
    await m.move(['shoot', good(0, 2)]);
    await m.move(['shoot', good(0, 1)]);
    expect(m.state.scores).toEqual([4 + 4]);
    expect(m.state.round).toBe(1);
    await m.move(['shoot', miss()]);
    expect(m.state.streaks).toEqual([0]);
    expect(m.state.best).toEqual([2]);
    await m.move(['shoot', good(1, 0)]);
    expect(m.state.swishes).toEqual([3]);
    expect(m.result?.label).toBe('10 points in 4 shots');
  });

  it('gives each player two shots a round', async () => {
    const m = await from(start(2, [0, 1]));
    await m.move(['shoot', good(0)]);
    expect(m.turn).toEqual([0]);
    expect(shotsLeft(m.state, 0)).toBe(3);
    await m.move(['shoot', miss()]);
    expect(m.turn).toEqual([1]);
    expect(shotsLeft(m.state, 0)).toBe(2);
    expect(shotsLeft(m.state, 1)).toBe(4);
    await m.move(['shoot', good(0, 2)]);
    await m.move(['shoot', good(0, 2)]);
    expect(m.turn).toEqual([0]);
    for (let i = 0; i < 4; i++) await m.move(['shoot', miss()]);
    expect(m.result?.winners).toEqual([1]);
  });

  it('finishes a contest between computers', async () => {
    const m = await play(game, { seats: 2, settings: { shots: '6' } });
    await m.autoplay('hard', 20);
    expect(m.result).toBeTruthy();
    expect(m.state.scores[0] + m.state.scores[1]).toBeGreaterThan(0);
  });
});
