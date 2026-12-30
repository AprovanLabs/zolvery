import { describe, expect, it } from 'vitest';
import type { Json, Random } from 'zolvery';
import { play } from 'zolvery/test';
import { create, FINISH_BONUS, LENGTH, STAR, type State, score, step, type Thing } from './course';
import { game } from './game';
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
function empty(...things: Omit<Thing, 'id'>[]): State {
  const s = create(random);
  s.things = things.map((t, id) => ({ ...t, id }));
  s.stars = [];
  s.next = 1e9;
  return s;
}
const run = (s: State, steps: number, ...first: string[]) => {
  for (let i = 0; i < steps && !s.over; i++) step(s, i ? [] : first, random);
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

  it('ends on crates, spikes, and gaps', () => {
    for (const kind of ['block', 'spikes', 'gap'] as const) {
      const s = empty({ kind, x: 100, y: 0, w: 120, h: 30 });
      run(s, 100);
      expect(s.over).toBe(kind === 'gap' ? 'fall' : 'crash');
    }
    const s = empty({ kind: 'flyer', x: 100, y: 70, w: 40, h: 28 });
    run(s, 60);
    expect(s.over).toBe('');
  });

  it('builds a combo from whole groups of stars', () => {
    const s = empty();
    s.stars = [
      { id: 1, x: 50, y: 15, group: 0 },
      { id: 2, x: 100, y: 15, group: 1 },
      { id: 3, x: 150, y: 300, group: 2 },
    ];
    run(s, 25);
    expect(s.combo).toBe(2);
    expect(s.bonus).toBe(STAR * 5);
    run(s, 30);
    expect(s.combo).toBe(0);
  });

  it('pays for finishing', () => {
    const s = empty();
    s.t = LENGTH - 1;
    run(s, 1);
    expect(s.over).toBe('finish');
    expect(s.bonus).toBe(FINISH_BONUS);
  });

  it('lays the same course for the same seed', async () => {
    const a = await play(game, { seed: 'day' });
    const b = await play(game, { seed: 'day' });
    expect(a.state).toEqual(b.state);
    await a.advance([['down'], ['up'], [{ nonsense: true }], [42]]);
    await b.advance([['down'], ['up'], [], []]);
    expect(a.state).toEqual(b.state);
  });

  it('scores a finished run on the right boards', async () => {
    for (const daily of [true, false]) {
      const m = await play(game, { daily });
      while (!m.result) await m.advance(idle(200));
      expect(m.result!.label).toMatch(/points in \d+ m/);
      const entries = await m.entries();
      expect(entries.map((e) => e.board)).toEqual(daily ? ['today', 'best'] : ['best']);
      expect(entries[0]).toMatchObject({ value: score(m.state) });
    }
  });

  it('can be run by the pilot', () => {
    const s = create(random);
    for (let i = 0; i < 1500 && !s.over; i++) {
      const input = pilot(s);
      step(s, input ? [input] : [], random);
    }
    expect(s.over).toBe('');
  });
});
