import { describe, expect, it } from 'vitest';
import { type PlayingCard, parseCards } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from './game';
import { kindOf, LENGTH, PACK, start, trial, value } from './rules';

const one = (c: string) => parseCards(c)[0];

/** A crossing with chosen lanes. Earlier cards fill the trail so the count adds up. */
async function at(
  lanes: string[],
  o: { stock?: string; water?: number; last?: string; cask?: string; daily?: boolean } = {},
) {
  const m = await play(game, { daily: !!o.daily });
  const s = m.state;
  s.lanes = [0, 1, 2].map((i) => parseCards(lanes[i] ?? ''));
  s.stock = parseCards(o.stock ?? '');
  s.water = o.water ?? 20;
  s.last = o.last ? one(o.last) : null;
  s.cask = o.cask ? one(o.cask) : null;
  const ahead: PlayingCard[] = [...s.lanes.flat(), ...s.stock];
  s.trail = PACK.filter((c) => !ahead.includes(c) && c !== s.last);
  if (s.last) s.trail.push(s.last);
  return m;
}

describe('long crossing', () => {
  it('deals three lanes of two and hides the rest', async () => {
    const m = await play(game, { daily: false });
    expect(LENGTH).toBe(32);
    expect(PACK.filter((c) => kindOf(c) === 'dune')).toHaveLength(18);
    expect(m.state.water).toBe(20);
    expect(m.state.lanes.map((l) => l.length)).toEqual([2, 2, 2]);
    const v = await m.view(0);
    expect(v.left).toBe(26);
    expect(JSON.stringify(v)).not.toContain(`"${m.state.stock[0]}"`);
  });

  it('keeps the daily crossing at 20 water', async () => {
    const settings = { level: 'harsh' };
    expect((await play(game, { daily: false, settings })).state.water).toBe(16);
    expect((await play(game, { daily: true, settings })).state.water).toBe(20);
  });

  it('pays for dunes and refills the lane', async () => {
    const m = await at(['7H 3S', '4D'], { stock: '5C' });
    await m.move(['take', 0]);
    expect(m.state.water).toBe(13);
    expect(m.state.lanes[0]).toEqual(['3S', '5C']);
  });

  it('pays only the difference in stride', async () => {
    const m = await at(['6H 9H', '4H 4D', '2S 5D']);
    await m.move(['take', 0]);
    await m.move(['take', 0]);
    expect(m.state.water).toBe(11);
    await m.move(['take', 1]);
    expect(m.state.water).toBe(6);
    await m.move(['take', 2]);
    expect(m.state.water).toBe(8);
    await m.move(['take', 1]);
    expect(m.state.water).toBe(4);
  });

  it('loses stride at a stop', async () => {
    const m = await at(['5H'], { last: '3S', stock: '2C' });
    await m.move(['take', 0]);
    expect(m.state.water).toBe(15);
  });

  it('fills up to the starting water', async () => {
    const m = await at(['8S 2H'], { water: 15 });
    await m.move(['take', 0]);
    expect(m.state.water).toBe(20);
  });

  it('carries the larger cask and empties it on a dune', async () => {
    const m = await at(['5C 3C', '7C 9H', '4D 2S']);
    await m.move(['take', 0]);
    await m.move(['take', 0]);
    expect(m.state.cask).toBe('5C');
    await m.move(['take', 1]);
    expect(m.state.cask).toBe('7C');
    await m.move(['pour', 1]);
    expect(m.state.water).toBe(18);
    expect(m.state.cask).toBeNull();
    expect(m.state.last).toBe('9H');
  });

  it('refuses bad moves', async () => {
    const m = await at(['5H 3S', '4D'], { cask: '6C' });
    expect(await m.refused(['take', 3])).toMatch(/three lanes/);
    expect(await m.refused(['take', 'a'])).toMatch(/three lanes/);
    expect(await m.refused(['take', 2])).toMatch(/empty/);
    await m.move(['take', 0]);
    expect(await m.refused(['pour', 0])).toMatch(/only helps/);
    await m.move(['pour', 1]);
    expect(m.state.water).toBe(15);
    expect(await m.refused(['pour', 0])).toMatch(/no cask/);
  });

  it('undoes in practice only', async () => {
    const m = await play(game, { daily: false });
    const before = JSON.stringify(m.state);
    expect(await m.refused(['undo'])).toMatch(/Nothing/);
    await m.move(['take', 1]);
    expect((await m.view(0)).undo).toBe(true);
    await m.move(['undo']);
    expect(JSON.stringify(m.state)).toBe(before);

    const d = await play(game, { daily: true });
    await d.move(['take', 0]);
    expect((await d.view(0)).undo).toBe(false);
    expect(await d.refused(['undo'])).toMatch(/no going back/);
  });

  it('scores the water left', async () => {
    const m = await at(['4H'], { water: 11, daily: true });
    await m.move(['take', 0]);
    expect(m.result).toEqual({ winners: [0], label: 'Crossed with 7 water' });
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 7, tiebreak: 32 }]);
  });

  it('ends when the water runs out and ranks by distance', async () => {
    const m = await at(['5H 3S'], { water: 5, daily: true });
    await m.move(['take', 0]);
    expect(m.result).toEqual({ winners: [], label: 'Ran dry after 30 of 32 cards' });
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 0, tiebreak: 30 }]);
  });

  it('saves itself with the cask and chains dunes', async () => {
    const m = await at(['TH 8H'], { water: 8, cask: '8C' });
    expect((await m.bot())![0]).toBe('pour');
    const n = await at(['9H 3S', '7H 2C', '8D'], { last: '8H', water: 12 });
    expect((await n.bot())![1]).not.toBe(2);
  });

  it('deals crossings that can be made', () => {
    const r = chance('ab'.repeat(32));
    for (let i = 0; i < 3; i++) {
      const s = start(20, true, r);
      expect(trial(s.dealt, 20, 2)).toBeGreaterThan(0);
      expect(value(s.dealt[0])).toBeGreaterThan(1);
    }
  });

  it('plays a whole crossing', async () => {
    const m = await play(game, { daily: true });
    await m.autoplay('hard');
    expect(m.result).not.toBeNull();
  });
});
