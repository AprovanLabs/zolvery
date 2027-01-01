import { describe, expect, it } from 'vitest';
import { distanceToPath, inPolygon, type Json, type Point, type Random } from 'zolvery';
import { play } from 'zolvery/test';
import { SWING, touch, upper } from './flipper';
import { game } from './game';
import { pilot } from './pilot';
import {
  BALLS,
  create,
  FASTEST,
  GOALS,
  goalFor,
  hitTarget,
  LAUNCH,
  LEFT,
  LENGTH,
  POINTS,
  RATE,
  RIGHT,
  SAVE,
  type State,
  step,
  TAP_LEFT,
  TAP_RIGHT,
  TOP_MULT,
  TWISTS,
} from './play';
import {
  BUMPER,
  FLIPPERS,
  H,
  MID,
  makePlan,
  playable,
  R,
  SERVES,
  spare,
  TARGETS,
  tableOf,
} from './table';

let n = 7;
const random: Random = {
  next: () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  },
  int: (a, b) => a + Math.floor(random.next() * (b - a + 1)),
  die: (sides = 6) => random.int(1, sides),
  pick: (items) => items[random.int(0, items.length - 1)],
  shuffle: (items) => items.slice(),
};

const run = (s: State, steps: number, ...first: number[]) => {
  for (let i = 0; i < steps && !s.over; i++) step(s, i ? [] : first, random);
};

/** A ball in play with no save left. */
function live(plan = spare()): State {
  const s = create(random, false);
  s.plan = plan;
  s.mode = 'live';
  s.save = false;
  s.age = 100;
  s.ball = { x: MID, y: 340, vx: 0, vy: 0 };
  s.anchor = [MID, 340];
  return s;
}

/** The spot `gap` above flipper `i` at `along` its length. */
function above(i: number, swing: number, along: number, gap = 0.1) {
  const f = FLIPPERS[i];
  const [dx, dy] = f.dirs[swing];
  const [ux, uy] = upper(f, swing);
  const out = f.base + (f.tip - f.base) * along + R + gap;
  return {
    x: f.pivot[0] + dx * f.length * along + ux * out,
    y: f.pivot[1] + dy * f.length * along + uy * out,
  };
}

const drain = (s: State) => {
  s.mode = 'live';
  s.ball = { x: MID, y: H + R - 2, vx: 0, vy: 600 };
  run(s, 2);
};

describe('pinball', () => {
  it('never lets a fast ball through a flipper', () => {
    for (const i of [0, 1])
      for (const swing of [0, SWING])
        for (const along of [0.2, 0.4, 0.6, 0.8])
          for (const lean of [-0.5, 0, 0.5]) {
            const s = live();
            const f = FLIPPERS[i];
            s.swing[i] = swing;
            s.held = swing ? 1 << i : 0;
            const [ux, uy] = upper(f, swing);
            const [dx, dy] = f.dirs[swing];
            const vx = -ux + dx * lean;
            const vy = -uy + dy * lean;
            const k = FASTEST / Math.sqrt(vx * vx + vy * vy);
            const p = above(i, swing, along);
            s.ball = { x: p.x - vx * 20, y: p.y - vy * 20, vx: vx * k, vy: vy * k };
            run(s, 3);
            expect(touch(f, swing, s.ball.x, s.ball.y, R).face).toBe(1);
          }
  });

  it('never swings a flipper through the ball', () => {
    for (const i of [0, 1])
      for (const along of [0.3, 0.5, 0.7, 0.9])
        for (const gap of [0.1, 5, 15, 30]) {
          const s = live();
          s.ball = { ...above(i, 0, along, gap), vx: 0, vy: FASTEST };
          step(s, [i ? TAP_RIGHT : TAP_LEFT], random);
          for (let t = 0; t < 4; t++) {
            const k = touch(FLIPPERS[i], s.swing[i], s.ball.x, s.ball.y, R);
            if (k.along < 1) expect(k.face).toBe(1);
            run(s, 1);
          }
        }
  });

  it('raises a flipper at once and finishes a quick tap', () => {
    const s = live();
    run(s, 1, TAP_LEFT);
    expect(s.swing[0]).toBeGreaterThan(0);
    run(s, 2);
    expect(s.swing[0]).toBe(SWING);
    run(s, 6);
    expect(s.swing[0]).toBe(0);
    run(s, 30, RIGHT);
    expect(s.swing).toEqual([0, SWING]);
  });

  it('aims by where the ball meets the flipper', () => {
    const shot = (along: number) => {
      const s = live();
      s.ball = { ...above(0, 0, along), vx: 0, vy: 0 };
      run(s, 4, TAP_LEFT);
      return s.ball;
    };
    const base = shot(0.25);
    const tip = shot(0.85);
    expect(base.vy).toBeLessThan(-800);
    expect(tip.vy).toBeLessThan(-800);
    expect(tip.vx).toBeGreaterThan(base.vx + 400);
  });

  it('holds a ball on a raised flipper', () => {
    for (const i of [0, 1]) {
      const s = live();
      s.ball = { x: SERVES[i][0], y: SERVES[i][1], vx: 0, vy: 0 };
      run(s, 5 * RATE, LEFT | RIGHT);
      expect(s.mode).toBe('live');
      expect(s.nudges).toBe(0);
      expect(touch(FLIPPERS[i], SWING, s.ball.x, s.ball.y, R).gap).toBeLessThan(2);
      run(s, 3 * RATE, 0);
      expect(s.balls).toBe(BALLS - 1);
    }
  });

  it('frees a stuck ball', () => {
    const s = live();
    for (let i = 0; i < 2 * RATE; i++) {
      s.ball = { x: MID, y: 340, vx: 0, vy: 0 };
      run(s, 1);
    }
    expect(s.nudges).toBe(1);
    expect(s.ball.vy).toBeLessThan(0);
  });

  it('generates playable tables with room for the ball', () => {
    const plain = spare();
    expect(playable(plain)).toBe(true);
    // A row of bumpers shuts off the top of the table.
    const row = [40, 100, 160, 220, 280, 340].map((x): Point => [x, 320]);
    expect(playable({ ...plain, bumpers: row })).toBe(false);
    const plans = [plain, ...Array.from({ length: 40 }, () => makePlan(random))];
    expect(new Set(plans.map((p) => JSON.stringify(p))).size).toBe(plans.length);
    for (const p of plans) {
      expect(playable(p)).toBe(true);
      const t = tableOf(p);
      expect(t.targets).toHaveLength(TARGETS);
      expect(t.bumpers).toHaveLength(3);
      for (const { from, to } of t.targets)
        expect(Math.hypot(to[0] - from[0], to[1] - from[1])).toBeGreaterThan(40);
      for (const [i, a] of t.bumpers.entries()) {
        for (const b of t.bumpers.slice(i + 1))
          expect(Math.hypot(a[0] - b[0], a[1] - b[1]) - 2 * BUMPER).toBeGreaterThan(3 * R);
        for (const w of t.arena.options.walls ?? [])
          expect(distanceToPath(a, [w.from, w.to], false) - BUMPER).toBeGreaterThan(3 * R);
      }
    }
  });

  it('keeps the ball inside every table and moving', () => {
    for (let p = 0; p < 6; p++) {
      const s = create(random, false);
      const { frame } = tableOf(s.plan);
      let out = 0;
      let stuck = 0;
      for (let i = 0; i < 1200; i++) {
        const input = pilot(s);
        step(s, input === null ? [] : [input], random);
        if (s.mode === 'live' && !inPolygon(frame, s.ball.x, s.ball.y)) out++;
        stuck = Math.max(stuck, s.nudges);
      }
      expect(out).toBe(0);
      expect(stuck).toBe(0);
      expect(s.score).toBeGreaterThan(0);
    }
  });

  it('scores bumpers and targets the ball hits', () => {
    const s = live();
    const t = tableOf(spare());
    const [x, y] = t.bumpers[2];
    s.ball = { x, y: y + BUMPER + R + 5, vx: 0, vy: -600 };
    run(s, 2);
    expect(s.score).toBe(POINTS.bumper);
    expect(s.ball.vy).toBeGreaterThan(0);

    const u = live();
    u.prize = 3;
    const { from, to, face } = t.targets[0];
    u.ball = {
      x: (from[0] + to[0]) / 2 + face[0] * 20,
      y: (from[1] + to[1]) / 2 + face[1] * 20,
      vx: -face[0] * 600,
      vy: -face[1] * 600,
    };
    run(u, 3);
    expect(u.lit[0]).toBe(1);
    expect(u.score).toBe(POINTS.target);
  });

  it('raises the multiplier for each full set', () => {
    const s = live();
    const t = tableOf(spare());
    hitTarget(s, t, s.prize);
    expect(s.score).toBe(POINTS.prize + POINTS.target);
    expect(s.lit[s.prize]).toBe(0);
    for (let i = 0; i < TARGETS; i++) {
      s.t += 30;
      hitTarget(s, t, i);
    }
    expect(s.mult).toBe(2);
    run(s, 60);
    expect(s.lit).toEqual([0, 0, 0, 0, 0]);
    s.mult = TOP_MULT;
    for (let i = 0; i < TARGETS; i++) {
      s.t += 30;
      hitTarget(s, t, i);
    }
    expect(s.mult).toBe(TOP_MULT);
  });

  it('moves the goal on as the score climbs', () => {
    expect(goalFor(0)).toBe(GOALS[0]);
    expect(goalFor(GOALS[0])).toBe(GOALS[1]);
    expect(goalFor(1e9)).toBe(GOALS[GOALS.length - 1]);
  });

  it('saves each ball once and ends after the last', () => {
    const s = create(random, false);
    run(s, 1, LAUNCH);
    expect(s.mode).toBe('live');
    drain(s);
    expect(s.balls).toBe(BALLS);
    drain(s);
    expect(s.balls).toBe(BALLS - 1);
    run(s, 120);
    expect(s.mode).toBe('live');
    s.age = SAVE + 1;
    drain(s);
    expect(s.balls).toBe(1);
    s.save = false;
    drain(s);
    expect(s.over).toBe(true);
    expect(game.end?.(s)).toMatchObject({ winners: [] });
    s.score = GOALS[0];
    expect(game.end?.(s)).toMatchObject({ winners: [0] });
  });

  it('ends when time runs out', () => {
    const s = live();
    s.t = LENGTH - 1;
    run(s, 1);
    expect(s.over).toBe(true);
  });

  it('gives each day one table and one twist', async () => {
    const a = await play(game, { seed: 'day', daily: true });
    const b = await play(game, { seed: 'day', daily: true });
    expect(a.state).toEqual(b.state);
    expect(TWISTS).toContain(a.state.twist);
    const c = await play(game, { seed: 'next day', daily: true });
    expect(c.state.plan).not.toEqual(a.state.plan);
    await a.advance([[LAUNCH], [{ nonsense: true }], [99], ['x']]);
    await b.advance([[LAUNCH], [], [], []]);
    expect(a.state).toEqual(b.state);
    const s = live();
    s.twist = 'targets';
    s.prize = 1;
    hitTarget(s, tableOf(spare()), 0);
    expect(s.score).toBe(2 * POINTS.target);
  });

  it('scores a finished game on the right board', async () => {
    const idle: Json[][] = Array.from({ length: 300 }, () => []);
    for (const daily of [true, false]) {
      const m = await play(game, { daily });
      await m.advance([[LAUNCH]]);
      while (!m.result) await m.advance(idle);
      const entries = await m.entries();
      expect(entries.map((e) => e.board)).toEqual([daily ? 'today' : 'best']);
      expect(entries[0]).toMatchObject({ value: m.state.score });
    }
  });
});
