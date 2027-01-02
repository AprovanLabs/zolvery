import { describe, expect, it } from 'vitest';
import type { Point } from 'zolvery';
import { toShot } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { FALLBACK } from './garden';
import { COURSES, courseOf, dist, R, type State, start } from './lawn';
import summary from './summary';

const c = COURSES.full;
const [A, B] = c.route;
const lawn = (spots: Point[], more: Partial<State> = {}): State => ({
  ...start('full', spots.length),
  spots,
  ...more,
});
const from = (s: State) =>
  play<typeof game>({ ...game, setup: () => s }, { seats: s.spots.length });
const shot = (x: number, y: number, d: number) => toShot(x, y, c.lawn.powerFor(d) / 1000);
const AWAY: Point = [800, 520];

describe('croquet', () => {
  it('starts every ball on open grass', async () => {
    const m = await play(game, { seats: 4 });
    const c = courseOf(m.state);
    expect(c.garden).toBeTruthy();
    expect(m.state.spots).toHaveLength(4);
    for (const [i, p] of m.state.spots.entries())
      expect(c.lawn.free(m.state.spots, p!, i)).toBe(true);
    expect((await m.summary(summary))?.scores).toEqual([0, 0, 0, 0]);
  });

  it('refuses bad strokes on the classic lawn', async () => {
    const m = await play(game, { settings: { lawn: 'classic' } });
    expect(m.state.garden).toBeUndefined();
    expect(await m.refused(['hit', 'hard'])).toMatch(/Aim/);
    expect(await m.refused(['hit', { ...shot(1, 0, 100), kind: 'roll' }])).toMatch(/first/);
    expect(await m.refused(['hit', { ...shot(1, 0, 100), kind: 'fly' }])).toMatch(/Choose/);
  });

  it('earns another shot through the right hoop the right way', async () => {
    const m = await from(lawn([[A.x - 120, A.y], AWAY]));
    await m.move(['hit', shot(1, 0, 220)]);
    expect(m.state.scores).toEqual([1, 0]);
    expect(m.turn).toEqual([0]);
    expect(m.state.left).toBe(1);

    const wrong = await from(lawn([[A.x + 120, A.y], AWAY]));
    await wrong.move(['hit', shot(-1, 0, 220)]);
    expect(wrong.state.scores).toEqual([0, 0]);
    expect(wrong.turn).toEqual([1]);
  });

  it('earns two shots for hitting a ball, once a turn', async () => {
    const m = await from(
      lawn([
        [300, 300 - 60],
        [450, 240],
      ]),
    );
    await m.move(['hit', shot(1, 0, 300)]);
    expect(m.state.left).toBe(2);
    expect(m.state.beside).toBe(1);
    expect(dist(m.state.spots[0]!, m.state.spots[1]!)).toBeLessThan(2 * R + 1);
    const theirs = m.state.spots[1]!;
    await m.move(['hit', { ...shot(0, 1, 100), kind: 'slip' }]);
    expect(m.state.spots[1]).toEqual(theirs);
    expect(m.state.left).toBe(1);
    await m.move(['hit', shot(0, -1, 200)]);
    expect(m.turn).toEqual([1]);
    expect(m.state.used).toEqual([]);
  });

  it('wins by hitting the stake', async () => {
    for (const d of [260, 1200]) {
      const m = await from(lawn([[c.stake[0] - 60, c.stake[1] + 200], AWAY], { scores: [6, 2] }));
      await m.move(['hit', shot(60, -200, d)]);
      expect(m.result?.winners).toEqual([0]);
    }
    const early = await from(lawn([[c.stake[0], c.stake[1] + 200], AWAY]));
    await early.move(['hit', shot(0, -1, 400)]);
    expect(early.result).toBeNull();
  });

  it('counts two hoops in one stroke', async () => {
    const m = await from(lawn([[A.x - 100, A.y], AWAY]));
    await m.move(['hit', shot(1, 0, B.x - A.x + 200)]);
    expect(m.state.scores[0]).toBe(2);
    expect(m.state.left).toBe(2);
  });

  it('gives the game to the leader after the last round', async () => {
    const m = await from(lawn([[100, 500], AWAY], { turn: 1, round: c.rounds, scores: [2, 4] }));
    await m.move(['hit', shot(0, -1, 60)]);
    expect(m.result?.winners).toEqual([1]);
  });

  it('plays a garden course', async () => {
    const s = { ...start('short', 2), garden: FALLBACK[4] };
    const g = courseOf(s);
    const h = g.route[0];
    const m = await from({
      ...s,
      spots: [
        [h.x - 110, h.y],
        [g.route[2].x - g.route[2].way * 100, g.route[2].y],
      ],
    });
    await m.move((await m.bot(0, 'hard'))!);
    expect(m.state.scores[0]).toBeGreaterThan(0);
  });
});
