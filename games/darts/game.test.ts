import { describe, expect, it } from 'vitest';
import type { Point } from 'zolvery';
import { play } from 'zolvery/test';
import { type Hit, hitAt, ORDER, spotFor, value } from './board';
import { game } from './game';
import { finisher, judge, MOST_ROUNDS, type State, start, suggest } from './leg';
import { wander } from './target';

const from = (s: State) =>
  play<typeof game>({ ...game, setup: () => s }, { seats: s.scores.length });
const at = (n: number, times = 1) => spotFor({ n, times }).map((v) => Math.round(v) + 0) as Point;
const MISS: Point = [250, 250];
const on = (left: number, double = true) => {
  const s = start(2, 301, double);
  s.scores[0] = left;
  s.began = left;
  return s;
};

describe('darts', () => {
  it('keeps a wavering aim within bounds', () => {
    for (let t = 0; t < 20; t += 0.1)
      for (const v of wander(t, 7)) expect(Math.abs(v)).toBeLessThanOrEqual(1);
    expect(wander(1, 1)).not.toEqual(wander(1.5, 1));
  });

  it('scores every bed', () => {
    for (const n of ORDER)
      for (const times of [1, 2, 3]) expect(hitAt(at(n, times))).toEqual({ n, times });
    expect(value(hitAt([0, 0]))).toBe(50);
    expect(value(hitAt([0, 15]))).toBe(25);
    expect(hitAt([0, -124])).toEqual({ n: 20, times: 3 });
    expect(hitAt([160, 0])).toEqual({ n: 6, times: 1 });
    expect(value(hitAt(MISS))).toBe(0);
  });

  it('passes the turn after three darts', async () => {
    const m = await play(game, { seats: 2, settings: { from: '501' } });
    expect(m.manifest.shared).toBe(true);
    expect(await m.refused(['throw', [1.5, 2]])).toMatch(/board/);
    await m.move(['throw', at(20, 3)]);
    await m.move(['throw', at(19)]);
    expect(m.turn).toEqual([0]);
    await m.move(['throw', MISS]);
    expect(m.state.scores).toEqual([422, 501]);
    expect(m.state.replays.recent[2].sum).toBe(79);
    expect(m.turn).toEqual([1]);
  });

  it('goes bust and restores the score', async () => {
    const m = await from(on(50));
    await m.move(['throw', at(20)]);
    await m.move(['throw', at(20, 2)]);
    expect(m.state.scores[0]).toBe(50);
    expect(m.state.replays.recent[1].end).toBe('bust');
    expect(m.turn).toEqual([1]);
  });

  it('needs a double to finish unless told otherwise', async () => {
    const one: Hit = { n: 10, times: 1 };
    expect(judge(10, one, true)).toBe('bust');
    expect(judge(11, one, true)).toBe('bust');
    expect(judge(10, one, false)).toBe('out');
    expect(judge(50, { n: 25, times: 2 }, true)).toBe('out');
    const m = await from(on(40));
    await m.move(['throw', at(20, 2)]);
    expect(m.result?.winners).toEqual([0]);
  });

  it('ends a long game in favor of the lowest score', async () => {
    const s = on(100);
    s.round = MOST_ROUNDS;
    s.turn = 1;
    s.darts = [MISS, MISS];
    const m = await from(s);
    await m.move(['throw', MISS]);
    expect(m.result?.winners).toEqual([0]);
  });

  it('never suggests a bust', () => {
    for (const double of [true, false])
      for (const trebles of [true, false])
        for (let left = double ? 2 : 1; left <= 200; left++)
          expect(judge(left, suggest(left, double, trebles), double)).not.toBe('bust');
    expect(finisher(40, true)).toEqual({ n: 20, times: 2 });
  });

  it('finishes between computers', async () => {
    const m = await play(game, { seats: 3 });
    await m.autoplay('medium', 300);
    expect(m.result).not.toBeNull();
  });
});
