import { afterEach, beforeEach, expect, it } from 'vitest';
import { defineGame, teamWins } from 'zolvery/guest';
import type { Table } from 'zolvery/platform';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import tables from '.';
import { atTable, rally } from './testing';

const pairs = defineGame({
  name: 'Pairs',
  seats: [2, 6],
  teams: 2,
  setup: ({ seats }) => ({ seats, won: -1 }),
  turn: () => 0,
  moves: {
    win(s: { won: number }) {
      s.won = 0;
    },
  },
  end: (s) => (s.won < 0 ? null : teamWins(s.won, s.seats)),
  bot: () => ['win'],
  boards: {
    wins: { title: 'Wins', keep: 'sum', when: (_, f) => f.humans > 1 && f.won, score: () => 1 },
  },
});

let a: Awaited<ReturnType<typeof arena>>;
let at: ReturnType<typeof atTable>;
beforeEach(async () => {
  a = await arena({ pairs, rally }, ['ann', 'bob', 'cy', 'dee'], [tables, moderation]);
  at = atTable(a);
});
afterEach(() => a.close());

const open = (o: object = {}) =>
  at.open('ann', { game: 'pairs', pace: 'live', direct: false, ...o });
const act = async (who: string, t: Table, action: string, o: object = {}) =>
  (await at.act(who, t, action, o)).body as Table;
const teams = (t: Table) =>
  Object.fromEntries(t.players.map((p) => [p.name.toLowerCase(), p.team]));
const seats = (t: Table) => t.match!.observation.seats.map((s) => s.name.toLowerCase());

it('lets friends team up and fills the gaps with bots', async () => {
  const t = await open();
  expect(t.bots).toEqual({ strength: 'medium', seats: 2 });
  expect(teams(await act('bob', t, 'join'))).toEqual({ ann: 0, bob: 1 });
  const grown = await act('bob', t, 'team', { team: 0 });
  expect(teams(grown)).toEqual({ ann: 0, bob: 0 });
  expect(grown.bots?.seats).toBe(4);
  expect(teams(await act('cy', t, 'join'))).toEqual({ ann: 0, bob: 0, cy: 1 });
  expect((await at.act('bob', t, 'team', { team: 0, player: a.ids.cy })).status).toBe(403);
  expect((await at.act('bob', t, 'team', { shuffle: true })).status).toBe(403);
  expect((await at.act('bob', t, 'team', { team: 2 })).status).toBe(400);
  const on = await act('ann', t, 'start');
  expect(seats(on)).toEqual(['ann', 'cy', 'bob', 'bot']);
  expect((await at.act('bob', on, 'team', { team: 1 })).status).toBe(409);
  const over = await act('bob', on, 'forfeit', { match: on.match!.id });
  expect(over.match!.observation.result).toEqual({ winners: [1, 3], forfeit: 2 });

  // A rematch keeps the teams and moves the first seat along within each.
  for (const who of ['ann', 'bob', 'cy']) await act(who, t, 'rematch', { ready: true });
  const again = await at.see('ann', t);
  expect(seats(again)).toEqual(['bob', 'cy', 'ann', 'bot']);
  await act('ann', t, 'forfeit', { match: again.match!.id });
  await act('bob', t, 'rematch', { ready: true });
  const moved = await act('ann', t, 'team', { team: 1, player: a.ids.bob });
  expect(teams(moved)).toEqual({ ann: 0, bob: 1, cy: 1 });
  expect(moved.players.some((p) => p.ready)).toBe(false);
  const mixed = await act('ann', t, 'team', { shuffle: true });
  expect(mixed.players.filter((p) => p.team === 0)).toHaveLength(2);
});

it('keeps ranked teams even by trading places', async () => {
  const t = await open({ casual: false });
  expect(t.bots).toBeNull();
  await act('bob', t, 'join');
  expect(teams(await act('ann', t, 'team', { team: 1 }))).toEqual({ ann: 1, bob: 0 });
  await act('cy', t, 'join');
  expect((await at.act('ann', t, 'start')).status).toBe(409);
  const four = await act('dee', t, 'join');
  expect(teams(four)).toEqual({ ann: 1, bob: 0, cy: 0, dee: 1 });
  const traded = await act('ann', t, 'team', { team: 0, with: a.ids.bob });
  expect(teams(traded)).toEqual({ ann: 0, bob: 1, cy: 0, dee: 1 });
  const on = await act('ann', t, 'start');
  expect(seats(on)).toEqual(['ann', 'bob', 'cy', 'dee']);
  // Only the other team may claim a forfeit.
  expect((await at.see('cy', t)).claim).toBeNull();
  expect((await at.see('bob', t)).claim).toMatchObject({ player: a.ids.ann });
  await at.move('ann', on, 'win');
  const matches = a.app.services.get(MATCHES);
  expect((await matches.history(a.ids.cy)).matches[0].won).toBe(true);
  expect((await matches.history(a.ids.bob)).matches[0].won).toBe(false);
});

it('waits for the host when a team table fills', async () => {
  await a.publish('four', defineGame({ ...pairs, seats: 4 } as any));
  const t = await open({ game: 'four' });
  for (const who of ['bob', 'cy', 'dee']) await act(who, t, 'join');
  expect((await at.see('ann', t)).status).toBe('waiting');
  const plain = await open({ game: 'rally' });
  expect(plain.players[0].team).toBeUndefined();
  expect((await at.act('ann', plain, 'team', { team: 0 })).status).toBe(400);
});

it('rounds an odd count up to even teams', async () => {
  const t = await open();
  const sized = await act('ann', t, 'setup', { bots: { strength: 'easy', seats: 5 } });
  expect(sized.bots).toEqual({ strength: 'easy', seats: 6 });
  expect((await at.act('ann', t, 'setup', { bots: { strength: 'easy', seats: 9 } })).status).toBe(
    400,
  );
});
