import { describe, expect, it } from 'vitest';
import { distanceToPath, inPolygon, type Point, type Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { hunch } from './bot';
import { game } from './game';
import {
  apart,
  isPlace,
  KINDS,
  makeLandscape,
  nearestSpot,
  outline,
  PLACES,
  riverLine,
  SIZE,
  shapesFor,
} from './landscape';
import { bank, FULL, goalFor, pin, placesOf, ROUNDS, scoreOf, setup, totalOf } from './rules';
import summary from './summary';

describe('hunchmates', () => {
  it('has many prompts, each with places one map can hold', () => {
    expect(bank.size).toBeGreaterThanOrEqual(150);
    const used = new Set<string>();
    const texts = new Set<string>();
    for (let p = 0; p < bank.size; p++) {
      const want = placesOf(p);
      const text = bank.text(p);
      texts.add(text);
      expect(text).toMatch(/^Where .*\?$/);
      expect(text.length).toBeLessThanOrEqual(46);
      expect(want.length, text).toBeGreaterThanOrEqual(2);
      expect(want.length, text).toBeLessThanOrEqual(3);
      expect(new Set(want).size).toBe(want.length);
      expect(want.every(isPlace), text).toBe(true);
      expect(shapesFor(want).length, text).toBeGreaterThan(0);
      for (const k of want) used.add(k);
    }
    expect(texts.size).toBe(bank.size);
    expect(used.size).toBe(KINDS.length);
  });

  it('builds maps that hold the wanted places on fitting ground', () => {
    const random = chance('ab'.repeat(32));
    const shapes = new Set<string>();
    for (let p = 0; p < bank.size; p++) {
      const want = placesOf(p);
      const m = makeLandscape(random, { want });
      shapes.add(m.shape);
      expect(m.spots.slice(0, want.length).map((s) => s.kind)).toEqual(want);
      expect(m.spots.length).toBeGreaterThanOrEqual(4);
      const land = m.land.map((c) => outline(c));
      for (let i = 0; i < want.length; i++)
        for (let j = i + 1; j < want.length; j++)
          expect(apart(m.spots[i].at, m.spots[j].at)).toBeGreaterThanOrEqual(130);
      for (const { kind, at } of m.spots) {
        expect(Math.min(...at)).toBeGreaterThan(40);
        expect(Math.max(...at)).toBeLessThan(SIZE - 40);
        const onLand = !land.length || land.some((o) => inPolygon(o, at[0], at[1]));
        const inLake = m.lakes.some((o) => inPolygon(outline(o), at[0], at[1]));
        const ground = PLACES[kind].ground;
        expect(onLand, kind).toBe(ground !== 'sea');
        expect(inLake, kind).toBe(ground === 'lake');
        if (ground === 'river')
          expect(distanceToPath(at, riverLine(m.river), false)).toBeLessThan(8);
      }
    }
    expect(shapes.size).toBe(7);
  });

  it('moves the leading place away from earlier ones', () => {
    const random = chance('cd'.repeat(32));
    const corner: Point = [80, 80];
    for (let i = 0; i < 20; i++) {
      const m = makeLandscape(random, { want: ['cave', 'tower'], away: [corner] });
      expect(apart(m.spots[0].at, corner)).toBeGreaterThan(200);
    }
  });

  it('scores closer pins higher', () => {
    expect(
      scoreOf([
        [100, 100],
        [120, 110],
      ]),
    ).toBe(FULL);
    expect(
      scoreOf([
        [0, 0],
        [600, 600],
      ]),
    ).toBe(0);
    const mid = scoreOf([
      [100, 100],
      [300, 100],
    ]);
    expect(mid).toBeGreaterThan(2);
    expect(mid).toBeLessThan(8);
    expect(scoreOf([[100, 100]])).toBe(0);
  });

  it('keeps pins secret until everyone has chosen', async () => {
    const m = await play(game, { seats: 3 });
    expect(m.manifest.shared).toBe(true);
    expect(m.turn).toEqual([0, 1, 2]);
    await m.move(['pin', [123, 457]], 0);
    expect(m.turn).toEqual([1, 2]);
    expect((await m.view(0)).mine).toEqual([123, 457]);
    for (const who of [1, null]) {
      const v = await m.view(who);
      expect(v.mine).toBe(null);
      expect(v.ready).toEqual([true, false, false]);
      expect(JSON.stringify(v)).not.toContain('[123,457]');
    }
    expect(await m.refused(['pin', [10, 10]], 0)).toBeTruthy();
    for (const bad of [[-1, 5], [5, 601], [1.5, 2], [1], 'here', null])
      expect(await m.refused(['pin', bad], 1)).toMatch(/on the map/);
    await m.move(['pin', [123, 457]], 1);
    await m.move(['pin', [130, 450]], 2);
    const v = await m.view(null);
    expect(v.played[0].pins).toEqual([
      [123, 457],
      [123, 457],
      [130, 450],
    ]);
    expect(v.played[0].points).toBe(10);
    expect((await m.summary(summary))?.note).toBe(`Round 2 of 8 · 10 of ${v.goal} points`);
  });

  it('carries on without absent players', async () => {
    const m = await play(game, { seats: 3 });
    await m.move(['pin', [200, 200]], 0);
    await m.move(['pin', [200, 210]], 1);
    await m.carryOn(0);
    expect(m.state.played[0].pins[2]).toBe(null);
    expect(m.state.played[0].points).toBe(10);
    expect(m.turn).toEqual([0, 1, 2]);
  });

  it('wins together on reaching the target', async () => {
    const m = await play(game, { seats: 2, settings: { rounds: '5', target: 'hard' } });
    expect(m.state.goal).toBe(goalFor(5, 'hard'));
    for (let i = 0; i < 5; i++) {
      await m.move(['pin', [300, 300]], 0);
      await m.move(['pin', [300, 300]], 1);
    }
    expect(m.result).toMatchObject({ winners: [0, 1], coop: 'won' });
    expect((await m.summary(summary))?.note).toBe(`50 of ${m.state.goal} points`);

    const lost = await play(game, { seats: 2 });
    for (let i = 0; i < ROUNDS; i++) {
      await lost.move(['pin', [0, 0]], 0);
      await lost.move(['pin', [600, 600]], 1);
    }
    expect(lost.result).toMatchObject({ winners: [], coop: 'lost' });
  });

  it('plays through with computer players', async () => {
    const m = await play(game, { seats: 8 });
    await m.autoplay('hard');
    expect(m.state.played).toHaveLength(ROUNDS);
    expect(new Set(m.state.deck).size).toBe(ROUNDS);
    expect(totalOf(m.state.played)).toBeGreaterThan(40);
  });

  it('gives stronger computer players closer hunches', () => {
    const random = chance('ef'.repeat(32));
    const rate = (strength: Strength) => {
      let sum = 0;
      for (let g = 0; g < 12; g++) {
        const s = setup(4, {}, random);
        while (s.now) {
          const now = s.now;
          for (let i = 0; i < 4; i++) {
            const at = hunch(now, strength, random);
            const spot = nearestSpot(now.map, at, 100);
            expect(spot && placesOf(now.prompt).includes(spot.kind)).toBe(true);
            pin(s, i, at, random);
          }
        }
        sum += totalOf(s.played);
      }
      return sum / 12 / ROUNDS;
    };
    const easy = rate('easy');
    const medium = rate('medium');
    const hard = rate('hard');
    expect(medium).toBeGreaterThan(easy);
    expect(hard).toBeGreaterThan(medium);
    expect(medium).toBeGreaterThan(4.5);
  });
});
