import { describe, expect, it } from 'vitest';
import { type Json, type Random, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import {
  arrival,
  at,
  depth,
  FRONT,
  HOME,
  INSIDE,
  MID,
  REACH,
  type State,
  score,
  side,
  start,
  step,
  target,
} from './court';
import { game } from './game';

const random: Random = {
  next: () => 0.6,
  int: (a) => a,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
};
const idle = (n: number): Json[][] => Array.from({ length: n }, () => []);
const run = (s: State, n: number, inputs: unknown[] = []) => {
  for (let i = 0; i < n; i++) step(s, inputs, random);
};
const until = (s: State, done: () => boolean, inputs: unknown[] = []) => {
  for (let i = 0; i < 400 && !done(); i++) step(s, inputs, random);
  expect(done()).toBe(true);
};

describe('tennis', () => {
  it('keeps players on their own side', async () => {
    const m = await play(game);
    const to = m.state.server ? 0 : 1;
    const inputs = idle(120);
    inputs[0][to] = toPad({ x: at(1 - to, 300), y: 200, pointing: true });
    await m.advance(inputs);
    expect(depth(to, m.state.p[to].x)).toBeGreaterThan(0);
  });

  it('serves across the net and gives an ace', () => {
    const s = start(1, random);
    const k = side(s);
    until(s, () => s.phase === 'rally');
    expect(Math.sign(s.spot[1] - MID)).toBe(-k);
    s.p[1].y = MID + k * 150;
    until(s, () => s.phase === 'pause');
    expect(s.call).toBe('ace');
    expect(score(s, 0)).toBe('15');
  });

  it('returns a ball in reach, harder from inside the baseline', () => {
    const rally = (inside: boolean) => {
      const s = start(1, random);
      until(s, () => s.phase === 'rally');
      s.p[1] = { ...s.p[1], x: at(1, depth(1, s.meet[0]) + FRONT), y: s.meet[1] };
      until(s, () => s.by === 1);
      const d = inside ? INSIDE - 40 : HOME;
      s.p[0] = { ...s.p[0], x: at(0, d) };
      s.p[0].y = arrival(s, 0);
      until(s, () => s.by === 0);
      return s;
    };
    const soft = rally(false);
    const hard = rally(true);
    expect(soft.hard).toBe(false);
    expect(hard.hard).toBe(true);
    expect(Math.abs(hard.ball.vx)).toBeGreaterThan(Math.abs(soft.ball.vx));
  });

  it('aims toward the side the ball is met on', () => {
    const s = start(1, random);
    s.p[0].y = MID;
    expect(target(s, 0, MID)[1]).toBe(MID);
    expect(target(s, 0, MID + REACH / 2)[1]).toBeGreaterThan(MID + 100);
    s.p[0].lean = -1;
    expect(target(s, 0, MID + REACH / 2)[1]).toBeLessThan(MID - 100);
  });

  it('calls a ball out', () => {
    const s = start(1, random);
    until(s, () => s.phase === 'rally');
    s.ball = { x: at(1, 400), y: MID, z: 5, vx: 200, vy: 0, vz: -400 };
    run(s, 3);
    expect(s.call).toBe('out');
    expect(s.points).toEqual([0, 1]);
  });

  it('scores advantage and ends the match', async () => {
    const s = start(1, random);
    s.points = [4, 3];
    expect([score(s, 0), score(s, 1)]).toEqual(['Ad', '40']);
    until(s, () => s.phase === 'rally');
    s.p[1].y = 45;
    s.p[1].x = at(1, 80);
    const m = await play<typeof game>({ ...game, setup: () => s });
    await m.advance(idle(200));
    expect(m.result?.winners).toEqual([0]);
  });

  it('plays out between computers', async () => {
    const m = await play(game, { seats: ['hard', 'easy'], settings: { format: '1' } });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });
});
