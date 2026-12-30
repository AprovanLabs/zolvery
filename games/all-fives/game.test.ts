import { describe, expect, it } from 'vitest';
import { type Domino, type DominoEnd, dominoSet, isDouble, linePlays } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { count, points, toFive } from './rules';

const list = (t: string) => (t ? (t.split(' ') as Domino[]) : []);
const line = (t: string) => ({ tiles: list(t), start: 0 });
const lay = (tile: Domino, end: DominoEnd = 'right'): ['lay', any] => ['lay', { tile, end }];

async function at(a: string, b: string, on = '', yard = '00') {
  const m = await play(game);
  m.state.hands = [list(a), list(b)];
  m.state.line = line(on);
  m.state.yard = list(yard);
  m.state.turn = 0;
  m.match.turn = [0];
  return m;
}

describe('all fives', () => {
  it('deals seven each, or five each to four players', async () => {
    const two = await play(game);
    expect(two.state.hands.map((h) => h.length)).toEqual([7, 7]);
    expect(two.state.yard).toHaveLength(14);
    const four = await play(game, { seats: 4 });
    expect(four.state.hands.map((h) => h.length)).toEqual([5, 5, 5, 5]);
    const all = [...four.state.hands.flat(), ...four.state.yard].sort();
    expect(all).toEqual(dominoSet().sort());
  });

  it('lets the highest double start', async () => {
    const m = await play(game);
    const doubles = m.state.hands.flat().filter(isDouble).sort();
    expect(m.state.hands[m.turn[0]]).toContain(doubles[doubles.length - 1]);
  });

  it('hides other hands and the boneyard', async () => {
    const m = await play(game);
    const v = await m.view(0);
    expect(v.tiles).toEqual(m.state.hands[0]);
    expect(v.yard).toBe(14);
    const text = JSON.stringify(v);
    for (const d of [...m.state.hands[1], ...m.state.yard]) expect(text).not.toContain(`"${d}"`);
    expect((await m.view(null)).tiles).toEqual([]);
  });

  it('counts the open ends, with doubles in full', () => {
    expect(count(line('46'))).toBe(10);
    expect(count(line('55'))).toBe(10);
    expect(count(line('55 51'))).toBe(11);
    expect(count(line('44 46 66'))).toBe(20);
    expect(points(line('44 46 66'))).toBe(20);
    expect(points(line('00'))).toBe(0);
    expect(points(line('34'))).toBe(0);
    expect([toFive(27), toFive(28), toFive(2)]).toEqual([25, 30, 0]);
  });

  it('scores multiples of five as they are made', async () => {
    const m = await at('46 11', '66 22');
    await m.move(lay('46'));
    expect(m.state.scores).toEqual([10, 0]);
    await m.move(lay('66'));
    expect(m.state.scores).toEqual([10, 0]);
    expect(m.turn).toEqual([0]);
  });

  it('refuses bad moves', async () => {
    const m = await at('46 11', '66 22', '23');
    expect(await m.refused(['lay', null])).toMatch(/hand/);
    expect(await m.refused(lay('66'))).toMatch(/hand/);
    expect(await m.refused(lay('46'))).toMatch(/fit there/);
    expect(await m.refused(['lay', { tile: '46', end: 'up' }])).toMatch(/end/);
    expect(await m.refused(['pass'])).toMatch(/Draw/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
    const n = await at('34', '66', '23');
    expect(await n.refused(['draw'])).toMatch(/fits/);
    expect(await n.refused(['pass'])).toMatch(/fits/);
  });

  it('draws until a domino fits', async () => {
    const m = await at('46', '66 22', '23', '55 13 00');
    await m.move(['draw']);
    expect(m.state.hands[0].sort()).toEqual(['13', '46', '55']);
    expect(m.state.lacks[0]).toEqual([2, 3]);
    expect(m.turn).toEqual([0]);
    expect((await m.view(0)).drawn).toEqual(['55', '13']);
    expect((await m.view(1)).drawn).toEqual([]);
  });

  it('passes when the boneyard runs dry', async () => {
    const m = await at('46', '36 22', '23', '55');
    await m.move(['draw']);
    expect(m.turn).toEqual([1]);
    const n = await at('46', '36 22', '23', '');
    await n.move(['pass']);
    expect(n.turn).toEqual([1]);
  });

  it('pays the player who goes out', async () => {
    const m = await at('34', '66 56 04', '23');
    await m.move(lay('34'));
    expect(m.state.over).toMatchObject({ winner: 0, blocked: false, bonus: 25 });
    expect(m.state.scores).toEqual([25, 0]);
    expect(m.turn).toEqual([0, 1]);
    await m.move(['next'], 0);
    await m.move(['next'], 1);
    expect(m.state.round).toBe(1);
    expect(m.turn).toEqual([0]);
    expect(m.state.line.tiles).toEqual([]);
  });

  it('gives a blocked round to the lightest hand', async () => {
    const m = await at('34 11', '66 56', '23', '');
    await m.move(lay('34'));
    expect(m.state.over).toMatchObject({ winner: 0, blocked: true, bonus: 20 });
    const n = await at('34 15', '06', '23', '');
    await n.move(lay('34'));
    expect(n.state.over).toMatchObject({ winner: null, bonus: 0 });
  });

  it('ends as soon as someone reaches the target', async () => {
    const m = await at('46 11', '66 22');
    m.state.scores = [90, 0];
    await m.move(lay('46'));
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('takes an easy twenty', async () => {
    const m = await at('66 12 13', '25 33', '44 46');
    expect(await m.bot(0, 'hard')).toEqual(lay('66'));
    expect(await m.bot(0, 'medium')).toEqual(lay('66'));
  });

  it('finishes matches', async () => {
    for (const seats of [2, 3, 4]) {
      const m = await play(game, { seats, settings: { length: '50' } });
      expect(linePlays(m.state.line, m.state.hands[m.turn[0]]).length).toBeGreaterThan(0);
      await m.autoplay('medium');
      expect(m.result).not.toBeNull();
    }
  });
});
