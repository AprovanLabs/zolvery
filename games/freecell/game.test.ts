import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, puzzles } from './game';
import {
  built,
  CELL,
  distinctDays,
  HOME,
  lay,
  reach,
  type Step,
  seeded,
  type Table,
} from './rules';
import { explore } from './search';

const c = (t: string) => 'cdsh'.indexOf(t[1]) * 13 + 'A23456789TJQK'.indexOf(t[0]);
const cs = (t: string) => (t ? t.split(' ').map(c) : []);
const go = (from: number, to: number, n = 1): ['play', Step] => ['play', [from, to, n]];
const FILL = ['Kc', 'Kc', 'Kc', 'Kc', 'Kc', 'Kc', 'Kc', 'Kc'];

async function at(l: string[], o: Partial<Table> = {}, daily = false) {
  const m = await play(game, { daily });
  Object.assign(m.state, {
    cols: FILL.map((f, i) => cs(l[i] ?? f)),
    cells: [-1, -1, -1, -1],
    home: [0, 0, 0, 0],
    ...o,
  });
  return m;
}

describe('freecell', () => {
  it('deals every card face up in eight columns', async () => {
    const m = await play(game, { daily: false });
    expect(m.state.cols.map((x) => x.length)).toEqual([7, 7, 7, 7, 6, 6, 6, 6]);
    expect(new Set(m.state.cols.flat()).size).toBe(52);
    expect(distinctDays(puzzles)).toBeGreaterThan(365);
  });

  it('parks a card in a free cell and takes it back', async () => {
    const m = await at(['5c 9h', 'Ts']);
    await m.move(go(0, CELL));
    expect(m.state.cells[0]).toBe(c('9h'));
    expect(await m.refused(go(1, CELL))).toMatch(/taken/);
    await m.move(go(CELL, 1));
    expect(m.state.cols[1]).toEqual(cs('Ts 9h'));
    await m.move(['undo']);
    await m.move(['undo']);
    expect(m.state.cols[0]).toEqual(cs('5c 9h'));
  });

  it('moves runs as long as the free space allows', async () => {
    const m = await at(['4c 8s 7h 6c', '9d'], { cells: [c('Qs'), c('Qh'), c('Js'), c('Jh')] });
    expect(reach(m.state, 1)).toBe(1);
    expect(await m.refused(go(0, 1, 3))).toMatch(/only 1 card/);
    m.state.cells[0] = -1;
    m.state.cols[7] = [];
    expect(reach(m.state, 1)).toBe(4);
    expect(reach(m.state, 7)).toBe(2);
    await m.move(go(0, 1, 3));
    expect(m.state.cols[1]).toEqual(cs('9d 8s 7h 6c'));
  });

  it('sends safe cards home and undoes them with the move', async () => {
    const m = await at(['Ac 9h', '2c']);
    await m.move(go(0, CELL));
    expect(built(m.state)).toBe(2);
    await m.move(['undo']);
    expect(built(m.state)).toBe(0);
    expect(m.state.cols[0]).toEqual(cs('Ac 9h'));
  });

  it('refuses bad moves', async () => {
    const m = await at(['5c', '9h']);
    expect(await m.refused(go(0, 1))).toMatch(/alternating/);
    expect(await m.refused(go(0, HOME))).toMatch(/ace/);
    expect(await m.refused(go(HOME, 0))).toMatch(/stay/);
    expect(await m.refused(['play', 'x'])).toMatch(/can't go/);
    expect(await m.refused(['hint', [0, 1, 1]])).toMatch(/No hint/);
    expect(await m.refused(['undo'])).toMatch(/undo/);
  });

  it('wins when the rest can go home', async () => {
    const m = await at(['Kc', 'Kd', '', '', '', '', '', ''], { home: [12, 12, 13, 13] }, true);
    await m.move(['complete']);
    expect(m.result?.winners).toEqual([0]);
    expect(await m.entries()).toHaveLength(1);
  });

  it('keeps a hint and gives up when stuck', async () => {
    const m = await at(['5c']);
    await m.move(['hint', [0, CELL, 1]]);
    expect(m.state.hints).toBe(1);
    m.state.cells = cs('3c 3c 3c 3c');
    expect(await m.bot()).toEqual(['quit']);
  });

  it('finds a way through an easy deal', () => {
    expect(explore(lay(seeded(puzzles.get('easy', 0))), 60).end.first).not.toBeNull();
  });
});
