import { expect, it } from 'vitest';
import type { Table } from 'zolvery/platform';
import type { Manifest } from 'zolvery/runtime';
import { addBot, dropBot, heir, openSeats, seatingOf, takesBots } from './seating';

const game = (min: number, max: number) =>
  ({ seats: { min, max }, hasBot: true }) as unknown as Manifest;
const table = (people: number, t: object = {}) =>
  ({
    casual: true,
    bots: null,
    players: Array.from({ length: people }, (_, i) => ({
      id: `p${i}`,
      name: `P${i}`,
      here: true,
      ready: false,
    })),
    ...t,
  }) as unknown as Table;
const bots = (seats: number) => ({ bots: { strength: 'hard', seats } });

it('counts the seats at a table', () => {
  expect(seatingOf(game(3, 6), table(1))).toEqual({
    people: 1,
    most: 6,
    free: 5,
    need: 2,
    bots: 0,
    lone: false,
    gathers: true,
    fixed: false,
  });
  expect(seatingOf(game(1, 2), table(1)).fixed).toBe(true);
  expect(seatingOf(game(2, 6), table(1, { invitation: { players: 4 } })).free).toBe(3);
  expect(seatingOf(game(2, 6), table(1, bots(4)))).toMatchObject({
    need: 0,
    bots: 3,
    gathers: false,
  });
  const invited = { invitation: { players: 4 } };
  expect(seatingOf(game(2, 6), table(2, invited)).gathers).toBe(true);
  expect(seatingOf(game(2, 6), table(4, invited)).gathers).toBe(false);
  expect(seatingOf(game(2, 6), table(1, { ...invited, ...bots(4) })).gathers).toBe(false);
});

it('draws a few open seats and counts the rest', () => {
  expect(openSeats(game(2, 6), table(2), false)).toEqual({ drawn: 1, more: 0 });
  expect(openSeats(game(6, 8), table(1), false)).toEqual({ drawn: 4, more: 1 });
  expect(openSeats(game(2, 2), table(2), false)).toEqual({ drawn: 0, more: 0 });
  expect(openSeats(game(2, 6), table(1), true)).toEqual({ drawn: 1, more: 0 });
  expect(openSeats(game(2, 6), table(1, { invitation: { players: 4 } }), true).drawn).toBe(3);
  expect(openSeats(game(2, 6), table(1, bots(3)), false, true).drawn).toBe(1);
  expect(openSeats(game(2, 6), table(1, bots(3)), false).drawn).toBe(0);
  expect(openSeats(game(2, 6), table(1, bots(6)), false, true).drawn).toBe(0);
});

it('adds computer players one at a time', () => {
  expect(takesBots(game(2, 4), table(1))).toBe(true);
  expect(takesBots(game(2, 4), table(1, { casual: false }))).toBe(false);
  expect(addBot(game(2, 4), table(1))).toEqual({ strength: 'medium', seats: 2 });
  expect(addBot(game(5, 8), table(1), 'easy')).toEqual({ strength: 'easy', seats: 5 });
  expect(addBot(game(2, 6), table(1, { invitation: { players: 4 } }))?.seats).toBe(4);
  expect(addBot(game(2, 4), table(1, bots(2)))).toEqual({ strength: 'hard', seats: 3 });
  expect(addBot(game(2, 4), table(3, bots(2)))?.seats).toBe(4);
  expect(addBot(game(2, 4), table(1, bots(4)))).toBeNull();
});

it('removes computer players, and all of them once too few remain', () => {
  expect(dropBot(game(2, 6), table(1, bots(3)))).toEqual({ strength: 'hard', seats: 2 });
  expect(dropBot(game(2, 6), table(1, bots(2)))).toBeNull();
  expect(dropBot(game(2, 6), table(2, bots(3)))).toBeNull();
  expect(dropBot(game(4, 6), table(1, bots(4)))).toBeNull();
  expect(dropBot(game(2, 6), table(1))).toBeNull();
});

it('names who hosts after the host leaves', () => {
  const t = table(3);
  t.players[1].guest = true;
  expect(heir(t, 'p0')?.id).toBe('p2');
  t.players[2].guest = true;
  expect(heir(t, 'p0')).toBeNull();
  expect(heir({ ...t, pace: 'unhurried' }, 'p0')?.id).toBe('p1');
});

it('keeps inviting first and waits for the host where teams play', () => {
  const teams = { ...game(4, 4), teams: ['Blue', 'Orange'] } as Manifest;
  expect(seatingOf(teams, table(1, bots(4)))).toMatchObject({ lone: true, gathers: true });
  expect(seatingOf(teams, table(2, bots(4)))).toMatchObject({ lone: false, gathers: false });
  expect(seatingOf(teams, table(4)).fixed).toBe(false);
  const wide = { ...game(2, 6), teams: ['Blue', 'Orange'] } as Manifest;
  expect(seatingOf(wide, table(3)).need).toBe(1);
});
