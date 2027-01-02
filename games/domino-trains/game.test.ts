import { describe, expect, it } from 'vitest';
import { type Domino, dominoSet } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { endOf, replay } from './rules';

const list = (t: string) => (t ? (t.split(' ') as Domino[]) : []);
const lay = (tile: Domino, train = 0): ['lay', any] => ['lay', { tile, train }];

/** A position on the double 9 hub with seat 0 to move. */
async function at(hands: string[], on: string[] = [], yard = '00') {
  const m = await play(game, { seats: hands.length });
  m.state.hands = hands.map(list);
  m.state.yard = list(yard);
  m.state.trains.forEach((t, i) => {
    t.tiles = list(on[i] ?? '');
  });
  m.state.turn = 0;
  m.match.turn = [0];
  return m;
}

describe('domino trains', () => {
  it('deals from a double nine set around the double nine', async () => {
    const two = await play(game);
    expect(two.state.hub).toBe(9);
    expect(two.state.hands.map((h) => h.length)).toEqual([10, 10]);
    expect(two.state.trains).toHaveLength(3);
    expect(new Set(['99', ...two.state.hands.flat(), ...two.state.yard]).size).toBe(33);
    const six = await play(game, { seats: 6 });
    const all = ['99', ...six.state.hands.flat(), ...six.state.yard].sort();
    expect(all).toEqual(dominoSet(undefined, 9));
    expect(six.state.hands.every((h) => h.length === 8)).toBe(true);
    expect(six.state.yard).toHaveLength(6);
  });

  it('hides other hands and the draw pile', async () => {
    const m = await play(game);
    const v = await m.view(0);
    expect(v.tiles).toEqual(m.state.hands[0]);
    expect(v.yard).toBe(12);
    const text = JSON.stringify(v);
    for (const d of [...m.state.hands[1], ...m.state.yard]) expect(text).not.toContain(`"${d}"`);
    expect((await m.view(null)).tiles).toEqual([]);
  });

  it('builds on your own train and the shared one', async () => {
    const m = await at(['49 12', '39 58 11']);
    await m.move(lay('49'));
    expect(m.state.trains[0].tiles).toEqual(['94']);
    expect(endOf(m.state, 0)).toBe(4);
    expect(m.turn).toEqual([1]);
    await m.move(lay('39', 2));
    expect(endOf(m.state, 2)).toBe(3);
  });

  it('refuses bad moves', async () => {
    const m = await at(['49 12', '39 58']);
    expect(await m.refused(['lay', null])).toMatch(/hand/);
    expect(await m.refused(lay('39'))).toMatch(/hand/);
    expect(await m.refused(lay('49', 1))).toMatch(/closed/);
    expect(await m.refused(lay('49', 7))).toMatch(/Pick/);
    expect(await m.refused(['lay', { tile: '49', train: '0' }])).toMatch(/Pick/);
    expect(await m.refused(lay('12'))).toMatch(/needs a 9/);
    expect(await m.refused(['draw'])).toMatch(/fits/);
    expect(await m.refused(['pass'])).toMatch(/fits/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
  });

  it('gives another turn after a double', async () => {
    const m = await at(['44 45 12', '39 58'], ['94']);
    await m.move(lay('44'));
    expect(m.turn).toEqual([0]);
    await m.move(lay('45'));
    expect(m.turn).toEqual([1]);
  });

  it('lets you play the domino you drew', async () => {
    const m = await at(['12', '39 58'], [], '29 00');
    expect(await m.refused(['pass'])).toMatch(/Draw/);
    await m.move(['draw']);
    expect(m.turn).toEqual([0]);
    expect(m.state.trains[0].open).toBe(false);
    expect((await m.view(0)).drawn).toBe('29');
    expect((await m.view(1)).drawn).toBe(null);
    await m.move(lay('29'));
    expect(m.turn).toEqual([1]);
  });

  it('opens a stuck train until its owner builds on it', async () => {
    const m = await at(['12 55', '59 39 78'], [], '00 11');
    await m.move(['draw']);
    expect(m.state.hands[0]).toHaveLength(3);
    expect(m.state.lacks[0]).toEqual([9]);
    expect(m.state.trains[0].open).toBe(true);
    expect(m.turn).toEqual([1]);
    await m.move(lay('59', 0));
    expect(m.state.trains[0].open).toBe(true);
    expect(replay(m.state.events, 2, 9, 2)).toEqual(m.state.trains);
    await m.move(lay('55', 0));
    expect(m.state.trains[0].open).toBe(false);
    expect(replay(m.state.events, 3, 9, 2)).toEqual(m.state.trains);
  });

  it('counts leftover pips and moves to the next hub', async () => {
    const m = await at(['49', '39 58']);
    m.state.first = 0;
    await m.move(lay('49'));
    expect(m.state.over).toMatchObject({ out: 0, added: [0, 25] });
    expect(m.state.scores).toEqual([0, 25]);
    expect(m.turn).toEqual([0, 1]);
    await m.move(['next'], 0);
    await m.move(['next'], 1);
    expect(m.state.round).toBe(1);
    expect(m.state.hub).toBe(8);
    expect(m.turn).toEqual([1]);
  });

  it('waits for trains to open before calling a round blocked', async () => {
    const m = await at(['56 12', '45 77'], ['', '94'], '');
    await m.move(['pass']);
    await m.move(lay('45', 1));
    // Only seat 0 holds a 5, and that train is still closed.
    expect(m.state.over).toBe(null);
    await m.move(['pass']);
    await m.move(['pass']);
    expect(m.state.trains[1].open).toBe(true);
    await m.move(lay('56', 1));
    expect(m.state.over).toMatchObject({ out: null, added: [3, 14] });
  });

  it('ends a blocked round', async () => {
    const m = await at(['49 11', '23'], [], '');
    await m.move(lay('49'));
    expect(m.state.over).toMatchObject({ out: null, added: [2, 5] });
  });

  it('gives the match to the fewest pips', async () => {
    const m = await at(['49', '39']);
    m.state.round = 2;
    m.state.scores = [20, 0];
    await m.move(lay('49'));
    expect(m.result).toEqual({ winners: [1] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 1, value: 1 }]);
  });

  it('keeps a long chain going', async () => {
    const m = await at(['19 49 44 45 56 67 78', '39 58']);
    const move = await m.bot(0, 'hard');
    expect(move).toEqual(lay('49', 0));
  });

  it('finishes a round', async () => {
    const m = await play(game, { seats: 3, settings: { rounds: '1' } });
    await m.autoplay('easy');
    expect(m.result).not.toBeNull();
  });
});
