import { describe, expect, it } from 'vitest';
import { toShot } from 'zolvery';
import { play } from 'zolvery/test';
import { aimFor, markFor, released, wander } from './aim';
import {
  aimAt,
  fly,
  HAND,
  HOLE,
  landing,
  lobAt,
  markOf,
  mostRounds,
  type State,
  start,
  TOSSER,
  tally,
  throwTo,
} from './board';
import { game } from './game';

const from = (s: State) => play<typeof game>({ ...game, setup: () => s });
const MISS = toShot(0, -1, 0.01);
const empty = () => start(7).spots;

/** The last throw of a round, by seat 1. */
function lastThrow(change: (s: State) => void) {
  const s = start(7);
  s.left = [0, 1];
  s.turn = 1;
  change(s);
  return from(s);
}

describe('cornhole', () => {
  it('scores three in the hole and one on the board, cancelling out', () => {
    const spots = empty();
    spots[0] = [60, 200];
    spots[4] = [200, 200];
    spots[5] = [200, 300];
    expect(tally(spots, [2, 1])).toEqual({ totals: [7, 5], seat: 0, points: 2 });
    expect(tally(spots, [0, 0])).toEqual({ totals: [1, 2], seat: 1, points: 1 });
    expect(tally(empty(), [1, 1]).points).toBe(0);
  });

  it('flies in an arc and replays exactly', () => {
    const t = aimAt([80, 300], 'slide');
    const r = fly(empty(), 0, t, true);
    const mid = TOSSER.along(r.flight, r.flight.time / 2);
    expect(mid.z).toBeGreaterThan(r.flight.body.z);
    expect(mid.y).toBeLessThan(HAND[1]);
    expect(r.spots[0]![1]).toBeLessThan(landing(t)[1] - 50);
    expect(Math.abs(markOf(t)[1] - 300)).toBeLessThan(2);
    expect(fly(empty(), 0, t).spots).toEqual(r.spots);
    const high = fly(empty(), 0, aimAt([80, 300], 'lob')).flight;
    expect(TOSSER.along(high, high.time / 2).z).toBeGreaterThan(mid.z);
  });

  it('takes turns and refuses throws away from the board', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(true);
    expect(await m.refused(['toss', toShot(0, 1, 0.5)])).toMatch(/toward the board/);
    expect(await m.refused(['toss', { ...MISS, lob: 'yes' as never }])).toMatch(/slide or a lob/);
    await m.move(['toss', MISS]);
    expect(m.state.spots[0]).toBeNull();
    expect(m.state.down[0]).not.toBeNull();
    expect(m.state.replays.recent[0].news).toBe('short');
    expect(m.turn).toEqual([1]);
    await m.move(['toss', aimAt(HOLE, 'slide')]);
    expect(m.state.sunk).toEqual([0, 1]);
    expect(m.state.replays.recent[1].news).toBe('in');
    await m.move(['toss', lobAt(HOLE)]);
    expect(m.state.sunk).toEqual([1, 1]);
    expect(m.state.replays.recent[2].news).toBe('air');
    await m.move(['toss', throwTo([70, 300], 'slide')]);
    expect(Math.abs(m.state.spots[5]![1] - 300)).toBeLessThan(10);
  });

  it('pushes a bag in and knocks one off', async () => {
    const s = start(7);
    s.spots[1] = [130, 220];
    const m = await from(s);
    await m.move(['toss', throwTo([130, 100], 'slide')]);
    expect(m.state.sunk).toEqual([1, 0]);
    expect(m.state.replays.recent[0].pushed).toEqual([1]);

    const o = start(7);
    o.spots[4] = [60, 150];
    const n = await from(o);
    await n.move(['toss', throwTo([60 - (70 * 300) / 890, -150], 'slide')]);
    expect(n.state.spots[4]).toBeNull();
    expect(n.state.replays.recent[0].knocked).toEqual([4]);
  });

  it('lobs over a blocker that stops a slide', () => {
    const spots = empty();
    spots[4] = [130, 220];
    expect(fly(spots, 0, lobAt(HOLE)).touch).toBe('hole');
    const r = fly(spots, 0, aimAt(HOLE, 'slide'));
    expect(r.first).toBe(4);
    expect(r.spots[0]).not.toBeNull();
  });

  it('settles a round and lets the scorer open the next', async () => {
    const m = await lastThrow((s) => {
      s.sunk = [1, 2];
    });
    await m.move(['toss', MISS]);
    expect(m.state.scores).toEqual([0, 3]);
    expect(m.state.round).toBe(2);
    expect(m.state.left).toEqual([4, 4]);
    expect(m.state.sunk).toEqual([0, 0]);
    expect(m.turn).toEqual([1]);
  });

  it('keeps the same opener after a wash', async () => {
    const m = await lastThrow((s) => {
      s.sunk = [1, 1];
    });
    await m.move(['toss', MISS]);
    expect(m.state.scores).toEqual([0, 0]);
    expect(m.turn).toEqual([0]);
  });

  it('ends at the target or when rounds run out', async () => {
    const m = await lastThrow((s) => {
      s.scores = [5, 2];
      s.sunk = [1, 0];
    });
    await m.move(['toss', MISS]);
    expect(m.result?.winners).toEqual([0]);

    const late = await lastThrow((s) => {
      s.scores = [3, 2];
      s.round = mostRounds(7);
    });
    await late.move(['toss', MISS]);
    expect(late.result?.winners).toEqual([0]);

    const tied = await lastThrow((s) => {
      s.round = mostRounds(7) + 3;
    });
    await tied.move(['toss', MISS]);
    expect(tied.result?.winners).toEqual([0, 1]);
  });

  it('aims where the table points and lets the aim wander', () => {
    const { toward, power } = aimFor([90, 200]);
    const at = markFor(toShot(toward[0], toward[1], power));
    expect(Math.abs(at[0] - 90)).toBeLessThan(1);
    expect(Math.abs(at[1] - 200)).toBeLessThan(1);
    expect(fly(empty(), 0, released(HOLE, [0, 0], 'lob')).touch).toBe('hole');
    for (let t = 0; t < 10; t += 0.1) {
      const d = wander(t, 3);
      expect(Math.max(Math.abs(d[0]), Math.abs(d[1]))).toBeLessThanOrEqual(1);
      for (const side of [-1, 1])
        for (const p of [0, 1]) {
          const shot = released(markFor(toShot(1, side * 0.6, p)), d, 'slide');
          expect(Math.abs(shot.x)).toBeLessThanOrEqual(-shot.y * 0.6);
        }
    }
  });

  it('plays out between computers', async () => {
    const m = await play(game);
    await m.autoplay('medium', 150);
    expect(m.result).not.toBeNull();
  });
});
