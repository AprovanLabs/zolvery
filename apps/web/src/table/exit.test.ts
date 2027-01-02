import { expect, it } from 'vitest';
import type { Table } from 'zolvery/platform';
import type { Manifest } from 'zolvery/runtime';
import { exitOf, leaving } from './exit';

const table = (people: number, t: object = {}) =>
  ({
    status: 'waiting',
    host: 'p0',
    casual: true,
    match: null,
    players: Array.from({ length: people }, (_, i) => ({ id: `p${i}`, name: `P${i}` })),
    ...t,
  }) as unknown as Table;
const playing = (seats = 2, me: number | null = 0, t: object = {}) =>
  table(2, {
    status: 'playing',
    match: {
      id: 'm1',
      observation: {
        me,
        seats: Array.from({ length: seats }, (_, i) => ({ name: `P${i}`, local: i === me })),
      },
    },
    ...t,
  });

it('closes, cancels, or leaves a waiting table', () => {
  expect(exitOf(table(1), {}, 'p0')).toEqual({
    label: 'Close table',
    icon: 'close',
    action: 'leave',
  });
  expect(exitOf(table(1, { invitation: { players: 2 } }), {}, 'p0')?.label).toBe('Cancel invite');
  expect(exitOf(table(2), {}, 'p1')).toEqual({
    label: 'Leave table',
    icon: 'leave',
    action: 'leave',
  });
});

it('asks a host who leaves others behind', () => {
  expect(exitOf(table(2), {}, 'p0')?.ask?.says).toBe('P1 becomes the host.');
  expect(leaving(table(2), 'p0', 'stay.').ask?.says).toBe(
    'P1 becomes the host. To keep your seat, stay.',
  );
  const guests = table(2, {
    players: [
      { id: 'p0', name: 'P0' },
      { id: 'p1', name: 'P1', guest: true },
    ],
  });
  expect(exitOf(guests, {}, 'p0')?.ask?.says).toContain('The table closes for P1');
  // Nobody hosts a table matchmaking filled.
  expect(exitOf(table(2, { matched: true }), {}, 'p0')?.ask).toBeUndefined();
});

it('forfeits the match it was asked about', () => {
  const exit = exitOf(playing(), {}, 'p0');
  expect(exit).toMatchObject({ label: 'Forfeit', action: 'forfeit', body: { match: 'm1' } });
  expect(exit?.ask?.says).toBe('P1 wins and the game ends now.');
  expect(exitOf(playing(), { coop: true }, 'p0')?.ask?.says).toBe(
    'The game ends now for everyone at the table.',
  );
  expect(
    exitOf(playing(4), { teams: ['a', 'b'] as unknown as Manifest['teams'] }, 'p0')?.ask?.says,
  ).toContain('The other team wins');
});

it('names the other person in a real-time match matchmaking found', () => {
  const relayed = playing(4, 0, { matched: true, device: {} });
  expect(exitOf(relayed, {}, 'p1')?.ask?.says).toBe('P0 wins and the game ends now.');
  expect(
    exitOf(relayed, { teams: ['a', 'b'] as unknown as Manifest['teams'] }, 'p0')?.ask?.says,
  ).toContain('The other team wins');
});

it('cancels an invite nobody accepted instead of forfeiting', () => {
  const exit = exitOf(playing(2, 0, { invitation: { players: 2, open: [1] } }), {}, 'p0');
  expect(exit).toMatchObject({ label: 'Cancel invite', action: 'leave' });
  expect(exit?.ask?.go).toBe('Cancel invite');
});

it('offers nothing once the game is over or the seat is gone', () => {
  expect(exitOf(table(2, { status: 'over' }), {}, 'p0')).toBeNull();
  expect(exitOf(table(2), {}, 'p9')).toBeNull();
  expect(exitOf(playing(2, null), {}, 'p0')).toBeNull();
});
