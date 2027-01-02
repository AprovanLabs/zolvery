import { describe, expect, it } from 'vitest';
import { parseCards, type Suit } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { cost, DEPTH, MOST_MOVES, type State, start } from './rules';

const TRUMPS: Suit[] = ['H', 'S', 'C', 'D'];

/** Seat 0 moves first. With a pile, seat 0 has to beat its top card. */
function from(hands: string[], pile = '', more: Partial<State> = {}) {
  return play<typeof game>(
    {
      ...game,
      setup: ({ seats, random }) => ({
        ...start(seats, random),
        trumps: TRUMPS.slice(0, seats),
        hands: hands.map(parseCards),
        known: hands.map(() => []),
        pile: parseCards(pile).map((card) => ({ card, by: seats - 1, beat: false })),
        free: !pile,
        turn: 0,
        ...more,
      }),
    },
    { seats: hands.length },
  );
}

describe('own trumps', () => {
  it('gives each player a suit and its six', async () => {
    const m = await play(game, { seats: 4 });
    const s = m.state;
    expect(s.hands.flat()).toHaveLength(36);
    expect(new Set(s.trumps).size).toBe(4);
    s.trumps.forEach((t, i) => {
      expect(s.hands[i]).toContain(`6${t}`);
    });
    const v = await m.view(0);
    expect(v.cards).toEqual(s.hands[0]);
    expect(v).not.toHaveProperty('hands');
    expect(v).not.toHaveProperty('pile');
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('beats with a higher card or an own trump, then leads', async () => {
    const m = await from(['9C 6H 8D', '7S TC 8C']);
    expect(await m.refused(['take'])).toMatch(/any card/);
    expect(await m.refused(['play', '7S'])).toMatch(/in your hand/);
    await m.move(['play', '9C']);
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['play', '8C'])).toMatch(/higher card/);
    await m.move(['play', '7S']);
    expect(m.turn).toEqual([1]);
    expect((await m.view(0)).pair.map((l) => l.card)).toEqual(['9C', '7S']);
    await m.move(['play', 'TC']);
    await m.move(['play', '6H']);
    await m.move(['play', '8D']);
    expect(m.result?.winners).toEqual([0]);
  });

  it('charges more for taking own trumps', async () => {
    expect(cost('9C', 8, 'H')).toBe(3);
    expect(cost('9C', 2, 'H')).toBe(2);
    expect(cost('9H', 8, 'H')).toBe(5);
    expect(cost('AH', 8, 'H')).toBe(8);
    const m = await from(['6H 7C', '7S 8C'], '6C 7D 8D 9D KH');
    expect((await m.view(0)).peek).toHaveLength(5);
    expect((await m.view(1)).peek).toEqual([]);
    expect(await m.refused(['play', '6H'])).toMatch(/higher card/);
    await m.move(['take']);
    expect(m.state.hands[0]).toHaveLength(7);
    expect(m.state.known[0]).toHaveLength(5);
    expect(m.state.free).toBe(true);
    expect(m.turn).toEqual([1]);
  });

  it('leaves the next card to beat and drops deep cards', async () => {
    const m = await from(['6C 7C 8C', '7S 8S'], '6D 7D 8D 9D TD JD QD KD');
    await m.move(['take']);
    expect((await m.view(1)).top).toBe('TD');
    await m.move(['play', '7S']);
    await m.move(['play', '8S']);
    expect(m.result?.winners).toEqual([1]);
    const deep = await from(['6H 7C', '7S 8S'], '6D 7D 8D 9D TD JD QD KD');
    await deep.move(['play', '6H']);
    expect(deep.state.pile).toHaveLength(DEPTH);
    expect(deep.state.gone).toEqual(['6D']);
  });

  it('lets the next player lead freely after a last card beats', async () => {
    const m = await from(['9C', '7S 8S', '6C 7C'], '8C');
    await m.move(['play', '9C']);
    expect(m.state.out).toEqual([0]);
    expect(m.state.free).toBe(true);
    await m.move(['play', '7S']);
    expect(m.turn).toEqual([2]);
    await m.move(['play', '6C']);
    await m.move(['play', '7C']);
    expect(m.result?.winners).toEqual([0]);
  });

  it('draws when the last card beats the final lead', async () => {
    const m = await from(['9C', 'TC']);
    await m.move(['play', '9C']);
    expect(m.result?.winners).toEqual([]);
    const long = await from(['9C 8C', 'TC 7C 6C'], '', { moves: MOST_MOVES - 1 });
    await long.move(['play', '9C']);
    expect(long.result?.winners).toEqual([0]);
  });

  it('goes out when it can', async () => {
    const m = await from(['9C 6H', 'TC 7C 6C'], '8C');
    expect(await m.bot(0, 'hard')).toEqual(['play', '9C']);
  });
});
