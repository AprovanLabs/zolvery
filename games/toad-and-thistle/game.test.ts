import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { plan, quick } from './bot';
import { deals, game } from './game';
import {
  after,
  type Deal,
  dealAt,
  dealCount,
  type Garden,
  g,
  NONE,
  offersAt,
  patches,
  problem,
  progress,
  readDeal,
  replay,
  TURNS,
  type Turn,
  tally,
  writeDeal,
} from './garden';

const cells = (text: string) => [...text.replace(/ /g, '')].map((c) => (c === '.' ? NONE : +c));
const garden = (ground: string, life = '................'): Garden => ({
  ground: cells(ground),
  life: cells(life),
});
// Every turn offers pond and toad, thistle and bee, clover and snail.
const DEAL = `0120............ ${'048'.repeat(12)} 60`;

function run(d: Deal, pick: (now: Garden, t: number) => Turn) {
  let now: Garden = { ground: d.start, life: g.fill(NONE) };
  for (let t = 0; t < TURNS; t++) {
    const [k, lay, put] = pick(now, t);
    now = after(now, offersAt(d.deck, t)[k], lay, put);
  }
  return tally(now).total;
}

describe('toad and thistle', () => {
  it('scores the largest patch of each ground from three squares', () => {
    const now = garden('0001 2211 2.01 0.0.');
    expect(patches(now.ground)).toEqual([3, 4, 3]);
    expect(tally(now).ground).toEqual([6, 8, 6]);
    expect(tally(garden('00.1 1.2. ...0 ....')).total).toBe(0);
  });

  it('pleases a toad beside thistle and clover', () => {
    const a = garden('.1.. 20.. .... ....', '.... .0.. .... ....');
    expect(progress(a.ground, a.life, 5)).toBe(3);
    const b = garden('2... .01. .... ....', '.... .0.. .... ....');
    expect(progress(b.ground, b.life, 5)).toBe(2);
  });

  it('pleases three bees in a row or column, gaps allowed', () => {
    const land = '1111 1111 1111 1111';
    expect(tally(garden(land, '11.1 .... .... ....')).life[1]).toBe(15);
    expect(tally(garden(land, '.1.. .... .1.. .1..')).life[1]).toBe(15);
    expect(tally(garden(land, '11.. 1... .... ....')).life[1]).toBe(0);
  });

  it('pleases a group of three snails', () => {
    const land = '2222 2222 2222 2222';
    expect(tally(garden(land, '22.. 2... .... ....')).life[2]).toBe(15);
    expect(tally(garden(land, '22.. ..2. .... ....')).life[2]).toBe(0);
  });

  it('checks where ground and creatures go', () => {
    const now = garden('0...............', '0...............');
    const offers = [0, 3, 4];
    expect(problem(now, offers, [0, 1, 1])).toBe('');
    expect(problem(now, offers, [1, 1, NONE])).toBe('');
    expect(problem(now, offers, [1, 1, 1])).toMatch(/can't live/);
    expect(problem(now, offers, [2, 1, NONE])).toMatch(/home/);
    expect(problem(now, offers, [0, 0, 0])).toMatch(/already/);
    expect(problem(now, offers, [3, 1, 1])).toMatch(/pair/);
    expect(problem(now, offers, 'x')).toMatch(/pair/);
    expect(problem(now, offers, [0, 99, 1])).toMatch(/square/);
  });

  it('hides later pairs and undoes in practice only', async () => {
    const m = await play(game, { daily: false });
    expect((await m.view(0)).deck).toHaveLength(6);
    const now = replay(m.state.start, m.state.deck, []);
    await m.move(['play', quick(now, offersAt(m.state.deck, 0), 0)]);
    expect((await m.view(0)).deck).toHaveLength(9);
    await m.move(['undo']);
    expect(m.state.turns).toHaveLength(0);
    const d = await play(game, { content: DEAL, daily: true });
    await d.move(['play', [0, d.state.start.indexOf(NONE), d.state.start.indexOf(NONE)]]);
    expect(await d.refused(['undo'])).toMatch(/no going back/);
  });

  it('ends after 12 turns and ranks the daily score', async () => {
    const m = await play(game, { content: DEAL, daily: true });
    for (let t = 0; t < TURNS; t++) {
      expect(m.result).toBeNull();
      const now = replay(m.state.start, m.state.deck, m.state.turns);
      await m.move(['play', quick(now, offersAt(m.state.deck, t), t)]);
    }
    const score = tally(replay(m.state.start, m.state.deck, m.state.turns)).total;
    expect(m.result?.label).toBe(`Grew a garden worth ${score} points`);
    expect(await m.entries()).toMatchObject([{ board: 'today', value: score }]);
  });

  it('shares one deal a day', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(writeDeal(a.state)).toBe(writeDeal(b.state));
    expect(writeDeal(c.state)).not.toBe(writeDeal(a.state));
  });

  it('walks through every stored deal', () => {
    const seen = new Set<string>();
    const total = dealCount(deals);
    expect(total).toBeGreaterThanOrEqual(365);
    for (let i = 0; i < total; i++) {
      const text = dealAt(deals, i);
      expect(writeDeal(readDeal(text))).toBe(text);
      seen.add(text);
    }
    expect(seen.size).toBe(total);
    expect(() => readDeal('nope')).toThrow();
  });

  it('rewards planning over grabbing points', () => {
    let greedy = 0;
    let careful = 0;
    for (let i = 0; i < 6; i++) {
      const d = readDeal(deals.get('hard', i));
      greedy += run(d, (now, t) => quick(now, offersAt(d.deck, t), t, false));
      careful += run(d, (now, t) => quick(now, offersAt(d.deck, t), t));
    }
    expect(careful).toBeGreaterThan(greedy * 1.1);
    const d = readDeal(deals.get('easy', 0));
    const now = { ground: d.start, life: g.fill(NONE) };
    expect(problem(now, offersAt(d.deck, 0), plan(now, d.deck, 0, 2, 2, 2)[0])).toBe('');
  });

  it('lets a bot finish', async () => {
    const m = await play(game, { daily: false });
    await m.autoplay();
    expect(m.state.turns).toHaveLength(TURNS);
  });
});
