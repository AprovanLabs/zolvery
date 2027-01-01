import { describe, expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { gameData, play, type TestMatch } from 'zolvery/test';
import { game } from './game';
import { PER_FILE, ROUNDS, todays } from './rules';
import { locate } from './solve';
import {
  apart,
  CANVAS,
  EXACT,
  FULL,
  HINT,
  LOST,
  mirrored,
  overlap,
  pack,
  paint,
  score,
  standable,
  unpack,
  type Valley,
} from './valley';

const LEVELS: Strength[] = ['easy', 'medium', 'hard'];
const bank = (level: Strength) =>
  Object.entries(gameData<string[]>())
    .filter(([k]) => k.startsWith(`${level}/`))
    .flatMap(([, list]) => list.map(unpack));

const valley: Valley = {
  marks: [
    { kind: 'tower', x: 150, y: 100 },
    { kind: 'oak', x: 250, y: 180 },
    { kind: 'well', x: 200, y: 290 },
  ],
  hills: [{ shape: 'peak', x: 200, y: 40, r: 30, tall: 50 }],
  lake: [
    [180, 130],
    [220, 130],
    [220, 160],
    [180, 160],
  ],
};

describe('painting a valley', () => {
  it('puts things on the left of the painter on the left, nearer ones larger and lower', () => {
    const p = paint(valley, { x: 200, y: 260, facing: 270 });
    expect(p.marks.map((m) => m.kind)).toEqual(['tower', 'oak']);
    const [tower, oak] = p.marks;
    expect(tower.x).toBeLessThan(CANVAS.w / 2);
    expect(oak.x).toBeGreaterThan(CANVAS.w / 2);
    expect(oak.y).toBeGreaterThan(tower.y);
    expect(p.hills[0].x).toBe(CANVAS.w / 2);
    expect(p.lake.length).toBeGreaterThan(0);
  });

  it('swaps sides when seen from across the valley', () => {
    const p = paint(valley, { x: 200, y: 80, facing: 90 });
    const oak = p.marks.find((m) => m.kind === 'oak')!;
    expect(oak.x).toBeLessThan(CANVAS.w / 2);
  });

  it('scores by distance', () => {
    expect(score(0)).toBe(FULL);
    expect(score(EXACT)).toBe(FULL);
    expect(score(60)).toBeLessThan(score(40));
    expect(score(LOST)).toBe(0);
    expect(score(0, true)).toBe(FULL - HINT);
    expect(score(LOST, true)).toBe(0);
  });

  it('refuses text that is no painting', () => {
    expect(() => unpack('hello')).toThrow();
    expect(() => unpack('0.0.0.0.0')).toThrow();
  });
});

describe('the stored paintings', () => {
  for (const level of LEVELS)
    it(`keeps every ${level} painting readable`, () => {
      const all = bank(level);
      expect(all.length).toBe(level === 'medium' ? 400 : 200);
      for (const p of all) {
        expect(pack(unpack(pack(p)))).toBe(pack(p));
        const { marks } = p.valley;
        expect(marks.length).toBeGreaterThanOrEqual(6);
        expect(marks.length).toBeLessThanOrEqual(8);
        const kinds = new Set(marks.map((m) => m.kind)).size;
        expect(kinds < marks.length).toBe(level === 'hard');
        if (level === 'easy') expect(Math.abs(p.stand.facing - 270)).toBeLessThanOrEqual(15);
        expect(standable(p.valley, p.stand.x, p.stand.y)).toBe(true);
        expect(p.spots).toHaveLength(5);
        expect(p.spots).toContainEqual([p.stand.x, p.stand.y]);
        const seen = paint(p.valley, p.stand).marks;
        expect(seen.length).toBeGreaterThanOrEqual(3);
        seen.forEach((a, i) => {
          for (const b of seen.slice(i + 1)) expect(overlap(a, b)).toBeLessThan(0.5);
        });
      }
    });

  it('lets a solver find the painter from the painting alone', () => {
    for (const level of LEVELS)
      for (const p of bank(level).filter((_, i) => i % 40 === 0))
        for (const q of [p, mirrored(p)])
          expect(apart(locate(q.valley, paint(q.valley, q.stand)), q.stand)).toBeLessThan(EXACT);
  });

  it('opens every day easy and repeats nothing for months', () => {
    const seen = new Set<string>();
    const files = gameData();
    for (let i = 0; i < 150; i++) {
      const day = `2027-0${1 + Math.floor(i / 28)}-${String(1 + (i % 28)).padStart(2, '0')}`;
      const list = todays(day);
      expect(list).toHaveLength(ROUNDS);
      expect(list[0].level).toBe('easy');
      for (const o of list) {
        expect(files[`${o.level}/${Math.floor(o.index / PER_FILE)}`]).toBeDefined();
        seen.add(`${o.level}${o.index}`);
      }
    }
    expect(seen.size).toBe(150 * ROUNDS);
  });
});

describe('a game', () => {
  const spot = (m: TestMatch<typeof game>, i: number): [number, number] => {
    const s = m.state.rounds[i].puzzle.stand;
    return [s.x, s.y];
  };

  it('hides the answer until the guess', async () => {
    const m = await play(game, { day: '2027-01-02', daily: true });
    const v = await m.view(0);
    expect(v.now.done).toBeUndefined();
    expect(v.now.spots).toBe(null);
    expect(v.now.facing).toBe(m.state.rounds[0].puzzle.stand.facing);
    expect(await m.refused(['next'])).toMatch(/guess first/);
    expect(await m.refused(['guess', [-5, 20]])).toMatch(/on the map/);
    expect(await m.refused(['guess', 'here'] as any)).toMatch(/on the map/);
    await m.move(['guess', spot(m, 0)]);
    expect((await m.view(0)).now.done?.points).toBe(FULL);
    expect(await m.refused(['guess', spot(m, 0)])).toMatch(/already/);
    await m.move(['next']);
    expect((await m.view(0)).now.facing).toBe(null);
  });

  it('offers five spots for a hint and charges for it', async () => {
    const m = await play(game);
    await m.move(['hint']);
    expect(await m.refused(['hint'])).toMatch(/already/);
    expect((await m.view(0)).now.spots).toHaveLength(5);
    expect(await m.refused(['guess', [1, 1]])).toMatch(/marked/);
    await m.move(['guess', spot(m, 0)]);
    expect(m.state.done[0].points).toBe(FULL - HINT);
    await m.move(['next']);
    expect((await m.view(0)).now.spots).toBe(null);
  });

  it('adds up three paintings for the daily board', async () => {
    const m = await play(game, { day: '2027-01-03', daily: true });
    for (let i = 0; i < ROUNDS; i++) {
      if (i) await m.move(['next']);
      await m.move(['guess', spot(m, i)]);
    }
    expect(m.result?.label).toBe('300 of 300 (100 · 100 · 100)');
    expect((await m.entries())[0]).toMatchObject({ value: 300 });
  });

  it('plays uploaded paintings', async () => {
    const list = gameData<string[]>()['easy/0'].slice(0, 3);
    const m = await play(game, { content: list, daily: true });
    expect(pack(m.state.rounds[2].puzzle)).toBe(list[2]);
    expect(m.state.rounds.map((r) => r.guided)).toEqual([true, false, false]);
  });

  it('finishes with bots at every difficulty', async () => {
    for (const level of ['mixed', ...LEVELS]) {
      const m = await play(game, { daily: false, settings: { level } });
      await m.autoplay('hard');
      expect(m.result).toBeTruthy();
    }
  });
});
