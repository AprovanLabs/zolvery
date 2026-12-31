import { describe, expect, it } from 'vitest';
import { type Json, type Random, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import { crossing, faceOf, H, HALF, R, type State, start, step, W } from './court';
import { game } from './game';

const random: Random = {
  next: () => 0.6,
  int: (a) => a,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
};
const flying = (x: number, y: number, vx: number, vy = 0): State => {
  const s = start(3, random);
  s.wait = 0;
  s.speed = Math.abs(vx);
  s.ball = { x, y, vx, vy };
  return s;
};
const run = (s: State, n: number) => {
  for (let i = 0; i < n; i++) step(s, [], random);
};

describe('paddle rally', () => {
  it('moves paddles and keeps them on the court', async () => {
    const m = await play(game);
    const inputs: Json[][] = [[toPad({ y: -1 }), toPad({ y: 400, pointing: true })]];
    for (let i = 0; i < 60; i++) inputs.push([]);
    await m.advance(inputs);
    expect(m.state.pads).toEqual([HALF, 400]);
  });

  it('returns the ball faster and at an angle', () => {
    const s = flying(faceOf(0) + 40, H / 2 + 40, -900);
    run(s, 4);
    expect(s.hits).toBe(1);
    expect(s.ball.vx).toBeGreaterThan(0);
    expect(s.ball.vy).toBeGreaterThan(0);
    expect(s.speed).toBeGreaterThan(900);
  });

  it('bounces off the walls', () => {
    const s = flying(W / 2, R + 5, 300, -400);
    const at = crossing(s.ball, W - 200);
    run(s, 2);
    expect(s.ball.vy).toBeGreaterThan(0);
    expect(crossing(s.ball, W - 200)).toBeCloseTo(at, 0);
  });

  it('scores a miss and ends at the target', async () => {
    const s = flying(20, 50, -600);
    run(s, 10);
    expect(s.scores).toEqual([0, 1]);
    expect(s.to).toBe(0);
    const end = flying(W - 20, 50, 600);
    end.scores = [2, 0];
    const m = await play<typeof game>({ ...game, setup: () => end });
    await m.advance(Array.from({ length: 10 }, () => []));
    expect(m.result?.winners).toEqual([0]);
  });

  it('plays out between computers', async () => {
    const m = await play(game, { seats: ['hard', 'easy'], settings: { goal: '3' } });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });
});
