import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { climbWorth } from './rules';
import summary from './summary';

const set = (m: any, dice: number[], kept = 0) => {
  m.state.turn.dice = dice;
  m.state.turn.kept = dice.map((_, i) => i < kept);
  m.state.turn.rolls = 1;
};

/** Hunts until the hunt is over, trying again after a blank first roll. */
async function hunt(m: any) {
  for (let i = 0; i < 50; i++) {
    m.state.tally.turn = 0;
    m.state.tally.taken = 0;
    set(m, [6, 6, 6, 6, 6, 6]);
    await m.move(['keep']);
    expect(m.state.target).toBe(6);
    const before = m.state.turns;
    while (m.state.phase === 'hunt') await m.move(['roll', []]);
    if (m.state.turns === before || m.state.last.hits) return;
  }
  throw new Error('never hit');
}

describe('past thirty', () => {
  it('needs a die kept before each roll', async () => {
    const m = await play(game);
    await m.refused(['keep']);
    await m.refused(['give', 1]);
    await m.move(['roll', []]);
    await m.refused(['roll', []]);
    await m.refused(['roll', [0, 1, 2, 3, 4, 5]]);
    set(m, [6, 5, 4, 3, 2, 1]);
    await m.move(['roll', [0, 1]]);
    expect(m.state.turn.dice.slice(0, 2)).toEqual([6, 5]);
    await m.refused(['roll', [0]]);
  });

  it('charges the shortfall and nothing at 30', async () => {
    const m = await play(game, { seats: 2, settings: { rounds: '2' } });
    expect((await m.summary(summary))?.note).toBe('Round 1 of 2');
    set(m, [5, 5, 5, 4, 4, 4]);
    await m.move(['keep']);
    expect(m.state.tally.scores).toEqual([3, 0]);
    expect(m.turn).toEqual([1]);
    set(m, [5, 5, 5, 5, 5, 5]);
    await m.move(['keep']);
    expect(m.state.tally.scores).toEqual([3, 0]);
    expect(m.state.last).toMatchObject({ total: 30, to: null });
  });

  it('keeps the last die by itself', async () => {
    const m = await play(game);
    set(m, [1, 1, 1, 1, 1, 1]);
    await m.move(['roll', [0, 1, 2, 3, 4]]);
    expect(m.state.turns).toBe(1);
    expect(m.state.tally.scores[0]).toBe(30 - m.state.last!.total);
  });

  it('gives hits to a chosen rival', async () => {
    const m = await play(game, { seats: 3 });
    await hunt(m);
    expect(m.state.phase).toBe('give');
    await m.refused(['roll', []]);
    await m.refused(['give', 0]);
    await m.move(['give', 2]);
    const e = m.state.last!;
    expect(e.points).toBe(e.hits * 6);
    expect(m.state.tally.scores).toEqual([0, 0, e.points]);
  });

  it('gives hits to a lone rival at once', async () => {
    const m = await play(game, { seats: 2 });
    await hunt(m);
    expect(m.state.last!.to).toBe(1);
    expect(m.state.tally.scores[1]).toBe(m.state.last!.points);
  });

  it('plays sensibly on hard', async () => {
    expect(climbWorth(6, 5)).toBeGreaterThan(climbWorth(1, 5));
    expect(climbWorth(30, 1)).toBeGreaterThan(climbWorth(20, 1));
    const m = await play(game, { seats: 3 });
    set(m, [6, 3, 2, 2, 1, 1]);
    expect(await m.bot(0, 'hard')).toEqual(['roll', [0]]);
    m.state.tally.scores = [0, 5, 1];
    await hunt(m);
    expect(await m.bot(0, 'hard')).toEqual(['give', 2]);
  });
});
