import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { advance, boardOf, finished, latestTurn, type State, start } from './board';
import { game } from './game';

const g = boardOf(3);
const line = (name: string) => g.edges.find((e) => g.edgeName(e) === name)!;
const from = (state: State) =>
  play<typeof game>({ ...game, setup: () => state }, { seats: state.scores.length });

/** Draws every line except those named, in order. */
function except(names: string[], seats = 2) {
  const s = start(3, seats);
  const keep = names.map(line);
  for (const e of g.edges) if (!keep.includes(e)) advance(s, e);
  return s;
}

// A chain of three boxes along the top and one of six below it.
const CHAINS = [
  'a3 left',
  'b3 left',
  'c3 left',
  'c3 right',
  'a2 left',
  'b2 left',
  'c2 left',
  'c1 top',
  'c1 left',
  'b1 left',
  'a1 left',
];

describe('dots and boxes', () => {
  it('starts on an empty board of the chosen size', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(true);
    expect(m.state.boxes).toHaveLength(25);
    expect(m.state.lines).toHaveLength(60);
    const small = await play(game, { seats: 4, settings: { size: '3' } });
    expect(small.state.boxes).toHaveLength(9);
    expect(small.state.scores).toEqual([0, 0, 0, 0]);
  });

  it('passes the turn and refuses bad lines', async () => {
    const m = await play(game, { seats: 3, settings: { size: '3' } });
    expect(await m.refused(['draw', 99])).toMatch(/neighboring/);
    expect(await m.refused(['draw', 'a'])).toMatch(/neighboring/);
    await m.move(['draw', 0]);
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['draw', 0])).toMatch(/already/);
    await m.move(['draw', 1]);
    await m.move(['draw', 2]);
    expect(m.turn).toEqual([0]);
  });

  it('gives another turn for closing a box', async () => {
    const m = await play(game, { settings: { size: '3' } });
    for (const n of ['a3 top', 'a3 left', 'b3 left']) await m.move(['draw', line(n)]);
    await m.move(['draw', line('a2 top')]);
    expect(m.state.boxes[0]).toBe(2);
    expect(m.state.scores).toEqual([0, 1]);
    expect(m.turn).toEqual([1]);
    await m.move(['draw', line('c1 bottom')]);
    expect(m.turn).toEqual([0]);
    expect(latestTurn(m.state).took).toEqual([0]);
  });

  it('closes two boxes with one line', async () => {
    const s = except(['b3 left', 'c1 bottom']);
    const me = s.turn;
    const had = s.scores[me];
    const m = await from(s);
    await m.move(['draw', line('b3 left')]);
    expect(m.state.scores[me]).toBe(had + 2);
    expect(m.turn).toEqual([me]);
  });

  it('ends when every line is drawn', async () => {
    const s = except(['b3 left']);
    s.scores = [7, 0];
    s.turn = 0;
    const m = await from(s);
    await m.move(['draw', line('b3 left')]);
    expect(m.result).toEqual({ winners: [0], label: 'Closed 9 boxes' });
    expect(await m.entries()).toMatchObject([{ seat: 0, value: 1 }]);

    const h = boardOf(4);
    const t = start(4, 2);
    for (const e of h.edges.slice(1)) advance(t, e);
    t.scores = [7, 8];
    t.turn = 0;
    const tie = await from(t);
    await tie.move(['draw', 0]);
    expect(tie.result).toEqual({ winners: [], label: 'Tied with 8 boxes each' });

    const three = except(['a3 top'], 3);
    three.scores = [3, 4, 1];
    three.turn = 0;
    const shared = await from(three);
    await shared.move(['draw', 0]);
    expect(shared.result).toEqual({ winners: [0, 1], label: 'Tied with 4 boxes each' });
  });

  it('takes a box on offer and avoids giving one away', async () => {
    const m = await play(game, { settings: { size: '3' } });
    for (const n of ['a3 top', 'a3 left', 'c1 bottom', 'c1 right']) await m.move(['draw', line(n)]);
    for (const level of ['medium', 'hard'] as const) {
      const [, e] = (await m.bot(0, level)) as [string, number];
      for (const b of g.beside(e)) expect(g.drawn(m.state.lines, b)).toBeLessThan(2);
    }
    await m.move(['draw', line('b3 left')]);
    for (const level of ['medium', 'hard'] as const)
      expect(await m.bot(1, level)).toEqual(['draw', line('a2 top')]);
  });

  it('gives away the smaller group', async () => {
    const s = except(['a3 top', 'b2 left', 'c2 left', 'c2 right']);
    const m = await from(s);
    for (const level of ['medium', 'hard'] as const)
      expect(await m.bot(s.turn, level)).toEqual(['draw', line('a3 top')]);
  });

  it('leaves two boxes to keep control on hard', async () => {
    const s = except(CHAINS);
    advance(s, line('c3 right'));
    const m = await from(s);
    const me = s.turn;
    await m.move((await m.bot(me, 'hard'))!);
    await m.move((await m.bot(me, 'hard'))!);
    expect(m.turn).toEqual([1 - me]);
    expect(latestTurn(m.state).took).toHaveLength(1);
    // The two boxes left over close together.
    expect(g.edges.some((e) => g.closes(m.state.lines, e).length === 2)).toBe(true);
  });

  it('plays whole games', async () => {
    const m = await play(game, { seats: ['easy', 'medium', 'hard'], settings: { size: '3' } });
    await m.autoplay();
    expect(finished(m.state)).toBe(true);
    expect(m.state.scores.reduce((a, b) => a + b, 0)).toBe(9);
    const duel = await play(game, { seats: ['hard', 'medium'], settings: { size: '3' } });
    await duel.autoplay();
    expect(duel.result).not.toBeNull();
  });
});
