// A small game and the steps of playing it, for tests of features around tables.
import { defineGame } from 'zolvery/guest';
import type { Table } from 'zolvery/platform';
import type { arena } from '../matches/testing';

/** Players take turns. `again` keeps the turn, and `secret` is hidden from everyone. */
export const rally = defineGame({
  name: 'Rally',
  description: 'Take turns counting up.',
  seats: 2,
  setup: ({ seats }) => ({ n: Array<number>(seats).fill(0), turn: 0, secret: 'hidden-hand' }),
  turn: (s) => s.turn,
  moves: {
    go(s, _, { seat }) {
      s.n[seat]++;
      s.turn = (seat + 1) % s.n.length;
    },
    again(s, _, { seat }) {
      s.n[seat] += 0.25;
    },
  },
  view: (s, seat) => ({ n: s.n, mine: seat === null ? null : s.secret }),
  end: (s) => {
    const w = s.n.findIndex((n) => n >= 3);
    return w < 0 ? null : { winners: [w] };
  },
  bot: () => ['go'],
});

export function atTable(a: Awaited<ReturnType<typeof arena>>) {
  const open = async (who = 'ann', o: object = {}): Promise<Table> =>
    (await a.as(who)('/tables', { game: 'rally', pace: 'unhurried', ...o })).body;
  const act = (who: string, t: Table, action: string, o: object = {}) =>
    a.as(who)(`/tables/${t.id}/${action}`, o);
  const see = async (who: string | null, t: Table): Promise<Table> =>
    (await a.as(who)(`/tables/${t.id}`)).body;
  const move = async (who: string, t: Table, name = 'go') => {
    const now = (await see(who, t)).match!;
    const r = await a.as(who)(`/matches/${now.id}/moves`, {
      move: [name],
      seq: now.observation.seq,
    });
    if (!r.body.ok) throw new Error(JSON.stringify(r.body));
    return see(who, t);
  };
  const started = async (o: object = {}) =>
    (await act('bob', await open('ann', o), 'join')).body as Table;
  return { open, act, see, move, started };
}
