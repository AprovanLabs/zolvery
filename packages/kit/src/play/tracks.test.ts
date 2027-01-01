import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import { fitBends } from './bends';
import { type Bounds, loopGap } from './generate';
import { raceTrack, type TrackCorner } from './pad';
import { generateTrack, type TrackOptions } from './tracks';

const seed = (i = 1) => chance(i.toString(16).padStart(64, '0'));
const none: TrackCorner[] = [];
const wide: TrackOptions = { bounds: [100, 100, 900, 520], gap: 190, radius: 100 };

describe('generated tracks', () => {
  it('rounds corners with circular bends between straights', () => {
    const track = raceTrack([
      [200, 0, 0],
      [400, 0, 100],
      [400, 400, 100],
      [0, 400, 100],
      [0, 0, 100],
    ]);
    expect(track.length).toBeCloseTo(800 + 200 * Math.PI, -1);
    expect(track.at(0)).toMatchObject({ x: 200, y: 0, dx: 1, dy: 0 });
    expect(track.at(50).bend).toBeCloseTo(0, 5);
    expect(track.at(100 + 25 * Math.PI).bend).toBeCloseTo(0.01, 3);
    expect(track.crossings()).toEqual([]);
  });

  it('makes the same track from the same seed', () => {
    expect(generateTrack(seed(3), wide)).toEqual(generateTrack(seed(3), wide));
    expect(generateTrack(seed(4), wide)).not.toEqual(generateTrack(seed(3), wide));
  });

  it('keeps room between stretches and no bend too tight', () => {
    const areas: [Bounds, number, number][] = [
      [[100, 100, 900, 520], 190, 0.5],
      [[0, 0, 1000, 1000], 120, 1],
      [[50, 50, 450, 950], 100, 0.8],
      [[0, 0, 1600, 700], 90, 0.3],
    ];
    for (const [bounds, gap, winding] of areas)
      for (let i = 1; i <= 15; i++) {
        const radius = gap / 2;
        const corners = generateTrack(seed(i), { bounds, gap, radius, winding, fallback: none });
        expect(corners).not.toBe(none);
        for (const [x, y] of corners) {
          expect(x).toBeGreaterThanOrEqual(bounds[0]);
          expect(y).toBeGreaterThanOrEqual(bounds[1]);
          expect(x).toBeLessThanOrEqual(bounds[2]);
          expect(y).toBeLessThanOrEqual(bounds[3]);
        }
        for (const b of fitBends(corners).bends)
          if (b.turn) expect(b.radius).toBeGreaterThan(radius * 0.95);
        const track = raceTrack(corners, 120);
        expect(loopGap(track.points(), 1.7 * gap)).toBeGreaterThan(gap * 0.97);
        expect(track.crossings()).toEqual([]);
      }
  });

  it('winds more when asked', () => {
    const bends = (winding: number) => {
      let sum = 0;
      for (let i = 1; i <= 20; i++)
        sum += generateTrack(seed(i), { bounds: [0, 0, 1200, 900], gap: 100, winding }).length;
      return sum;
    };
    expect(bends(1)).toBeGreaterThan(bends(0.2) * 1.3);
  });

  it('crosses over itself once when asked', () => {
    let crossed = 0;
    for (let i = 1; i <= 10; i++) {
      const track = raceTrack(generateTrack(seed(i), { ...wide, cross: 1 }));
      const found = track.crossings();
      expect(found.length).toBeLessThanOrEqual(1);
      if (!found.length) continue;
      crossed++;
      const [a, b] = found[0].map((d) => track.at(d));
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(3);
    }
    expect(crossed).toBeGreaterThanOrEqual(8);
  });

  it('lets a game reject tracks and falls back', () => {
    const long = generateTrack(seed(1), {
      ...wide,
      playable: (c) => raceTrack(c).length > 2150,
      fallback: none,
    });
    expect(raceTrack(long).length).toBeGreaterThan(2150);
    expect(generateTrack(seed(1), { ...wide, playable: () => false, fallback: none })).toBe(none);
    // Too small for anything but an oval.
    const oval = raceTrack(generateTrack(seed(1), { bounds: [0, 0, 300, 150], gap: 140 }));
    expect(oval.length).toBeGreaterThan(600);
  });
});
