import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { FIELDS, HEAD_START, lockedGate, netOf, TURNS, water } from './rules';
import summary from './summary';

/**
 * 0 forks to 1 or 2. 1 forks to 3 or 4, and 2 runs on to 4.
 * Plots sit beside channels 0→1, 0→2, 1→3, 1→4, 2→4, and 0→1 again.
 */
async function small() {
  const m = await play(game, { seats: 2, seed: 'small' });
  Object.assign(m.state, {
    valley: {
      river: {
        at: [
          [3, 0],
          [4, 2],
          [2, 2],
          [5, 4],
          [3, 4],
        ],
        channels: [
          [0, 1],
          [0, 2],
          [1, 3],
          [1, 4],
          [2, 4],
        ],
      },
      plots: [0, 1, 2, 3, 4, 0].map((e, i) => [e, i, 1]),
      width: 6,
      height: 5,
    },
    gates: [0, 0, 0, 0, 0],
    owner: [0, 0, 0, 0, 0, 0],
  });
  return m;
}

describe('slybrook', () => {
  it('makes a valley with room for every field', async () => {
    for (const seats of [2, 3, 4]) {
      const { state } = await play(game, { seats, seed: `v${seats}` });
      const net = netOf(state.valley);
      expect(net.springs).toHaveLength(1);
      expect(net.below(0)).toHaveLength(2);
      expect(net.joins.length).toBeGreaterThan(0);
      expect(state.valley.plots.length).toBeGreaterThan(seats * FIELDS);
      expect(state.scores).toEqual(HEAD_START[seats]);
      const odds = net.odds().channels;
      for (const [e, x, y] of state.valley.plots) {
        expect(odds[e]).toBeLessThan(1);
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(state.valley.width);
        expect(y).toBeLessThan(state.valley.height);
      }
    }
  });

  it('scores a point for each own field on the river', async () => {
    const m = await small();
    expect([...water(m.state)]).toEqual([1, 0, 1, 0, 0]);
    await m.move(['plant', 0]);
    expect(m.state.scores).toEqual([1, 2]);
    expect(m.turn).toEqual([1]);
    await m.move(['plant', 1]);
    expect(m.state.last).toEqual({ seat: 1, gate: -1, plot: 1, gain: 0 });
    await m.move(['plant', 2]);
    expect(m.state.scores).toEqual([3, 2]);
    await m.move(['flip', 0]);
    expect([...water(m.state)]).toEqual([0, 1, 0, 0, 1]);
    expect(m.state.scores).toEqual([3, 3]);
  });

  it('rests the gate just flipped for one turn', async () => {
    const m = await small();
    await m.move(['flip', 0]);
    expect(lockedGate(m.state)).toBe(0);
    expect(await m.refused(['flip', 0])).toMatch(/rests/);
    await m.move(['flip', 1]);
    await m.move(['flip', 0]);
    await m.move(['plant', 0]);
    expect(lockedGate(m.state)).toBe(-1);
  });

  it('refuses moves that are not on offer', async () => {
    const m = await small();
    expect(await m.refused(['flip', 2])).toMatch(/Pick a gate/);
    expect(await m.refused(['flip', 9])).toMatch(/Pick a gate/);
    expect(await m.refused(['plant', 6])).toMatch(/open plot/);
    expect(await m.refused(['plant', '1'])).toMatch(/open plot/);
    await m.move(['plant', 0]);
    expect(await m.refused(['plant', 0])).toMatch(/taken/);
    m.state.owner = [2, 2, 2, 2, 0, 0];
    expect(await m.refused(['plant', 4])).toMatch(/all your fields/);
  });

  it('ends after eight turns each and breaks ties by fields on the river', async () => {
    const m = await small();
    Object.assign(m.state, { played: TURNS * 2 - 1, turn: 1, scores: [5, 3] });
    m.state.owner = [0, 0, 2, 0, 0, 0];
    await m.move(['plant', 0]);
    expect(m.result).toEqual({
      winners: [1],
      label: 'Won the tie at 5 points with more fields on the river',
    });

    const t = await small();
    Object.assign(t.state, { played: TURNS * 2 - 1, turn: 1, scores: [4, 4] });
    await t.move(['flip', 1]);
    expect(t.result).toEqual({ winners: [0, 1], label: 'Tied with 4 points' });
  });

  it('plays to the end and sums up the match', async () => {
    const m = await play(game, { seats: 3 });
    expect((await m.summary(summary))?.note).toBe('Turn 1 of 8');
    await m.autoplay('easy');
    expect(m.state.played).toBe(TURNS * 3);
    expect(m.result?.winners.length).toBeGreaterThan(0);
    expect((await m.summary(summary))?.scores).toEqual(m.state.scores);
  });

  it('has bots that water their fields', async () => {
    const m = await play(game, { seats: 2, seed: 'bot' });
    const forks = netOf(m.state.valley).forks;
    while (!m.result) {
      if (m.turn[0] === 1) await m.move((await m.bot(1, 'medium'))!);
      else await m.move(['flip', forks.find((f) => f !== lockedGate(m.state))!]);
    }
    expect(m.result?.winners).toEqual([1]);
  });
});
