import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import { type FreeState, freeForAll, freePad, pickupField, returnFlight } from './freeplay';
import { gapBetween } from './sport';

const random = chance('ab'.repeat(32));
const spots = [
  { x: 100, y: 300 },
  { x: 900, y: 300 },
  { x: 500, y: 100 },
  { x: 500, y: 500 },
];

describe('freeForAll', () => {
  const ffa = freeForAll({ court: { width: 1000, height: 600 }, ready: 0, overtime: 10 });
  const open = (o: Parameters<typeof ffa.start>[0] = { goal: 5, seats: 4 }) => {
    const s = ffa.start(o, random);
    ffa.lineUp(s, spots);
    return s;
  };

  it('gives each seat a side and a runner', () => {
    const s = open();
    expect(s.scores).toEqual([0, 0, 0, 0]);
    expect(s.round).toBe(1);
    expect(s.p[0].fx).toBe(1);
    expect(ffa.foes(s, 0)).toEqual([1, 2, 3]);
    expect(ffa.nearest(s, 0)).toBe(2);
    expect(ffa.aim(s, 0, { push: [0, 1] })).toBe(3);
    expect(ffa.aim(s, 0, { point: [900, 300] })).toBe(1);
    expect(ffa.aim(s, 0, { far: 100 })).toBe(-1);
  });

  it('reads presses once and leaves seats as they were shaped', () => {
    const s = open();
    const input = freePad(s.seats[0], 1, 0, 'alt');
    const [pad] = ffa.read(s, [input]);
    expect(pad.alt).toBe(true);
    expect(ffa.read(s, [input])[0].alt).toBe(false);
    expect(ffa.push(s, 0, pad)).toEqual([1, 0]);
    expect('stale' in s.seats[0]).toBe(false);
  });

  it('ends a round with one side left', () => {
    const s = open();
    ffa.knock(s, 1, 0);
    ffa.knock(s, 1, 0);
    ffa.knock(s, 2);
    expect(ffa.settle(s)).toBe(false);
    ffa.knock(s, 3, 0);
    expect(ffa.settle(s)).toBe(true);
    expect(s.scores[0]).toBe(3);
    expect(s.last).toBe(0);
    expect(s.over).toBe(false);
    let phase = ffa.tick(s);
    while (phase === 'pause') phase = ffa.tick(s);
    expect(phase).toBe('restart');
    ffa.lineUp(s, spots);
    expect(ffa.standing(s)).toHaveLength(4);
  });

  it('wins on the goal and for a shared side', () => {
    const s = open({ goal: 2, seats: [0, 1, 0, 1] });
    ffa.knock(s, 1, 0);
    ffa.knock(s, 3);
    ffa.settle(s);
    expect(ffa.end(s)?.winners).toEqual([0, 2]);
  });

  it('waits for the round when time runs out, then plays overtime on a tie', () => {
    const s: FreeState = open({ seconds: 1, seats: 2 });
    for (let i = 0; i < 90; i++) expect(ffa.tick(s)).toBe('play');
    ffa.knock(s, 0);
    ffa.knock(s, 1);
    ffa.settle(s);
    expect(s.extra).toBe(true);
    expect(s.over).toBe(false);
    ffa.lineUp(s, spots);
    ffa.knock(s, 0, 1);
    ffa.settle(s);
    expect(ffa.end(s)?.winners).toEqual([1]);
  });
});

describe('returnFlight', () => {
  const f = returnFlight({ range: 400 });
  const home = { x: 0, y: 0 };
  const fly = (b: ReturnType<typeof f.make>, to = home) => {
    let far = 0;
    let n = 0;
    while (b.leg && n < 600) {
      f.step(b, to);
      far = Math.max(far, b.x);
      n++;
    }
    return { far, n };
  };

  it('goes out about its range and comes back', () => {
    const b = f.make(home);
    f.launch(b, home, 1, 0);
    const { far } = fly(b, { x: 0, y: 150 });
    expect(far).toBeGreaterThan(370);
    expect(far).toBeLessThan(460);
    expect(b.leg).toBe(0);
    expect(gapBetween(b, { x: 0, y: 150 })).toBe(0);
  });

  it('comes back sooner when recalled', () => {
    const a = f.make(home);
    f.launch(a, home, 1, 0);
    const whole = fly(a).n;
    f.launch(a, home, 1, 0);
    for (let i = 0; i < 15; i++) f.step(a, home);
    expect(f.recall(a, home, 1.5)).toBe(true);
    expect(f.recall(a, home)).toBe(false);
    expect(fly(a).n + 15).toBeLessThan(whole);
  });

  it('bends toward a target and times the way out', () => {
    const b = f.make(home);
    f.launch(b, home, 1, 0);
    const n = Math.round(f.time(250) * 60);
    for (let i = 0; i < n; i++) f.step(b, home);
    expect(Math.abs(b.x - 250)).toBeLessThan(25);
    f.launch(b, home, 1, 0);
    for (let i = 0; i < 10; i++) f.step(b, home, { x: 300, y: 100 });
    expect(b.y).toBeGreaterThan(5);
  });
});

describe('pickupField', () => {
  it('lays out things one at a time', () => {
    const field = pickupField({ kinds: 3, most: 2, first: 1, every: 1 });
    const f = field.start();
    const wait = () => {
      for (let i = 0; i < 200; i++) {
        const n = field.tick(f, spots, random);
        if (n >= 0) return n;
      }
      return -1;
    };
    expect(wait()).toBe(0);
    expect(wait()).toBe(1);
    expect(wait()).toBe(-1);
    expect(f.at[0].k).not.toBe(f.at[1].k);
    expect(gapBetween(f.at[0], f.at[1])).toBeGreaterThan(0);
    const k = f.at[0].k;
    expect(field.near(f, f.at[0])).toBe(0);
    expect(field.take(f, 0)).toBe(k);
    expect(field.near(f, f.at[0])).toBe(-1);
    field.reset(f);
    expect(f.at.every((a) => a.k < 0)).toBe(true);
  });
});
