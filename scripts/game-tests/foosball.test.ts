import { expect, it } from 'vitest';
import type { Random } from 'zolvery';
import { choose } from '../../games/foosball/bot';
import {
  H,
  inReach,
  MID,
  MOUTH,
  R,
  rodNear,
  start,
  step,
  table,
  W,
} from '../../games/foosball/table';

const seeded = (n: number): Random => {
  const next = () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
  return {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    die: () => 1,
    pick: (items) => items[0],
    shuffle: (items) => items.slice(),
  };
};

const live = (r: Random) => {
  const s = start(5, r);
  while (s.phase !== 'play') step(s, [], r);
  return s;
};

it('makes harder computers stronger', () => {
  let won = 0;
  for (let i = 1; i <= 4; i++) {
    const r = seeded(i * 977);
    const s = start(3, r);
    const side = i % 2;
    while (!s.over)
      step(
        s,
        [0, 1].map((k) => choose(s, k, k === side ? 'hard' : 'easy')),
        r,
      );
    if (s.scores[side] > s.scores[1 - side]) won++;
  }
  expect(won).toBeGreaterThanOrEqual(3);
});

it('has no dead spots', () => {
  const r = seeded(3);
  const stuck: string[] = [];
  for (let x = 20; x < W; x += 45)
    for (let y = 15; y < H; y += 50) {
      const s = live(r);
      s.sides[0].u = r.next() * 2 - 1;
      s.sides[1].u = r.next() * 2 - 1;
      Object.assign(s.ball, { x, y, vx: 0, vy: 0 });
      table.court.fence(s.ball, R);
      let ok = false;
      for (let i = 0; i < 280 && !ok; i++) {
        step(s, [], r);
        ok = s.phase !== 'play' || (i > 60 && inReach(s, rodNear(s.ball.x)));
      }
      if (!ok) stuck.push(`${x},${y}`);
    }
  expect(stuck).toEqual([]);
});

it('keeps fast balls on the table', () => {
  const r = seeded(5);
  let s = live(r);
  let out = 0;
  for (let i = 0; i < 60; i++) {
    Object.assign(s.ball, {
      x: 100 + r.next() * 700,
      y: 50 + r.next() * 500,
      vx: r.next() * 2400 - 1200,
      vy: r.next() * 2400 - 1200,
      stale: 0,
    });
    for (let n = 0; n < 100 && s.phase === 'play'; n++) {
      step(s, [choose(s, 0, 'hard'), choose(s, 1, 'hard')], r);
      const { x, y } = s.ball;
      if (y < 0 || y > H || (Math.abs(y - MID) > MOUTH && (x < 0 || x > W))) out++;
    }
    if (s.phase !== 'play') s = live(r);
  }
  expect(out).toBe(0);
});
