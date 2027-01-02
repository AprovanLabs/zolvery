import { describe, expect, it } from 'vitest';
import type { Json, Random } from 'zolvery';
import { play } from 'zolvery/test';
import { think } from './bot';
import { game } from './game';
import { limitPull, slingHands } from './sling';
import {
  aimAt,
  anchorFor,
  BAND,
  CX,
  clock,
  end,
  GAPS,
  H,
  MID,
  R,
  type State,
  sideOf,
  start,
  step,
  W,
  WALL,
} from './table';

function seeded(seed = 7): Random {
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return {
    next,
    int: (a) => a,
    die: () => 1,
    pick: (items) => items[0],
    shuffle: (items) => items.slice(),
  };
}
const random = seeded();
const run = (s: State, n: number, inputs: unknown[] = []) => {
  for (let i = 0; i < n; i++) step(s, inputs, random);
};
const until = (s: State, done: () => boolean, inputs: unknown[] = []) => {
  for (let i = 0; i < 400 && !done(); i++) step(s, inputs, random);
  expect(done()).toBe(true);
};
const put = (s: State, i: number, x: number, y: number) => {
  Object.assign(s.p[i], { x, y, vx: 0, vy: 0 });
};

/** A round under way, with every puck parked along the edges. */
function open(goal = 2, gap = GAPS.classic) {
  const s = start(goal, gap, random);
  until(s, () => s.phase === 'play');
  for (let i = 0; i < 5; i++) {
    put(s, i, 200 + i * 60, 40);
    put(s, i + 5, 800 - i * 60, H - 40);
  }
  const held: unknown[] = [null, null];
  const hands = [0, 1].map((i) =>
    slingHands(s.heard, i, (input) => {
      held[i] = input;
    }),
  );
  const shoot = (side: number, i: number, to = MID, power = 0.9) => {
    hands[side].take(i);
    hands[side].fire(aimAt(side, anchorFor(s.p[i].y), to, power));
  };
  return { s, held, hands, shoot };
}

describe('sling puck', () => {
  it('starts with five pucks a side', async () => {
    const m = await play(game, { settings: { goal: '3', gap: 'wide' } });
    expect(m.state.left).toEqual([5, 5]);
    expect(m.state.goal).toBe(3);
    expect(m.state.gap).toBe(GAPS.wide);
  });

  it('draws a puck back and slings it through the gap', () => {
    const { s, held, hands } = open();
    put(s, 4, 320, MID + 100);
    const pull = aimAt(0, anchorFor(MID + 100), MID, 0.9);
    hands[0].take(4, pull);
    run(s, 2, held);
    expect(s.hands[0].on).toBe(4);
    expect(s.p[4].x).toBeLessThan(BAND);
    hands[0].fire(pull);
    run(s, 90, held);
    expect(sideOf(s, 4)).toBe(1);
    expect(s.left).toEqual([4, 6]);
    expect(s.hands[0].n).toBe(1);
  });

  it('bounces a wide shot off the divider', () => {
    const { s, held, shoot } = open();
    put(s, 4, 320, MID);
    shoot(0, 4, MID + 150);
    run(s, 120, held);
    expect(sideOf(s, 4)).toBe(0);
  });

  it('lets both players shoot at once', () => {
    const { s, held, shoot } = open();
    put(s, 4, 320, MID - 100);
    put(s, 9, 680, MID + 100);
    shoot(0, 4, MID - 100);
    shoot(1, 9, MID + 100);
    run(s, 1, held);
    expect(s.p[4].vx).toBeGreaterThan(0);
    expect(s.p[9].vx).toBeLessThan(0);
  });

  it('puts a puck back when let go gently, and refuses the other side', () => {
    const { s, held, hands } = open();
    put(s, 4, 320, MID);
    hands[0].take(4, [-0.05, 0]);
    run(s, 2, held);
    hands[0].fire();
    run(s, 1, held);
    expect(s.hands[0].on).toBe(-1);
    expect([s.p[4].x, s.p[4].y]).toEqual([320, MID]);
    hands[0].take(7);
    run(s, 1, held);
    expect(s.hands[0].on).toBe(-1);
    run(s, 2, [[1, 2, 3, 'x', null, {}, 99, 'a'], 'nonsense']);
    expect(s.left).toEqual([5, 5]);
  });

  it('keeps pulls behind the band', () => {
    expect(limitPull(1, [0.5, 0.5])).toEqual([0, 0]);
    const [x, y] = limitPull(-1, [1, 1]);
    expect(Math.hypot(x, y)).toBeCloseTo(1);
  });

  it('wins the round on clearing a side and sets up the next', () => {
    const { s, held, shoot } = open();
    for (let i = 0; i < 4; i++) put(s, i, 600 + i * 60, 40);
    put(s, 4, 320, MID);
    shoot(0, 4);
    until(s, () => s.phase === 'pause', held);
    expect(s.scores).toEqual([1, 0]);
    expect(s.call).toBe('clear');
    until(s, () => s.phase === 'play', held);
    expect(s.round).toBe(2);
    expect(s.left).toEqual([5, 5]);
  });

  it('gives the round to fewer pucks when time runs out', () => {
    const { s } = open();
    put(s, 4, 700, MID);
    s.clock = 1;
    run(s, 1);
    expect(s.scores).toEqual([1, 0]);
    expect(s.call).toBe('time');
    expect(s.over).toBe(false);
  });

  it('replays a tied round', () => {
    const { s } = open();
    s.clock = 1;
    run(s, 1);
    expect(s.call).toBe('tie');
    expect(s.scores).toEqual([0, 0]);
    until(s, () => s.phase === 'play');
    expect(s.round).toBe(2);
  });

  it('ends the match on the winning round', async () => {
    const { s } = open(1);
    for (let i = 0; i < 4; i++) put(s, i, 600 + i * 60, 40);
    Object.assign(s.p[4], { x: 400, y: MID, vx: 1200, vy: 0 });
    const m = await play<typeof game>({ ...game, setup: () => s });
    await m.advance(Array.from({ length: 30 }, (): Json[] => []));
    expect(m.result?.winners).toEqual([0]);
  });

  it('keeps pucks on the table and state small', () => {
    const r = seeded(3);
    const s = start(2, GAPS.narrow, r);
    const held: unknown[] = [null, null];
    let most = 0;
    while (!s.over) {
      for (const i of [0, 1]) held[i] = think(s, i, 'hard') ?? held[i];
      step(s, held, r);
      if (s.t % 20) continue;
      most = Math.max(most, JSON.stringify(s).length);
      s.p.forEach((b, i) => {
        if (s.hands[0].on === i || s.hands[1].on === i) return;
        expect(b.x).toBeGreaterThanOrEqual(BAND + R - 1);
        expect(b.x).toBeLessThanOrEqual(W - BAND - R + 1);
        expect(b.y).toBeGreaterThanOrEqual(R - 1);
        expect(b.y).toBeLessThanOrEqual(H - R + 1);
        if (Math.abs(b.y - MID) > s.gap / 2 + WALL)
          expect(Math.abs(b.x - CX)).toBeGreaterThan(WALL + R - 2);
      });
    }
    expect(most).toBeLessThan(2000);
    expect(end(s)?.winners).toHaveLength(1);
  });

  it('ends within the longest match', () => {
    const s = start(3, GAPS.classic, random);
    run(s, clock.maxSteps);
    expect(end(s)).not.toBeNull();
  });

  it('plays out between computers', async () => {
    const m = await play(game, { seats: ['hard', 'easy'], settings: { goal: '1' } });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });
});
