import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { bank, CLOSE, DEAD_ON, endsOf, giver, hitOf, LENGTH, pointsOf, TURNS } from './rules';

const FOUR = { kind: 'together', count: 4 } as const;
async function started(seed?: string) {
  const m = await play(game, seed ? { seed } : undefined);
  await m.move(['start', FOUR]);
  return m;
}

const away = (spot: number) => (spot > 50 ? spot - 40 : spot + 40);
const near = (spot: number, by: number) => (spot > 50 ? spot - by : spot + by);

describe('where it lands', () => {
  it('has hundreds of short, distinct pairs', () => {
    expect(bank.size).toBeGreaterThanOrEqual(300);
    for (const d of bank.decks) expect(bank.count(d.id)).toBeGreaterThanOrEqual(TURNS * 2);
    const ends = Array.from({ length: bank.size }, (_, p) => bank.pair(p)).flat();
    expect(ends.filter((e) => !e || e.length > 26)).toEqual([]);
    expect(new Set(ends.map((e) => e.toLowerCase())).size).toBe(ends.length);
  });

  it('scores by distance and try', () => {
    expect(hitOf(50, 50 + DEAD_ON)).toBe('dead');
    expect(hitOf(50, 50 - DEAD_ON - 1)).toBe('close');
    expect(hitOf(50, 50 + CLOSE)).toBe('close');
    expect(hitOf(50, 50 - CLOSE - 1)).toBe('miss');
    const of = (...guesses: number[]) => pointsOf({ prompt: 0, flipped: false, spot: 50, guesses });
    expect([of(50), of(60), of(90), of(90, 50), of(90, 60), of(90, 10)]).toEqual([
      3, 1, 0, 2, 1, 0,
    ]);
  });

  it('seats two to eight players who take turns', async () => {
    const m = await play(game);
    expect(await m.refused(['guess', 50])).toMatch(/no guess/);
    for (const count of [1, 9])
      expect(await m.refused(['start', { kind: 'together', count }])).toMatch(/2 to 8/);
    await m.move(['start', { kind: 'together', count: 2, names: ['Ana', 'Ben'] }]);
    expect(m.state.roster.names).toEqual(['Ana', 'Ben']);
    expect(await m.refused(['start', FOUR])).toMatch(/started/);
    for (let i = 0; i < 3; i++) {
      expect(giver(m.state)).toBe(i % 2);
      await m.move(['guess', m.state.turn.spot]);
      await m.move(['next']);
    }
  });

  it('swaps the pair once, before any guess', async () => {
    const m = await started();
    const { prompt, spot } = m.state.turn;
    await m.move(['swap']);
    expect(m.state.turn.prompt).not.toBe(prompt);
    expect(m.state.turn.spot).toBe(spot);
    expect(await m.refused(['swap'])).toMatch(/once/);
    for (const bad of [-1, 101, 4.5, '5', null])
      expect(await m.refused(['guess', bad])).toMatch(/line/);
    await m.move(['guess', spot]);
    expect(m.state.phase).toBe('shown');
    expect(m.state.roster.scores[0]).toBe(3);
    expect(await m.refused(['again'])).toMatch(/miss/);
    expect(await m.refused(['swap'])).toMatch(/guesses/);
    await m.move(['next']);
    expect(m.state.roster.scores[0]).toBe(3);
    expect(m.state.swapped).toBe(false);
  });

  it('offers one more try after a miss', async () => {
    const m = await started();
    let spot = m.state.turn.spot;
    await m.move(['guess', away(spot)]);
    expect(m.state.phase).toBe('missed');
    expect(await m.refused(['next'])).toMatch(/Finish/);
    await m.move(['again']);
    expect(await m.refused(['swap'])).toMatch(/guesses/);
    await m.move(['guess', spot]);
    expect(m.state.roster.scores[0]).toBe(2);
    await m.move(['next']);

    spot = m.state.turn.spot;
    await m.move(['guess', away(spot)]);
    await m.move(['again']);
    await m.move(['guess', away(spot)]);
    expect(m.state.phase).toBe('shown');
    await m.move(['next']);

    await m.move(['guess', away(m.state.turn.spot)]);
    await m.move(['reveal']);
    expect(m.state.phase).toBe('shown');
    expect(m.state.roster.scores[0]).toBe(2);
  });

  it('ends after eight different pairs', async () => {
    const m = await started('eight');
    for (let i = 0; i < TURNS; i++) {
      await m.move(['swap']);
      const { spot } = m.state.turn;
      expect(spot).toBeGreaterThanOrEqual(DEAD_ON);
      expect(spot).toBeLessThanOrEqual(LENGTH - DEAD_ON);
      await m.move(['guess', i % 2 ? near(spot, 10) : spot]);
      await m.move(['next']);
    }
    expect(new Set(m.state.past.map((t) => endsOf(t).join())).size).toBe(TURNS);
    expect(new Set(m.state.past.map((t) => bank.home(t.prompt).id)).size).toBeGreaterThan(4);
    expect(m.result?.label).toBe('16 of 24 points');
    expect(m.result?.coop).toBe('done');
  });

  it('plays itself to the end', async () => {
    const m = await play(game);
    await m.autoplay();
    expect(m.state.past).toHaveLength(TURNS);
  });
});
