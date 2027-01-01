import { describe, expect, it } from 'vitest';
import type { Json, Random } from 'zolvery';
import { play } from 'zolvery/test';
import { COURSE, LENGTH } from './body';
import { begin, create, HEARTS, POINTS, type State, score, step } from './course';
import { game } from './game';
import {
  BEE,
  BUBBLE,
  BUG,
  FAMILIES,
  GAP,
  LEDGE,
  makePiece,
  PAD,
  playable,
  ROCK,
  type Star,
  spare,
  THORN,
  type Thing,
  TWISTS,
  type Twist,
} from './level';
import { pilot } from './pilot';

let n = 1;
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

/** An empty stretch of course. */
const empty = (things: Thing[] = [], stars: Star[] = [], twist: Twist = 'none'): State =>
  begin({ lands: ['meadow', 'woods', 'peaks'], things, stars }, twist);

const run = (s: State, steps: number, ...first: string[]) => {
  for (let i = 0; i < steps && !s.over; i++) step(s, i ? [] : first);
};
const land = (s: State) => {
  let t = 0;
  while (!s.ground && !s.over && t < 400) {
    run(s, 1);
    t++;
  }
  return t;
};
const peak = (hold: boolean) => {
  const s = empty();
  let top = 0;
  run(s, 1, ...(hold ? ['down'] : ['down', 'up']));
  while (!s.ground) {
    top = Math.max(top, s.y);
    run(s, 1);
  }
  return top;
};
const idle = (k: number): Json[][] => Array.from({ length: k }, () => []);

describe('hop', () => {
  it('jumps higher when held and hops once in the air', () => {
    expect(peak(true)).toBeGreaterThan(peak(false) + 20);
    const s = empty();
    run(s, 10, 'down', 'up');
    run(s, 1, 'down', 'up');
    expect(s.now).toContain('hop');
    run(s, 1, 'down', 'up');
    expect(s.now).toEqual([]);
    run(s, 80);
    expect(s.air).toBe(1);
  });

  it('glides while holding after the second hop', () => {
    const airtime = (glide: boolean, twist: Twist = 'none') => {
      const s = empty([], [], twist);
      run(s, 20, 'down');
      run(s, 1, 'up');
      run(s, 16, 'down');
      return land(glide ? s : Object.assign(s, { held: false }));
    };
    expect(airtime(true)).toBeGreaterThan(airtime(false) + 15);
    expect(airtime(true, 'breezy')).toBeGreaterThan(airtime(true));
  });

  it('loses a heart to each hazard and ends after three', () => {
    for (const kind of [ROCK, THORN, GAP, BUG]) {
      const s = empty([[kind, 100, 0, 120, kind === GAP ? 0 : 30]]);
      run(s, 60);
      expect(s.hearts).toBe(HEARTS - 1);
      expect(s.over).toBe('');
    }
    const s = empty([
      [THORN, 100, 0, 48, 24],
      [THORN, 200, 0, 48, 24],
      [THORN, 900, 0, 48, 24],
      [GAP, 1700, 0, 200, 0],
    ]);
    run(s, 80);
    expect(s.hearts).toBe(2);
    run(s, 500);
    expect(s.over).toBe('fall');
    const bee = empty([[BEE, 100, 80, 40, 30]]);
    run(bee, 60);
    expect(bee.hearts).toBe(HEARTS);
  });

  it('bounces off mushrooms and beetles and refills in bubbles', () => {
    const pad = empty([[PAD, 50, 0, 56, 22]], [], 'bouncy');
    run(pad, 20);
    expect(pad.y).toBeGreaterThan(80);
    expect(pad.bonus).toBe(POINTS.bounce);

    const bug = empty([[BUG, 150, 0, 38, 28]]);
    run(bug, 8);
    run(bug, 1, 'down', 'up');
    while (!bug.bounces && bug.t < 60) run(bug, 1);
    expect(bug.bounces).toBe(1);
    expect(bug.vy).toBeGreaterThan(0);
    expect(bug.hearts).toBe(HEARTS);

    const bubble = empty([[BUBBLE, 200, 120, 0, 0]]);
    run(bubble, 15, 'down');
    run(bubble, 1, 'up');
    run(bubble, 1, 'down', 'up');
    expect(bubble.air).toBe(0);
    run(bubble, 25);
    expect(bubble.air).toBe(1);
  });

  it('lands on ledges from above', () => {
    const s = empty([[LEDGE, 60, 46, 400, 14]]);
    run(s, 1, 'down');
    land(s);
    expect(s.y).toBe(60);
  });

  it('builds a streak from whole groups of stars', () => {
    const s = empty(
      [],
      [
        [50, 20, 0],
        [100, 20, 1],
        [150, 300, 2],
      ],
    );
    run(s, 25);
    expect(s.combo).toBe(2);
    expect(s.bonus).toBe(POINTS.star * 5);
    run(s, 30);
    expect(s.combo).toBe(0);
  });

  it('pays for finishing with hearts left', () => {
    const s = empty();
    s.t = LENGTH - 1;
    run(s, 1);
    expect(s.over).toBe('finish');
    expect(s.bonus).toBe(POINTS.finish + POINTS.heart * HEARTS);
  });

  it('makes only fair pieces', () => {
    expect(playable(spare(1000))).toBe(true);
    expect(playable({ ...spare(1000), things: [[GAP, 1000, 0, 900, 0]], stars: [] })).toBe(false);
    expect(playable({ ...spare(1000), things: [[ROCK, 1000, 0, 300, 150]], stars: [] })).toBe(
      false,
    );
    for (const f of FAMILIES) expect(playable(makePiece(random, f, 15000, 0.5, 'none'))).toBe(true);
  });

  it('lays a whole course that fits in state', () => {
    const s = create(random);
    expect(s.twist).toBe('none');
    expect(s.level.lands).toHaveLength(3);
    const xs = s.level.things.map((t) => t[1]);
    expect(xs).toEqual(xs.slice().sort((a, b) => a - b));
    expect(xs[xs.length - 1]).toBeGreaterThan(COURSE * 0.8);
    expect(JSON.stringify(s).length).toBeLessThan(20000);
    expect(TWISTS).toContain(create(random, true).twist);
  });

  it('lays the same course for the same seed', async () => {
    const a = await play(game, { seed: 'day' });
    const b = await play(game, { seed: 'day' });
    expect(a.state).toEqual(b.state);
    await a.advance([['down'], ['up'], [{ nonsense: true }], [42]]);
    await b.advance([['down'], ['up'], [], []]);
    expect(a.state).toEqual(b.state);
  });

  it('scores a finished run on the right board', async () => {
    for (const daily of [true, false]) {
      const m = await play(game, { daily });
      while (!m.result) await m.advance(idle(200));
      expect(m.result!.label).toMatch(/points in \d+ m/);
      const entries = await m.entries();
      expect(entries.map((e) => e.board)).toEqual([daily ? 'today' : 'trail']);
      expect(entries[0]).toMatchObject({ value: score(m.state) });
    }
  });

  it('can be run by the pilot', () => {
    const s = create(random);
    for (let i = 0; i < 600 && !s.over; i++) {
      const input = pilot(s);
      step(s, input ? [input] : []);
    }
    expect(s.hearts).toBe(HEARTS);
  });
});
