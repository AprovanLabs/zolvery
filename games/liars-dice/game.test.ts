import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { least, odds } from './rules';
import summary from './summary';

describe("liar's dice", () => {
  it('raises bids and hides dice', async () => {
    const m = await play(game, { seats: 3 });
    await m.refused(['call']);
    await m.refused(['bid', [2, 1]]);
    await m.refused(['bid', [16, 3]]);
    await m.refused(['bid', 'x']);
    await m.move(['bid', [3, 4]]);
    await m.refused(['bid', [3, 3]]);
    await m.move(['bid', [3, 5]]);
    expect(least(m.state.bids[1], 5)).toBe(4);
    const v = await m.view(1);
    expect(v.dice).toEqual(m.state.dice[1]);
    expect(v).not.toHaveProperty('deck');
    expect((await m.view(null)).dice).toEqual([]);
  });

  it('counts ones and takes a die from the loser', async () => {
    const m = await play(game, { seats: 2 });
    m.state.dice = [
      [1, 4, 4, 2, 3],
      [1, 5, 6, 6, 2],
    ];
    await m.move(['bid', [4, 4]]);
    await m.move(['call']);
    expect(m.state.shown).toMatchObject({ found: 4, loser: 1 });
    expect(m.turn).toEqual([0, 1]);
    await m.move(['next'], 0);
    await m.move(['next'], 1);
    expect(m.turn).toEqual([1]);
    expect(m.state.dice[1]).toHaveLength(4);
  });

  it('works out odds', () => {
    expect(odds(1, 1)).toBeCloseTo(1 / 3);
    expect(odds(2, 2)).toBeCloseTo(1 / 9);
  });

  it('finishes a match', async () => {
    const m = await play(game, { seats: 3, settings: { dice: '3' } });
    await m.autoplay('hard');
    expect(m.result!.winners).toHaveLength(1);
    expect((await m.summary(summary))?.scores).toHaveLength(3);
  });

  it('plays a daily table alone', async () => {
    const m = await play(game, { seats: 1, daily: true });
    expect(m.state.dice).toHaveLength(3);
    await m.move(['bid', [2, 3]]);
    expect(m.turn).toEqual([0]);
    await m.autoplay('medium');
    expect(await m.entries()).toHaveLength(1);
  });
});
