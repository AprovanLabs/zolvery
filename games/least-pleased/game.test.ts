import { describe, expect, it } from 'vitest';
import { flood } from 'zolvery';
import { play } from 'zolvery/test';
import { game, islands } from './game';
import {
  balance,
  favorites,
  give,
  type Island,
  left,
  NOBODY,
  reaches,
  read,
  score,
  start,
  totals,
  write,
} from './island';
import { mirrorMap, regionMap } from './regions';

// A strip of six parcels: 0-1-2-3-4-5.
const strip: Island = {
  points: [0, 1, 2, 3, 4, 5].map((i) => [i * 10, 0]),
  near: [[1], [0, 2], [1, 3], [2, 4], [3, 5], [4]],
  land: [0, 1, 0, 1, 2, 2],
  cast: [0, 2, 4],
  homes: [0, 4, 5],
};

/** The edits that hand out `plan` from the start. */
function edits(s: Island, plan: number[]): [number, number][] {
  const own = start(s);
  const out: [number, number][] = [];
  while (left(own)) {
    const i = own.findIndex((o, k) => o === NOBODY && reaches(s, own, plan[k], k));
    own[i] = plan[i];
    out.push([plan[i], i]);
  }
  return out;
}

describe('least pleased', () => {
  it('scores the lowest total', () => {
    expect(totals(strip, [0, 0, 0, 1, 1, 2])).toEqual([7, 3, 3]);
    expect(score(strip, [0, 0, 0, 1, 1, 2])).toBe(3);
    expect(read(write(strip, [0, 0, 0, 1, 1, 2]))).toEqual({ ...strip, best: [0, 0, 0, 1, 1, 2] });
  });

  it('keeps each share in one piece', () => {
    expect(give(strip, start(strip), 0, 2)).toMatch(/next to/);
    expect(give(strip, start(strip), 0, 4)).toMatch(/Homes/);
    expect(give(strip, [0, 0, 0, 1, 1, 2], 0, 1)).toEqual([0, -1, -1, 1, 1, 2]);
    expect(give(strip, [0, 0, 1, 1, 1, 2], 0, 2)).toEqual([0, 0, 0, 1, 1, 2]);
    expect(give(strip, [0, 1, 1, 1, 1, 2], 0, 1)).toEqual([0, 0, 1, 1, 1, 2]);
  });

  it('keeps islands where planning pays', () => {
    expect(islands.count('medium')).toBe(400);
    for (const level of ['easy', 'medium', 'hard'] as const)
      for (let i = 0; i < islands.count(level); i++) {
        const s = read(islands.get(level, i));
        const board = { size: s.land.length, neighbors: (k: number) => s.near[k] };
        s.homes.forEach((h, who) => {
          const held = s.best.filter((o) => o === who).length;
          expect(flood(board, h, (k) => s.best[k] === who).length + 1).toBe(held);
        });
        expect(score(s, s.best)).toBeGreaterThan(score(s, favorites(s)));
        expect(score(s, s.best)).toBeGreaterThanOrEqual(score(s, balance(s)));
        if (i % 25) continue;
        const map = mirrorMap(regionMap(s.points, false), i % 4);
        const sorted = (l: number[][]) => l.map((n) => n.slice().sort((a, b) => a - b));
        expect(sorted(map.neighbors)).toEqual(sorted(s.near));
      }
  });

  it('refuses bad moves and undoes', async () => {
    const m = await play(game);
    const s = m.state;
    expect((await m.view(0)).best).toBeNull();
    expect(await m.refused(['give', [[0, 99]]])).toMatch(/parcel/);
    expect(await m.refused(['give', [[7, 0]]])).toMatch(/animal/);
    expect(await m.refused(['give', ['undo']])).toMatch(/undo/);
    expect(await m.refused(['finish'])).toMatch(/every parcel/);
    const to = s.near[s.homes[0]][0];
    await m.move(['give', [[0, to]]]);
    expect(m.state.own[to]).toBe(0);
    await m.move(['give', ['clear']]);
    expect(m.state.own).toEqual(start(s));
    await m.move(['give', ['undo']]);
    expect(m.state.own[to]).toBe(0);
  });

  it('ranks the daily island', async () => {
    const m = await play(game, { daily: true });
    await m.move(['give', edits(m.state, m.state.best)]);
    await m.move(['finish']);
    expect(m.result?.label).toContain('A perfect split');
    expect((await m.view(0)).best).toEqual(m.state.best);
    expect(await m.entries()).toMatchObject([
      { board: 'today', value: score(m.state, m.state.best) },
    ]);
  });

  it('lets the computer finish', async () => {
    const m = await play(game, { daily: false, settings: { level: 'hard' } });
    await m.autoplay();
    expect(m.result).not.toBeNull();
  });
});
