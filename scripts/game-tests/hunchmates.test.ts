import { expect, it } from 'vitest';
import { distanceToPath, inPolygon, type Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { hunch } from '../../games/hunchmates/bot';
import {
  apart,
  makeLandscape,
  nearestSpot,
  outline,
  PLACES,
  riverLine,
  SIZE,
} from '../../games/hunchmates/landscape';
import { bank, pin, placesOf, ROUNDS, setup, totalOf } from '../../games/hunchmates/rules';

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
      if (ground === 'river') expect(distanceToPath(at, riverLine(m.river), false)).toBeLessThan(8);
    }
  }
  expect(shapes.size).toBe(7);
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
