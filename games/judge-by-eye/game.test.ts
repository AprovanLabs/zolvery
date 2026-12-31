import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { ASK, grabbable, guessAt, plain, room } from './draw';
import { game } from './game';
import {
  area,
  guessFor,
  held,
  length,
  levelFor,
  measure,
  missing,
  type Pt,
  points,
  type Round,
  scatter,
  stretch,
  TASKS,
  type Task,
} from './tasks';

describe('judge by eye', () => {
  it('deals a pie, a tank, a flock, and one more', async () => {
    const seen = new Set<Task>();
    for (let i = 0; i < 40; i++) {
      const { rounds } = (await play(game, { seed: `s${i}` })).state;
      const tasks = rounds.map((r) => r.task);
      expect(tasks).toEqual(expect.arrayContaining(['pie', 'tank', 'flock']));
      expect(new Set(tasks).size).toBe(4);
      for (const r of rounds) {
        seen.add(r.task);
        expect(r.answer).toBeGreaterThan(r.min);
        expect(r.answer).toBeLessThan(r.max);
        expect(Math.abs(measure(r, r.answer) - missing(r))).toBeLessThan(r.tol / 4);
        expect(Math.abs(guessFor(r, missing(r)) - r.answer)).toBeLessThanOrEqual(0.5);
        expect(points(r, r.answer)).toBe(4);
        expect(points(r, r.start)).toBe(0);
        for (const p of r.parts) expect(p).toBeGreaterThan(0);
        for (const [x, y] of r.shapes.flat()) {
          expect(x).toBeGreaterThan(5);
          expect(x).toBeLessThan(315);
          expect(y).toBeGreaterThan(5);
          expect(y).toBeLessThan(315);
        }
      }
    }
    expect(seen.size).toBe(TASKS.length);
  });

  it('measures shapes', () => {
    const box: Pt[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    expect(area(box)).toBe(100);
    expect(held(box, 7)).toBeCloseTo(30);
    expect(levelFor(box, 30)).toBeCloseTo(7);
    expect(scatter(20, 5, 280, 130, 14).slice(0, 10)).toEqual(scatter(10, 5, 280, 130, 14));
    expect(length(box)).toBe(30);
    expect(stretch(box, 5, 15)).toEqual([
      [5, 0],
      [10, 0],
      [10, 5],
    ]);
    expect(scatter(88, 5, 280, 140, 14)).toHaveLength(88);
  });

  it('explains every kind of round and takes input only near the piece', async () => {
    const spots: Record<Task, Pt | null> = {
      pie: [192, 224],
      tank: [214, 224],
      flock: null,
      bridge: [160, 234],
      trail: [160, 275],
    };
    for (let i = 0; i < 10; i++) {
      const { rounds } = (await play(game, { seed: `s${i}` })).state;
      for (const r of rounds) {
        expect(plain(r)).toMatch(/your/i);
        expect(plain(r)).not.toMatch(/[[\]]/);
        expect(ASK[r.task].how).toBeTruthy();
        expect(room(r, 1)).not.toBe(room(r, 0));
        expect(grabbable(r, 60, 60)).toBe(false);
        const spot = spots[r.task];
        if (spot) {
          expect(grabbable(r, ...spot)).toBe(true);
          expect(guessAt(r, ...spot)).not.toBeNull();
        } else expect(guessAt(r, 160, 240)).toBeNull();
      }
    }
  });

  it('widens the margin with leeway', () => {
    const r = { task: 'pie', whole: 360, parts: [260], tol: 10, widen: 10 } as Round;
    expect([100, 110, 85, 121].map((g) => points(r, g))).toEqual([4, 4, 1, 0]);
    expect([120, 125, 131].map((g) => points(r, g, 1))).toEqual([4, 1, 0]);
    expect(points(r, 70, 2)).toBe(4);
  });

  it('plays four rounds and pays for leeway kept', async () => {
    const m = await play(game, { daily: true });
    expect(await m.view(0)).not.toHaveProperty('rounds');
    expect(await m.refused(['next'])).toMatch(/first/);
    expect(await m.refused(['fit', [9999, 0]])).toMatch(/first/);
    expect(await m.refused(['fit', 'x'])).toMatch(/first/);
    expect(await m.refused(['fit', [m.state.rounds[0].answer, 3]])).toMatch(/leeway/);
    const spend = [2, 1, 0, 0];
    for (let i = 0; i < 4; i++) {
      const { answer } = m.state.rounds[i];
      if (i === 2) expect(await m.refused(['fit', [answer, 2]])).toMatch(/leeway/);
      await m.move(['fit', [answer, spend[i]]]);
      if (i < 3) {
        expect(await m.refused(['fit', [answer, 0]])).toMatch(/over/);
        await m.move(['next']);
      }
    }
    expect(m.result?.label).toBe('17 of 20 (4 · 4 · 4 · 4 + 1 spare)');
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 17 }]);
  });
});
