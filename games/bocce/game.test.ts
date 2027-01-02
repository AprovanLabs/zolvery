import { describe, expect, it } from 'vitest';
import { toShot } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from './game';
import { gap, H, powerOf, play as roll, START, TOUCH } from './ground';
import { type State, start, type Throw, tally } from './rules';
import summary from './summary';

const from = (s: State, seats = 2) => play<typeof game>({ ...game, setup: () => s }, { seats });
/** A straight throw that would stop at `x`. */
const to = (x: number, at = H / 2, lob = false): Throw => ({
  ...toShot(1, 0, powerOf(x - START)),
  at,
  ...(lob ? { lob } : {}),
});
const opened = (seats = 2) => {
  const s = start(5, seats, chance('ab'.repeat(32)));
  s.spots[0] = [700, 240];
  return s;
};

describe('bocce', () => {
  it('starts with the pallino out and passes the turn', async () => {
    const m = await play(game);
    expect(m.state.spots[0]![0]).toBeGreaterThan(500);
    expect(await m.refused(['toss', toShot(-1, 0, 0.5)])).toMatch(/far end/);
    expect(await m.refused(['toss', { ...to(600), at: 3 }])).toMatch(/throwing line/);
    await m.move(['toss', to(420, 100)]);
    expect(Math.abs(m.state.spots[1]![0] - 420)).toBeLessThan(10);
    expect(m.state.left).toEqual([3, 4]);
    expect(m.turn).toEqual([1]);
  });

  it('scores each ball closer than the other side', () => {
    const s = opened();
    s.spots[1] = [650, 240];
    s.spots[2] = [700, 320];
    s.spots[3] = [400, 240];
    s.spots[5] = [800, 240];
    const t = tally(s.spots);
    expect([t.side, t.points, t.balls, t.edge]).toEqual([0, 2, [1, 2], 100]);
  });

  it('makes the side behind throw again', async () => {
    const s = opened();
    s.spots[1] = [760, 240];
    s.left = [3, 4];
    s.turn = 1;
    const m = await from(s);
    await m.move(['toss', to(400, 100)]);
    expect(m.turn).toEqual([1]);
    await m.move(['toss', to(700, 285)]);
    expect(m.turn).toEqual([0]);
  });

  it('lets the leader finish once the other side is out', async () => {
    const s = opened();
    s.spots[1] = [650, 240];
    s.left = [2, 1];
    s.turn = 1;
    const m = await from(s);
    await m.move(['toss', to(400, 100)]);
    expect(m.turn).toEqual([0]);
  });

  it('knocks the pallino on and slows the ball', () => {
    const s = opened();
    s.spots[1] = [START, 240];
    const r = roll(s.spots, 1, to(800));
    expect(r.first).toBe(0);
    expect(r.spots[0]![0]).toBeGreaterThan(760);
    expect(r.spots[1]![0]).toBeLessThan(795);
    expect(gap(r.spots[0]!, r.spots[1]!)).toBeGreaterThan(TOUCH - 1);
    expect(roll(s.spots, 1, to(800), true).spots).toEqual(r.spots);
  });

  it('lobs over a ball in the way', () => {
    const s = opened();
    s.spots[5] = [500, 240];
    s.spots[1] = [START, 240];
    expect(roll(s.spots, 1, to(640)).first).toBe(5);
    const r = roll(s.spots, 1, to(640, 240, true));
    expect(r.spots[5]).toEqual([500, 240]);
    expect(Math.abs(r.spots[1]![0] - 640)).toBeLessThan(10);
  });

  it('settles a round and lets the scorer open the next', async () => {
    const s = opened();
    s.spots[5] = [650, 240];
    s.left = [1, 0];
    const m = await from(s);
    await m.move(['toss', to(400, 100)]);
    expect(m.state.scores).toEqual([0, 1]);
    expect(m.state.round).toBe(2);
    expect(m.state.spots[0]).not.toBeNull();
    expect(m.state.spots.slice(1).every((p) => !p)).toBe(true);
    expect(m.turn).toEqual([1]);
    expect((await m.summary(summary))?.scores).toEqual([0, 1]);
  });

  it('ends at the target', async () => {
    const s = opened();
    s.scores = [4, 1];
    s.spots[1] = [650, 240];
    s.left = [0, 1];
    s.turn = 1;
    const m = await from(s);
    await m.move(['toss', to(400, 100)]);
    expect(m.result?.winners).toEqual([0]);
  });

  it('shares balls between partners', async () => {
    const s = opened(4);
    expect(s.left).toEqual([2, 2, 2, 2]);
    const m = await from(s, 4);
    await m.move(['toss', to(400, 100)]);
    await m.move(['toss', to(650, 240)]);
    expect(m.turn).toEqual([2]);
    expect((await m.summary(summary))?.scores).toEqual([0, 0, 0, 0]);
  });

  it('answers with a legal throw', async () => {
    const s = opened();
    s.spots[1] = [655, 240];
    s.left = [3, 4];
    s.turn = 1;
    const m = await from(s);
    await m.move((await m.bot(1, 'easy'))!);
    expect(m.state.left[1]).toBe(3);
  });
});
