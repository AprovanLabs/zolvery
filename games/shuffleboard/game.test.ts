import { describe, expect, it } from 'vitest';
import { toShot } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { H, LINES, R, START, type State, start, TABLE, tally, W, worth } from './table';

const from = (s: State) => play<typeof game>({ ...game, setup: () => s });
/** A straight slide that stops at `x`. */
const to = (x: number, at = H / 2) => ({ ...toShot(1, 0, TABLE.powerFor(x - START) / 1000), at });
const OFF = { ...toShot(1, 0, 1), at: 100 };

describe('shuffleboard', () => {
  it('scores by zone and pays four for a hanger', () => {
    expect(worth([LINES[0] + R - 1, 0])).toBe(0);
    expect(worth([LINES[0] + R, 0])).toBe(1);
    expect(worth([LINES[1] + R, 0])).toBe(2);
    expect(worth([LINES[2] + R, 0])).toBe(3);
    expect(worth([W - 5, 0])).toBe(4);
  });

  it('counts only pucks beyond the other side', () => {
    const s = start(7);
    s.spots[0] = [950, 100];
    s.spots[1] = [900, 200];
    s.spots[2] = [600, 200];
    s.spots[4] = [800, 300];
    expect(tally(s.spots)).toEqual({ seat: 0, points: 6, pucks: [0, 1] });
    expect(tally(start(7).spots).points).toBe(0);
  });

  it('takes turns and clears short and long pucks', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(true);
    expect(await m.refused(['slide', toShot(-1, 0, 0.5)])).toMatch(/far end/);
    expect(await m.refused(['slide', { ...OFF, at: 5 }])).toMatch(/on the table/);
    await m.move(['slide', to(300)]);
    expect(m.state.spots[0]).toBeNull();
    expect(m.state.replays.recent[0].short).toBe(true);
    expect(m.turn).toEqual([1]);
    await m.move(['slide', OFF]);
    expect(m.state.spots[4]).toBeNull();
    await m.move(['slide', to(750, 200)]);
    expect(Math.abs(m.state.spots[1]![0] - 750)).toBeLessThan(20);
    expect(m.state.spots[1]![1]).toBe(200);
  });

  it('knocks a puck off the end', async () => {
    const m = await play(game);
    await m.move(['slide', to(900)]);
    await m.move(['slide', { ...OFF, at: H / 2 }]);
    expect(m.state.spots[0]).toBeNull();
    expect(m.state.spots[4]).not.toBeNull();
  });

  it('settles a round and lets the scorer open the next', async () => {
    const s = start(7);
    s.spots[4] = [900, 300];
    s.left = [0, 1];
    s.turn = 1;
    const m = await from(s);
    await m.move(['slide', OFF]);
    expect(m.state.scores).toEqual([0, 3]);
    expect(m.state.round).toBe(2);
    expect(m.state.left).toEqual([4, 4]);
    expect(m.turn).toEqual([1]);
    expect(m.state.spots.every((p) => !p)).toBe(true);
  });

  it('ends at the target', async () => {
    const s = start(7);
    s.scores = [5, 2];
    s.spots[0] = [990, 300];
    s.left = [0, 1];
    s.turn = 1;
    const m = await from(s);
    await m.move(['slide', OFF]);
    expect(m.result?.winners).toEqual([0]);
  });

  it('plays out between computers', async () => {
    const m = await play(game);
    await m.autoplay('medium', 250);
    expect(m.result).not.toBeNull();
  });
});
