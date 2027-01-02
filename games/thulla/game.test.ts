import { describe, expect, it } from 'vitest';
import { parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { type State, start } from './rules';

/** Seat 0 leads after the first trick. */
function from(hands: string[], more: Partial<State> = {}) {
  return play<typeof game>(
    {
      ...game,
      setup: ({ seats, random }) => ({
        ...start(seats, random),
        hands: hands.map(parseCards),
        turn: 0,
        tricks: 1,
        moves: seats,
        gone: parseCards('2D'),
        waste: parseCards('2D'),
        ...more,
      }),
    },
    { seats: hands.length },
  );
}

describe('thulla', () => {
  it('deals every card and opens with the ace of spades', async () => {
    const m = await play(game, { seats: 5 });
    const s = m.state;
    expect(s.hands.flat()).toHaveLength(52);
    expect(s.hands[s.turn]).toContain('AS');
    expect(await m.refused(['play', s.hands[s.turn].find((c) => c !== 'AS')!])).toMatch(/ace/);
    const v = await m.view(0);
    expect(v.cards).toEqual(s.hands[0]);
    expect(v).not.toHaveProperty('hands');
    expect(v).not.toHaveProperty('waste');
  });

  it('always throws the first trick away', async () => {
    const m = await from(['AS 3C', '4H 5H', '2S 6C'], { tricks: 0, moves: 0 });
    await m.move(['play', 'AS']);
    await m.move(['play', '4H']);
    expect(m.turn).toEqual([2]);
    await m.move(['play', '2S']);
    expect(m.state.waste).toHaveLength(4);
    expect(m.turn).toEqual([0]);
  });

  it('clears a trick everyone followed', async () => {
    const m = await from(['5H 3C', 'KH 5C', '2H 6C']);
    await m.move(['play', '5H']);
    expect(await m.refused(['play', '5C'])).toMatch(/Follow suit/);
    expect(await m.refused(['play', 'AC'])).toMatch(/in your hand/);
    await m.move(['play', 'KH']);
    await m.move(['play', '2H']);
    expect(m.state.last).toMatchObject({ high: 1, taken: null });
    expect(m.turn).toEqual([1]);
  });

  it('hands the trick to the highest card on a thulla', async () => {
    const m = await from(['5H 3C', 'KH 5C', '9D 6C', '2H 7C']);
    await m.move(['play', '5H']);
    await m.move(['play', 'KH']);
    await m.move(['play', '9D']);
    expect(m.state.last).toMatchObject({ taken: 1 });
    expect(m.state.hands[1]).toHaveLength(4);
    expect(m.state.voids[2]).toEqual(['H']);
    expect(m.turn).toEqual([1]);
  });

  it('draws from the waste for a winner with no cards', async () => {
    const m = await from(['AH', 'KH 5C', '2H']);
    await m.move(['play', 'AH']);
    await m.move(['play', 'KH']);
    await m.move(['play', '2H']);
    expect(m.state.hands[0]).toEqual(['2D']);
    expect(m.state.out).toEqual([2]);
    expect(m.state.last?.drew).toBe(true);
    await m.move(['play', '2D']);
    await m.move(['play', '5C']);
    expect(m.result?.winners).toEqual([2]);
  });

  it('ends when the last two go out together', async () => {
    const m = await from(['AH', 'KH', ''], { out: [2] });
    await m.move(['play', 'AH']);
    await m.move(['play', 'KH']);
    expect(m.state.out).toEqual([2, 1]);
    expect(m.result?.winners).toEqual([2]);
  });

  it('ducks to get away', async () => {
    const m = await from(['9H 3C 4C', 'KH', '2H 6C 7C']);
    await m.move(['play', '9H']);
    expect(await m.bot(1, 'hard')).toEqual(['play', 'KH']);
    const d = await from(['9H 3C 4C', 'KH 2H', '2D 6C 7C'], { voids: [[], [], ['H']] });
    await d.move(['play', '9H']);
    expect(await d.bot(1, 'hard')).toEqual(['play', '2H']);
  });
});
