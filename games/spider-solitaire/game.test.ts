import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, puzzles } from './game';
import {
  apply,
  deal,
  distinctDays,
  forDay,
  type Kind,
  planned,
  runOf,
  STOCK,
  type State,
  type Step,
  seeded,
  start,
  unpack,
  won,
} from './rules';

const c = (t: string) => 'sh'.indexOf(t[1]) * 13 + 'A23456789TJQK'.indexOf(t[0]);
const cs = (t: string) => (t ? t.split(' ').map(c) : []);
const go = (from: number, to: number, n = 1): ['play', Step] => ['play', [from, to, n]];
/** King down to two in spades. */
const HIGH = Array.from({ length: 12 }, (_, i) => 12 - i);
const ten = <T>(l: T[], fill: () => T) => Array.from({ length: 10 }, (_, i) => l[i] ?? fill());

async function at(l: (string | number[])[], o: Partial<State> = {}, daily = false) {
  const m = await play(game, { daily });
  Object.assign(m.state, {
    kind: 'short2',
    cols: ten(
      l.map((x) => (typeof x === 'string' ? cs(x) : x.slice())),
      () => cs('Ks'),
    ),
    down: ten<number>([], () => 0),
    home: [],
    stock: [],
    plan: '',
    ...o,
  });
  return m;
}

describe('spider solitaire', () => {
  it('deals ten columns and hides face-down cards', async () => {
    const m = await play(game, { daily: false, settings: { size: 'full', suits: '2' } });
    expect(m.state.cols.map((x) => x.length)).toEqual([6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
    expect(m.state.deal.filter((x) => x >= 13)).toHaveLength(52);
    const v = await m.view(0);
    expect(v.deals).toBe(5);
    expect(v.cols[0].slice(0, 5)).toEqual([-1, -1, -1, -1, -1]);
    expect('plan' in v).toBe(false);

    const d = await play(game, { daily: true });
    expect(d.state.deal).toHaveLength(52);
    expect((await d.view(0)).deals).toBe(2);
  });

  it('rotates through short deals for the daily game', () => {
    expect(seeded('abc', 'short1').every((x) => x < 13)).toBe(true);
    expect(distinctDays(puzzles)).toBeGreaterThan(365);
    expect(forDay(puzzles, '2027-01-04')[0]).toBe('short1');
    expect(forDay(puzzles, '2027-01-09')[0]).toBe('short2');
  });

  it('builds down in any suit but moves only runs of one suit', async () => {
    expect(runOf(cs('9h 8s 7s'))).toBe(2);
    const m = await at(['2h 8s 7s', '9h', '3s'], { down: ten([1], () => 0) });
    expect(await m.refused(go(0, 2, 2))).toMatch(/one rank/);
    expect(await m.refused(go(0, 1, 3))).toMatch(/one suit/);
    expect(await m.refused(go(0, 11))).toMatch(/can't go/);
    expect(await m.refused(['play', null])).toMatch(/can't go/);
    await m.move(go(0, 1, 2));
    expect(m.state.cols[1]).toEqual(cs('9h 8s 7s'));
    expect(m.state.down[0]).toBe(0);
    await m.move(['undo']);
    expect(m.state.cols[0]).toEqual(cs('2h 8s 7s'));
    expect(m.state.down[0]).toBe(1);
  });

  it('clears a finished run and brings it back on undo', async () => {
    const m = await at([[c('5h'), ...HIGH], 'As'], { down: ten([1], () => 0) });
    await m.move(go(1, 0));
    expect(m.state.home).toEqual([0]);
    expect(m.state.cols[0]).toEqual(cs('5h'));
    expect(m.state.down[0]).toBe(0);
    await m.move(['undo']);
    expect(m.state.home).toEqual([]);
    expect(m.state.cols[0]).toEqual([c('5h'), ...HIGH]);
    expect(m.state.down[0]).toBe(1);
  });

  it('deals a row onto every column and undoes it', async () => {
    const stock = ten([c('As')], () => c('4h')).reverse();
    const m = await at([HIGH, ''], { stock: stock.slice() });
    await m.move(['deal']);
    expect(m.state.home).toEqual([0]);
    expect(m.state.cols[1]).toEqual(cs('4h'));
    expect(await m.refused(['deal'])).toMatch(/empty/);
    await m.move(['undo']);
    expect(m.state.stock).toEqual(stock);
    expect(m.state.cols[0]).toEqual(HIGH);
  });

  it('follows the stored way through each kind of deal', () => {
    for (const kind of ['short1', 'short2', 'full1'] as Kind[]) {
      const [d, plan] = unpack(puzzles[kind][0], kind);
      const s = start(d, kind, false, plan);
      for (let m = planned(s); m; m = planned(s)) {
        if (m[0] === STOCK) deal(s);
        else {
          // Once the stock is gone, any empty column will do.
          const other = s.cols.map((x) => x.length).lastIndexOf(0);
          apply(s, s.stock.length || s.cols[m[1]].length ? m : [m[0], other, m[2]]);
        }
      }
      expect(won(s)).toBe(true);
    }
  });

  it('gives hints on and off the stored way', async () => {
    const m = await play(game, { daily: false });
    await m.move(['hint']);
    expect(m.state.hints).toBe(1);
    const h = m.state.hint!;
    await m.move(h[0] === STOCK ? ['deal'] : ['play', h]);
    expect(m.state.at).toBe(1);
    await m.move(['undo']);
    expect(m.state.at).toBe(0);
    await m.move(['deal']);
    await m.move(['restart']);
    expect(m.state.past).toEqual([]);

    const o = await at(['2s 6s', '7s'], { down: ten([1], () => 0) });
    await o.move(['hint']);
    expect(o.state.hint).toEqual([0, 1, 1]);
    await o.move(go(0, 1));
    expect((await o.view(0)).stuck).toBe(true);
    expect(await o.bot()).toEqual(['quit']);
    await o.move(['quit']);
    expect(o.result).toEqual({ winners: [], label: 'Finished 0 of 4 runs' });
  });

  it('wins with the last run', async () => {
    const m = await at([HIGH, 'As', '', '', '', '', '', '', '', ''], { home: [0, 1, 1] }, true);
    await m.move(go(1, 0));
    expect(m.result).toEqual({ winners: [0], label: 'Won in 1 move' });
    expect(await m.entries()).toHaveLength(1);
  });
});
