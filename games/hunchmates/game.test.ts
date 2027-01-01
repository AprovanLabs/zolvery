import { describe, expect, it } from 'vitest';
import type { Point } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from './game';
import { apart, isPlace, KINDS, makeLandscape, shapesFor } from './landscape';
import { bank, FULL, goalFor, placesOf, ROUNDS, scoreOf, totalOf } from './rules';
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
});
