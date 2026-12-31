import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { eager, finish, plan, quick, steady } from './bot';
import { ITEMS, indexOf, KIND, describe as words } from './cards';
import { game, shelves } from './game';
import {
  after,
  copy,
  MOST,
  open,
  order,
  over,
  PASS,
  readDay,
  see,
  start,
  step,
  TURNS,
  tally,
  writeDay,
  yieldOf,
} from './rules';

const SHELF = 'whisk,mixer,runner,loaf,cake 42 100';
const ids = (...names: string[]) => names.map(indexOf);
const gives = (hand: string[], owned: string[] = []) => {
  const { coins, points } = yieldOf(ids(...hand), tally(ids(...hand, ...owned)));
  return [coins, points];
};

describe('oven hours', () => {
  it('opens with four tips and four coins', async () => {
    const m = await play(game, { content: SHELF });
    expect(m.state.own).toHaveLength(6);
    expect(m.state.hand).toHaveLength(4);
    expect(m.state.coins).toBe(4);
    expect(m.state.score).toBe(0);
  });

  it('puts a purchase on top of the deck', async () => {
    const m = await play(game, { content: SHELF });
    await m.move(['buy', 3]);
    expect(m.state.own[m.state.hand[0]]).toBe(indexOf('loaf'));
    expect(m.state.score).toBe(3);
    expect(m.state.coins).toBe(3);
    expect(m.state.earned[3]).toBe(3);
  });

  it('keeps at most two unspent coins', async () => {
    const m = await play(game, { content: SHELF });
    await m.move(['buy', 0]);
    expect(m.state.kept).toBe(1);
    expect(m.state.coins).toBe(6);
    await m.move(['pass']);
    expect(m.state.kept).toBe(2);
  });

  it('refuses cards out of reach or off the shelf', async () => {
    const m = await play(game, { content: SHELF });
    expect(await m.refused(['buy', 4])).toMatch(/Cake costs 8/);
    expect(await m.refused(['buy', 5])).toMatch(/on the shelf/);
    expect(await m.refused(['buy', -1])).toMatch(/on the shelf/);
    expect(await m.refused(['buy', 'a'])).toMatch(/on the shelf/);
    expect(() => readDay('whisk,mixer 1')).toThrow(/five different/);
    expect(() => readDay('tip,mixer,runner,loaf,cake 1')).toThrow(/five different/);
    expect(() => readDay('whisk,mixer,runner,loaf,cake x')).toThrow(/shuffle/);
  });

  it('draws more with helpers, up to eight', () => {
    const b = open(ids('whisk', 'chef', 'runner', 'loaf', 'cake'), 7);
    b.coins = 50;
    step(b, 2);
    expect(b.hand).toHaveLength(6);
    for (let i = 0; i < 6; i++) {
      b.coins = 50;
      step(b, 1);
      expect(b.hand.length).toBeLessThanOrEqual(MOST);
    }
    expect(b.hand).toHaveLength(MOST);
  });

  it('never loses a card in a reshuffle', () => {
    const b = open(ids('whisk', 'mixer', 'runner', 'loaf', 'cake'), 9);
    while (!over(b)) {
      b.coins = 20;
      step(b, b.turn % 5);
      const all = [...b.hand, ...b.deck, ...b.used].sort((x, y) => x - y);
      expect(all).toEqual(b.own.map((_, i) => i));
    }
    expect(b.shuffles).toBeGreaterThan(2);
  });

  it('spreads each kind through the deck', () => {
    const own = ids(...Array(6).fill('tip'), ...Array(6).fill('loaf'));
    for (let seed = 1; seed < 20; seed++) {
      const o = order(own, seed, 1);
      for (let i = 0; i < 12; i += 4)
        expect(o.slice(i, i + 4).filter((c) => KIND[own[c]] === 3)).toHaveLength(2);
    }
  });

  it('pays bonuses for cards drawn together', () => {
    expect(gives(['pretzel', 'whisk', 'mixer', 'tip'])).toEqual([7, 9]);
    expect(gives(['muffin', 'muffin', 'loaf'])).toEqual([0, 15]);
    expect(gives(['kettle', 'tip'])).toEqual([4, 0]);
    expect(gives(['kettle', 'loaf'])).toEqual([1, 3]);
    expect(gives(['ladle', 'whisk'])).toEqual([6, 0]);
    expect(gives(['torch', 'loaf', 'pie'])).toEqual([2, 16]);
    expect(gives(['waffle', 'mixer', 'whisk'])).toEqual([6, 6]);
    expect(gives(['eclair', 'runner'])).toEqual([0, 5]);
    expect(gives(['strudel', 'tip', 'tip', 'tip', 'tip', 'tip'])).toEqual([5, 8]);
    expect(gives(['strudel', 'tip'])).toEqual([1, 4]);
  });

  it('pays bonuses for cards owned', () => {
    expect(gives(['tart'], ['whisk', 'oven', 'tip'])).toEqual([0, 7]);
    expect(gives(['bagel'], ['bagel'])).toEqual([0, 5]);
    expect(gives(['tray'], ['loaf', 'loaf', 'pie'])).toEqual([3, 0]);
    expect(gives(['bun'], Array(7).fill('tip'))).toEqual([0, 3]);
  });

  it('bakes a soufflé once', () => {
    const b = open(ids('whisk', 'mixer', 'runner', 'loaf', 'souffle'), 3);
    b.coins = 7;
    step(b, 4);
    expect(b.score).toBe(16);
    while (!over(b)) step(b, PASS);
    expect(b.score).toBe(16);
    expect(tally(b.own).total).toBe(6);
  });

  it('describes every card', () => {
    for (const it of ITEMS) {
      expect(words(it).length).toBeGreaterThan(0);
      expect(!!it.brief).toBe(!!(it.bonus || it.glaze || it.once));
      expect(!!it.about).toBe(!!it.brief);
    }
  });

  it('shows next turn truly and hides later shuffles', () => {
    const s = start(readDay('whisk,chef,runner,loaf,cake 42 100'), false);
    while (!over(s)) {
      s.coins = 20;
      const v = see(s);
      expect(v.seed).not.toBe(s.seed);
      for (let p = PASS; p < 5; p++) {
        const real = after(s, p);
        const shown = after(v, p);
        expect(shown.hand).toEqual(real.hand);
        expect(shown.score).toBe(real.score);
      }
      step(s, s.turn % 5);
    }
  });

  it('undoes in practice only', async () => {
    const m = await play(game, { daily: false });
    const before = JSON.stringify(m.state);
    expect(await m.refused(['undo'])).toMatch(/Nothing/);
    await m.move(['buy', 0]);
    expect((await m.view(0)).undo).toBe(true);
    await m.move(['undo']);
    expect(JSON.stringify(m.state)).toBe(before);
    const d = await play(game, { content: SHELF, daily: true });
    await d.move(['pass']);
    expect((await d.view(0)).undo).toBe(false);
    expect(await d.refused(['undo'])).toMatch(/no going back/);
  });

  it('closes after 14 turns and ranks the daily score', async () => {
    const m = await play(game, { content: SHELF, daily: true });
    await m.move(['buy', 3]);
    for (let t = 2; t < TURNS; t++) {
      expect(m.result).toBeNull();
      await m.move(['pass']);
    }
    expect(m.result).toEqual({ winners: [0], label: `Baked ${m.state.score} points` });
    expect(await m.entries()).toMatchObject([{ board: 'today', value: m.state.score }]);
  });

  it('shares one shelf a day', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(writeDay(a.state)).toBe(writeDay(b.state));
    expect(writeDay(c.state)).not.toBe(writeDay(a.state));
  });

  it('keeps a varied bank of shelves', () => {
    expect(shelves.count('medium')).toBeGreaterThanOrEqual(365);
    const seen = new Set<number>();
    for (const level of ['easy', 'medium', 'hard'] as const)
      for (let i = 0; i < shelves.count(level); i++) {
        const d = readDay(shelves.get(level, i));
        expect(ITEMS[d.shelf[0]].cost).toBeLessThanOrEqual(4);
        expect(d.shelf.some((c) => KIND[c] === 3 && ITEMS[c].cost >= 6)).toBe(true);
        for (const c of d.shelf) seen.add(c);
      }
    expect(seen.size).toBe(ITEMS.length - 1);
  });

  it('rewards weighing the turns left', () => {
    let naive = 0;
    let fixed = 0;
    let careful = 0;
    for (let i = 0; i < 400; i += 40) {
      const d = readDay(shelves.get('medium', i));
      const b = open(d.shelf, d.seed);
      naive += finish(copy(b), eager);
      fixed += finish(copy(b), steady(5));
      careful += finish(copy(b), quick);
    }
    expect(careful).toBeGreaterThan(naive * 1.3);
    expect(careful).toBeGreaterThan(fixed * 1.1);
    const d = readDay(shelves.get('medium', 0));
    const b = open(d.shelf, d.seed);
    const planned = finish(copy(b), (x) => plan(see({ ...x, par: 0, path: null }), 1));
    expect(planned).toBeGreaterThan(finish(copy(b), eager));
  });

  it('lets a bot finish', async () => {
    const m = await play(game, { daily: false });
    await m.autoplay();
    expect(m.state.score).toBeGreaterThan(0);
    expect(m.result?.winners).toEqual([0]);
  });
});
