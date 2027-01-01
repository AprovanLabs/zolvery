import { describe, expect, it } from 'vitest';
import { type Json, loopGap, type Random, toPad } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from './game';
import { circuit, lapOf, newTrack, OFF, paceOf, placeOf, type State, start, step } from './race';

const random: Random = {
  next: () => 0.5,
  int: (a) => a,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
};
const gas = toPad({ held: true });
const run = (s: State, n: number, input: Json = gas) => {
  for (let i = 0; i < n; i++) step(s, [input], random);
};

describe('slot cars', () => {
  it('speeds up while held and slows when let go', async () => {
    const m = await play(game);
    await m.advance([[gas], ...Array.from({ length: 40 }, () => [])]);
    const v = m.state.cars[0].v;
    expect(v).toBeGreaterThan(200);
    expect(m.state.cars[1].d).toBe(0);
    await m.advance([[toPad({})], ...Array.from({ length: 20 }, () => [])]);
    expect(m.state.cars[0].v).toBeLessThan(v);
  });

  it('throws a car off in a bend taken flat out, then puts it back', () => {
    for (const track of ['kidney', 'hook', 'eight']) {
      const s = start(track, 3, 2, random);
      for (let i = 0; i < 400 && !s.cars[0].off; i++) run(s, 1);
      const car = s.cars[0];
      expect(car.off).toBe(OFF);
      const { d, x } = car;
      run(s, 10, toPad({}));
      expect(car.x).not.toBe(x);
      run(s, OFF, toPad({}));
      expect(car.off).toBe(0);
      expect(car.d).toBe(d);
    }
  });

  it('keeps hand-made tracks unless asked for a new one', async () => {
    expect((await play(game)).state.track).toBe('kidney');
    expect(circuit('eight').bridge).toBeCloseTo(593, -1);
    expect(circuit('hook').bridge).toBe(-1);
    const settings = { track: 'new' };
    const a = await play(game, { settings, seed: 'a' });
    const b = await play(game, { settings, seed: 'b' });
    expect(Array.isArray(a.state.track)).toBe(true);
    expect(a.state.track).not.toEqual(b.state.track);
  });

  it('makes new tracks that drive like the hand-made ones', () => {
    for (let i = 1; i <= 12; i++) {
      const layout = newTrack(chance(i.toString(16).padStart(64, '0')));
      expect(Array.isArray(layout)).toBe(true);
      const c = circuit(layout);
      const p = paceOf(c);
      expect(p.length).toBeGreaterThan(1950);
      expect(p.average).toBeGreaterThan(390);
      expect(p.lifts).toBeGreaterThanOrEqual(2);
      if (c.bridge >= 0) {
        // The bridge lies clear of the finish line.
        expect(c.bridge).toBeGreaterThan(180);
      } else
        expect(
          loopGap(
            c.track.points().filter((_, k) => k % 2 === 0),
            340,
          ),
        ).toBeGreaterThan(180);
      const s = start('kidney', 3, 2, random);
      s.track = layout;
      for (let k = 0; k < 400 && !s.cars[0].off; k++) run(s, 1);
      expect(s.cars[0].off).toBe(OFF);
    }
  });

  it('ends when the first car finishes', async () => {
    const s = start('kidney', 3, 3, random);
    const l = circuit('kidney').track.length;
    s.cars[2].d = 3 * l - 5;
    s.cars[2].v = 300;
    s.cars[0].d = l + 10;
    expect(lapOf(s, 0)).toBe(2);
    expect(placeOf(s, 2)).toBe(1);
    const m = await play<typeof game>({ ...game, setup: () => s }, { seats: 3 });
    await m.advance(Array.from({ length: 5 }, () => []));
    expect(m.result?.winners).toEqual([2]);
  });

  it('races between computers', async () => {
    const m = await play(game, {
      seats: ['easy', 'hard'],
      settings: { laps: '3', track: 'eight' },
    });
    await m.autoplay();
    expect(m.result?.winners).toEqual([1]);
  });

  it('races computers on a new track', async () => {
    const m = await play(game, {
      seats: ['easy', 'hard'],
      settings: { laps: '3', track: 'new' },
      seed: 'a',
    });
    await m.autoplay();
    expect(m.result?.winners).toEqual([1]);
  });
});
