import { describe, expect, it } from 'vitest';
import { type Random, toShot } from 'zolvery';
import { play } from 'zolvery/test';
import { aimFor, fly, LEAN, RINGS, ringAt, W } from './alley';
import { choose } from './bot';
import { FEEL, readFlick, sweepPower, type Trace } from './flick';
import { game } from './game';
import { BALLS, EXTRA, PER_TURN, roll, type State, start } from './match';

const from = (s: State) =>
  play<typeof game>({ ...game, setup: () => s }, { seats: s.scores.length });
const mid = (y: number) => aimFor(W / 2, y);
const FIFTY = mid(RINGS[2].at[1] + 4);
const corner = (i: number) => aimFor(RINGS[i].at[0], RINGS[i].at[1] + 6);

const feel = { ...FEEL, reach: 500 };
/** A straight stroke of (dx, dy) pixels over `ms`. */
const stroke = (dx: number, dy: number, ms: number, at = 0): Trace[] =>
  Array.from({ length: 11 }, (_, i) => ({
    t: at + (ms * i) / 10,
    x: (dx * i) / 10,
    y: (dy * i) / 10,
  }));

function seeded(n: number): Random {
  let s = n;
  const next = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  return { next, int: (a: number, b: number) => a + Math.floor(next() * (b - a + 1)) } as Random;
}

describe('clatterhoop', () => {
  it('reaches higher rings with harder rolls', () => {
    expect(fly(toShot(0, -1, 0.02)).points).toBe(10);
    expect(fly(mid(380)).points).toBe(20);
    expect(fly(mid(314)).points).toBe(30);
    expect(fly(mid(230)).points).toBe(40);
    expect(fly(FIFTY).points).toBe(50);
    expect(fly(corner(0)).ring).toBe(0);
    expect(fly(corner(1)).ring).toBe(1);
    expect(fly(corner(1)).points).toBe(100);
  });

  it('drops every ball in a hole and shows what it scored', () => {
    for (let l = -LEAN; l <= LEAN; l += 0.06)
      for (let p = 0.01; p <= 1; p += 0.07) {
        const shot = toShot(l, -1, p);
        const f = fly(shot);
        expect(f.time - f.land).toBeLessThan(4);
        expect(fly(shot, true).ring).toBe(f.ring);
      }
    expect(ringAt(RINGS[2].at[0], RINGS[2].at[1])).toBe(2);
  });

  it('reads aim and power from a flick', () => {
    const soft = readFlick(stroke(0, -150, 300), 300, feel)!;
    const hard = readFlick(stroke(30, -150, 100), 100, feel)!;
    expect(soft.lean).toBe(0);
    expect(hard.lean).toBeCloseTo(0.2);
    expect(hard.power).toBeGreaterThan(soft.power + 0.2);
    // Drawing back first changes nothing.
    const back = [{ t: -200, x: 0, y: -60 }, ...stroke(0, -150, 300)];
    expect(readFlick(back, 300, feel)!.power).toBeCloseTo(soft.power);
  });

  it('ignores taps, downward strokes, and strokes held still', () => {
    expect(readFlick(stroke(0, -10, 50), 50, feel)).toBeNull();
    expect(readFlick(stroke(0, 150, 100), 100, feel)).toBeNull();
    expect(readFlick(stroke(0, -150, 100), 600, feel)).toBeNull();
    expect(sweepPower(0.6, 1.2)).toBeCloseTo(0.5);
    expect(sweepPower(1.8, 1.2)).toBeCloseTo(0.5);
  });

  it('ends a solo game after nine balls and posts the score', async () => {
    const m = await play(game, { seats: 1 });
    expect(await m.refused(['roll', toShot(0, 1, 0.5)])).toMatch(/up the lane/);
    for (let i = 0; i < BALLS; i++) await m.move(['roll', FIFTY]);
    expect(m.state.scores).toEqual([450]);
    expect(m.result?.label).toBe('Scored 450 points');
    expect(await m.entries()).toMatchObject([
      { board: 'best', value: 450 },
      { board: 'week', value: 450 },
    ]);
  });

  it('passes the turn every three balls', async () => {
    const m = await play(game, { seats: 2 });
    expect(m.manifest.shared).toBe(true);
    for (let i = 0; i < PER_TURN; i++) {
      expect(m.turn).toEqual([0]);
      await m.move(['roll', FIFTY]);
    }
    expect(m.turn).toEqual([1]);
    for (let i = PER_TURN; i < BALLS * 2; i++)
      await m.move(['roll', m.turn[0] === 0 ? FIFTY : mid(314)]);
    expect(m.result?.winners).toEqual([0]);
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('gives extra balls to break a tie, then settles for a draw', async () => {
    const s = start(2);
    for (let i = 0; i < BALLS * 2; i++) roll(s, FIFTY);
    expect(s.over).toBe(false);
    expect(s.balls).toBe(BALLS + PER_TURN);
    expect(s.turn).toBe(0);
    for (let i = 0; i < EXTRA * PER_TURN * 2 - 1; i++) roll(s, FIFTY);
    const m = await from(s);
    await m.move(['roll', FIFTY]);
    expect(m.result?.winners).toEqual([0, 1]);
  });

  it('plays better on harder levels', () => {
    const average = (level: 'easy' | 'medium' | 'hard') => {
      const random = seeded(7);
      let sum = 0;
      for (let i = 0; i < 40; i++) {
        const s = start(1);
        while (!s.over) roll(s, choose(s, level, random));
        sum += s.scores[0];
      }
      return sum / 40;
    };
    const [easy, medium, hard] = [average('easy'), average('medium'), average('hard')];
    expect(easy).toBeGreaterThan(150);
    expect(medium).toBeGreaterThan(easy + 20);
    expect(hard).toBeGreaterThan(medium + 20);
    expect(hard).toBeLessThan(420);
  });

  it('finishes between computers', async () => {
    const m = await play(game, { seats: 2 });
    await m.autoplay('medium', 100);
    expect(m.result).not.toBeNull();
  });
});
