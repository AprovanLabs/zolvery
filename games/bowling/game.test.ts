import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { suggest } from './bot';
import { game } from './game';
import { count, FULL, gutterAt, HEAD, isSplit, pathX, roll, SPOTS, through, toThrow } from './lane';
import { rollsAt, type State, totals } from './match';
import { frames, nextBall, streak, total } from './score';
import { camera } from './show';
import summary from './summary';
import { charge, LEAST, reach, shift, swing } from './swing';

const from = (s: State, seats = s.rolls.length) =>
  play<typeof game>({ ...game, setup: () => s }, { seats });
const GUTTER = toThrow(0, 70, 0, 50);
const POCKET = toThrow(22, 7, -60, 65);
const last = (r: number[], n = 10) => frames(r, n)[n - 1];

/** A seed on which the pocket throw strikes. */
function strikeSeed() {
  for (let seed = 1; seed < 100; seed++) if (roll(FULL, POCKET, seed).left === 0) return seed;
  throw new Error('No strike');
}

function strikes(t: typeof POCKET) {
  let n = 0;
  for (let seed = 1; seed <= 20; seed++) if (roll(FULL, t, seed).left === 0) n++;
  return n;
}

describe('scoring', () => {
  it('scores a perfect game as 300', () => {
    const r = Array(12).fill(10);
    expect(total(r, 10)).toBe(300);
    expect(last(r).marks).toEqual(['X', 'X', 'X']);
    expect(nextBall(r, 10)).toBeNull();
    expect(streak(r, 10)).toBe(12);
  });

  it('adds bonuses for strikes and spares', () => {
    const r = [10, 7, 3, 9, 0, 10, 0, 8, 8, 2, 0, 6, 10, 10, 10, 8, 1];
    expect(frames(r, 10).map((f) => f.total)).toEqual([20, 39, 48, 66, 74, 84, 90, 120, 148, 167]);
    expect(frames(r, 10)[2].marks).toEqual(['9', '–']);
    expect(last(r).marks).toEqual(['X', '8', '1']);
  });

  it('waits for bonus balls before settling a frame', () => {
    const card = frames([10, 4], 5);
    expect(card[0].total).toBeNull();
    expect(card[0].done).toBe(true);
    expect(total([10, 4], 5)).toBe(14);
    expect(frames([10, 4, 3], 5)[0].total).toBe(17);
  });

  it('gives the last frame of a short game its bonus balls', () => {
    expect(total(Array(5).fill(10), 3)).toBe(90);
    expect(nextBall([0, 0, 0, 0, 6, 4], 3)).toEqual({
      frame: 2,
      ball: 2,
      standing: 10,
      fresh: true,
    });
    expect(last([0, 0, 0, 0, 6, 4, 10], 3).marks).toEqual(['6', '/', 'X']);
    expect(nextBall([0, 0, 0, 0, 10, 3], 3)).toEqual({
      frame: 2,
      ball: 2,
      standing: 7,
      fresh: false,
    });
    expect(last([0, 0, 0, 0, 10, 3, 7], 3).marks).toEqual(['X', '3', '/']);
    expect(nextBall([0, 0, 0, 0, 3, 4], 3)).toBeNull();
    expect(total([0, 0, 0, 0, 0, 10, 5], 3)).toBe(15);
  });
});

describe('lane', () => {
  it('bends a hooked path and still arrives on target', () => {
    expect(Math.abs(pathX(POCKET, HEAD) - 7) < 0.001).toBe(true);
    const straight = pathX(toThrow(22, 7, 0, 65), 600);
    expect(pathX(POCKET, 600) > straight + 5).toBe(true);
    const to = through(20, -30, HEAD + 60, -50, 60);
    expect(Math.abs(pathX(toThrow(20, to, -50, 60), HEAD + 60) + 30) < 0.2).toBe(true);
  });

  it('drops a wide throw in the gutter', () => {
    expect(gutterAt(GUTTER) > 0).toBe(true);
    const r = roll(FULL, GUTTER, 1);
    expect(r.gutter).toBe(true);
    expect(r.left).toBe(FULL);
  });

  it('replays the same throw the same way', () => {
    const a = roll(FULL, POCKET, 42);
    const b = roll(FULL, POCKET, 42, true);
    expect(b.left).toBe(a.left);
    expect(count(a.left) + a.knocked).toBe(10);
    expect(b.falls.filter(Boolean).length).toBe(a.knocked);
  });

  it('rewards a hooked ball into the pocket at a good pace', () => {
    const good = strikes(POCKET);
    expect(good >= 10).toBe(true);
    expect(strikes(toThrow(0, 0, 0, 65)) < good).toBe(true);
    expect(strikes(toThrow(22, 7, -60, 0)) < good).toBe(true);
  });

  it('reaches every single pin', () => {
    for (let i = 0; i < SPOTS.length; i++) expect(roll(1 << i, suggest(1 << i), 3).left).toBe(0);
  });

  it('knows a split', () => {
    expect(isSplit((1 << 6) | (1 << 9))).toBe(true);
    expect(isSplit((1 << 1) | (1 << 3))).toBe(false);
    expect(isSplit(1 | (1 << 9))).toBe(false);
  });
});

describe('swing', () => {
  const sizes = [
    [692, 453],
    [392, 534],
    [340, 300],
  ];
  const from = toThrow(20, 20, -50, 60);

  it('bowls where the drag points and harder the longer it is', () => {
    for (const [w, h] of sizes) {
      const c = camera(w, h);
      const full = reach(c);
      const [bx, by] = c.at(20, 0);
      const [tx, ty] = c.at(7, HEAD);
      const k = (full * 0.6) / (by - ty);
      const mid = swing(c, from, FULL, (tx - bx) * k, (ty - by) * k);
      expect(Math.abs(mid.t.to - 70) <= 2).toBe(true);
      expect(mid.t.hook).toBe(-50);
      expect(mid.t.power > 45 && mid.t.power < 80).toBe(true);
      expect(swing(c, from, FULL, 0, -full * 1.2).t.power).toBe(100);
      expect(swing(c, from, FULL, 0, -10).pull < LEAST).toBe(true);
      expect(swing(c, from, FULL, 0, 80).pull).toBe(0);
      expect(roll(FULL, swing(c, from, FULL, 90, -110).t, 1).gutter).toBe(true);
    }
  });

  it('carries a drag at a back pin through that pin', () => {
    const c = camera(392, 534);
    const start = toThrow(-30, -30, 0, 60);
    const [bx, by] = c.at(-30, 0);
    const [px, py] = SPOTS[9];
    const [tx, ty] = c.at(px, py);
    const { t } = swing(c, start, 1 << 9, (tx - bx) * 0.5, (ty - by) * 0.5);
    expect(Math.abs(pathX(t, py) - px) < 1).toBe(true);
  });

  it('fills and empties the meter while a key is held', () => {
    expect(charge(0)).toBe(15);
    expect(charge(1300)).toBe(100);
    expect(charge(1950)).toBe(charge(650));
    expect(shift(toThrow(40, 30, 0, 60), 60)).toEqual(toThrow(44, 34, 0, 60));
  });
});

describe('bowling', () => {
  it('refuses impossible throws', async () => {
    const m = await play(game, { seats: 2 });
    expect(m.state.frames).toBe(5);
    expect(await m.refused(['bowl', { ...POCKET, at: 900 }])).toMatch(/on the lane/);
    expect(await m.refused(['bowl', { ...POCKET, power: 101 }])).toMatch(/strength/);
    expect(await m.refused(['bowl', { ...POCKET, hook: 1.5 }])).toMatch(/hook/);
    expect(await m.refused(['bowl', null])).toMatch(/Aim/);
  });

  it('takes turns a frame at a time', async () => {
    const m = await play(game, { seats: 2 });
    await m.move(['bowl', GUTTER]);
    expect(m.turn).toEqual([0]);
    expect(m.state.replays.recent[0].call).toBe('gutter');
    await m.move(['bowl', GUTTER]);
    expect(m.turn).toEqual([1]);
    const p = m.state.replays.recent[1];
    expect(rollsAt(m.state, p, false)).toEqual([[0], []]);
    expect(rollsAt(m.state, p, true)).toEqual([[0, 0], []]);
    expect((await m.summary(summary))?.note).toBe('Frame 1 of 5');
  });

  it('passes the turn on a strike and keeps pins left standing', async () => {
    const first = await play(game, { seats: 2 });
    const m = await from({ ...first.state, seed: strikeSeed() });
    await m.move(['bowl', POCKET]);
    expect(m.state.replays.recent[0].call).toBe('strike');
    expect(m.turn).toEqual([1]);
    await m.move(['bowl', toThrow(30, 40, 0, 60)]);
    const left = m.state.rack;
    expect(left === FULL).toBe(false);
    expect(count(left)).toBe(10 - m.state.rolls[1][0]);
  });

  it('calls a spare and resets the rack for a bonus ball', async () => {
    const first = await play(game, { seats: 1, settings: { frames: '3' } });
    const m = await from({ ...first.state, rolls: [[0, 0, 0, 0, 9]], rack: 1 << 9 });
    await m.move(['bowl', suggest(1 << 9)]);
    expect(m.state.replays.recent[0].call).toBe('spare');
    expect(m.state.rack).toBe(FULL);
    expect(m.result).toBeNull();
    await m.move(['bowl', GUTTER]);
    expect(m.result?.label).toBe('Bowled 10');
  });

  it('plays out between computers', async () => {
    const m = await play(game, { seats: 3, settings: { frames: '3' } });
    await m.autoplay('medium', 40);
    const sums = totals(m.state);
    expect(m.result).not.toBeNull();
    expect(sums[m.result!.winners[0]]).toBe(Math.max(...sums));
  });
});
