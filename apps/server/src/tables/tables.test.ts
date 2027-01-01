import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { GAME_GONE, TABLE_BARRED, TABLE_GONE, type Table } from 'zolvery/platform';
import { ExecError } from 'zolvery/runtime';
import { MATCH_LIMITS, MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import tables from '.';
import { TABLE_LIMITS } from './service';

const race = defineGame({
  name: 'Race',
  seats: [2, 3],
  settings: { goal: { type: 'number', label: 'Goal', min: 1, max: 5, default: 2 } },
  setup: ({ seats, settings }) => ({
    n: Array<number>(seats).fill(0),
    turn: 0,
    goal: Number(settings.goal),
    secret: 'hidden',
  }),
  turn: (s) => s.turn,
  moves: {
    go(s, _, { seat }) {
      s.n[seat]++;
      s.turn = (seat + 1) % s.n.length;
    },
  },
  view: (s, seat) => ({ n: s.n, seat }),
  end: (s) => {
    const w = s.n.findIndex((n) => n >= s.goal);
    return w < 0 ? null : { winners: [w] };
  },
  bot: () => ['go'],
  boards: {
    wins: {
      title: 'Wins',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans > 1 && f.won,
      score: () => 1,
    },
    best: { title: 'Best', score: (s, f) => s.n[f.seat] },
  },
});
const duel = defineGame({ ...race, seats: 2 } as any);
const solo = defineGame({ name: 'Solo', setup: () => ({}), moves: {} });

let a: Awaited<ReturnType<typeof arena>>;
beforeEach(async () => {
  a = await arena({ race, duel, solo }, ['ann', 'bob', 'cy'], [tables, moderation]);
});
afterEach(async () => {
  vi.useRealTimers();
  await a.close();
});

const open = async (who = 'ann', game = 'race'): Promise<Table> =>
  (await a.as(who)('/tables', { game, casual: false })).body;
const act = (who: string, t: Table, action: string, o: object = {}) =>
  a.as(who)(`/tables/${t.id}/${action}`, o);
const see = async (who: string | null, t: Table): Promise<Table> =>
  (await a.as(who)(`/tables/${t.id}`)).body;
const go = (who: string, t: Table) =>
  a.as(who)(`/matches/${t.match!.id}/moves`, { move: ['go'], seq: t.match!.observation.seq });

it('plays an online-only game at tables, with bots, and nowhere else', async () => {
  await a.publish('only', defineGame({ ...race, onlineOnly: true } as any));
  const ann = a.as('ann');
  expect((await ann('/matches', { game: 'only' })).status).toBe(400);
  const t = (await ann('/tables', { game: 'only', direct: false })).body as Table;
  await act('ann', t, 'setup', { bots: { strength: 'easy', seats: 3 } });
  const on = (await act('ann', t, 'start')).body as Table;
  expect(on.match!.observation.seats.map((s) => s.bot)).toEqual([false, true, true]);
});

async function started(game = 'duel') {
  const t = await open('ann', game);
  return (await act('bob', t, 'join')).body as Table;
}

function watch(who: string | null, id: string, origin?: string) {
  const headers: Record<string, string> = {};
  if (who) headers.cookie = a.cookies[who];
  if (origin) headers.origin = origin;
  const ws = new WebSocket(`${a.url.replace('http', 'ws')}/api/live?table=${id}`, {
    headers,
  } as any);
  const seen: Table[] = [];
  const raw: string[] = [];
  ws.onmessage = (e) => {
    raw.push(e.data);
    if (e.data !== 'pong') seen.push(JSON.parse(e.data));
  };
  const closed = new Promise<number>((r) => {
    ws.onclose = (e) => r(e.code);
    ws.onerror = () => r(-1);
  });
  const until = (ok: (t: Table) => boolean) =>
    vi.waitFor(() => {
      const t = seen.at(-1);
      expect(t && ok(t)).toBe(true);
      return t!;
    });
  return { ws, seen, raw, closed, until };
}

it('gathers players, starts, and plays a rematch', async () => {
  expect((await a.as(null)('/tables', { game: 'race' })).status).toBe(401);
  expect((await a.as('ann')('/tables', { game: 'solo' })).status).toBe(400);
  const t = await open();
  expect(t).toMatchObject({ status: 'waiting', host: a.ids.ann, ranked: true, match: null });
  expect((await open()).id).toBe(t.id);
  expect((await act('ann', t, 'start')).status).toBe(409);

  await act('bob', t, 'join');
  expect((await act('bob', t, 'join')).body.players).toHaveLength(2);
  expect((await act('bob', t, 'start')).status).toBe(403);
  expect((await act('bob', t, 'settings', { settings: { goal: 1 } })).status).toBe(403);
  expect((await act('ann', t, 'settings', { settings: { goal: 9 } })).status).toBe(400);
  await act('ann', t, 'settings', { settings: { goal: 1 } });
  expect((await act('cy', t, 'start')).status).toBe(403);

  const on = (await act('ann', t, 'start')).body as Table;
  expect(on.status).toBe('playing');
  expect(on.match!.observation.state).toEqual({ n: [0, 0], seat: 0 });
  expect((await see(null, t)).match!.observation.state).toEqual({ n: [0, 0], seat: null });
  expect((await act('cy', t, 'join')).status).toBe(409);
  expect((await act('bob', t, 'leave')).status).toBe(409);
  expect((await a.as('ann')('/tables')).body).toEqual([
    { id: t.id, game: 'race', status: 'playing', others: ['Bob'], myTurn: true },
  ]);

  await go('ann', on);
  expect((await see('bob', t)).status).toBe('over');
  const asked = (await act('bob', t, 'rematch')).body as Table;
  expect(asked.status).toBe('over');
  expect(asked.players.map((p) => p.ready)).toEqual([false, true]);
  const again = (await act('ann', t, 'rematch')).body as Table;
  expect(again.status).toBe('playing');
  expect(again.match!.id).not.toBe(on.match!.id);
  expect(again.match!.observation).toMatchObject({ me: 1, settings: { goal: 1 } });
  expect((await act('ann', t, 'forfeit', { match: on.match!.id })).status).toBe(409);
});

it('starts when full and lets ready players go on without the rest', async () => {
  const t = await open();
  await act('bob', t, 'join');
  const on = (await act('cy', t, 'join')).body as Table;
  expect(on.status).toBe('playing');
  const over = (await act('cy', t, 'forfeit', { match: on.match!.id })).body as Table;
  expect(over.match!.observation.result).toEqual({
    winners: [0, 1],
    forfeit: 2,
  });
  expect((await act('ann', t, 'start')).status).toBe(409);
  await act('ann', t, 'rematch');
  await act('bob', t, 'rematch');
  const next = (await act('bob', t, 'start')).body as Table;
  expect(next.players.map((p) => p.name)).toEqual(['Bob', 'Ann']);
});

it('passes the host on and closes empty tables', async () => {
  const t = await open();
  await act('bob', t, 'join');
  expect((await act('ann', t, 'leave')).body).toBeNull();
  expect((await see('bob', t)).host).toBe(a.ids.bob);
  await act('bob', t, 'leave');
  expect((await a.as('bob')(`/tables/${t.id}`)).status).toBe(404);
});

it('records forfeits and counts them only where a board asks', async () => {
  const t = await started();
  const over = (await act('ann', t, 'forfeit', { match: t.match!.id })).body as Table;
  expect(over.match!.observation).toMatchObject({
    turn: [],
    result: { winners: [1], forfeit: 0 },
  });
  const board = async (id: string) => (await a.as(null)(`/games/duel/boards/${id}`)).body.rows;
  expect(await board('wins')).toMatchObject([{ name: 'Bob', value: 1 }]);
  expect(await board('best')).toEqual([]);
  const matches = a.app.services.get(MATCHES);
  expect((await matches.history(a.ids.ann)).matches[0]).toMatchObject({
    won: false,
    forfeited: true,
  });
  expect((await matches.history(a.ids.bob)).matches[0].forfeited).toBeUndefined();
});

it('lets waiting players claim after a while', async () => {
  const t = await started();
  const o = { match: t.match!.id };
  expect(t.claim).toMatchObject({ player: a.ids.ann });
  expect((await see('ann', t)).claim).toBeNull();
  expect((await act('bob', t, 'claim', o)).status).toBe(409);
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + TABLE_LIMITS.claimMs + 1000 });
  expect((await act('ann', t, 'claim', o)).status).toBe(409);
  const over = (await act('bob', t, 'claim', o)).body as Table;
  expect(over.match!.observation.result).toEqual({ winners: [1], forfeit: 0 });
});

it('lets waiting players carry on in games that allow it', async () => {
  await a.publish(
    'past',
    defineGame({
      ...duel,
      serverHosted: true,
      carryOn: {
        after: 30,
        play(s: any, [absent]: number[]) {
          s.turn = (absent + 1) % s.n.length;
        },
      },
    } as any),
  );
  const t = await started('past');
  const o = { match: t.match!.id };
  expect(t.claim).toMatchObject({ player: a.ids.ann, carryOn: true });
  expect(t.claim!.at - Date.now()).toBeLessThanOrEqual(30_000);
  expect((await act('bob', t, 'claim', o)).status).toBe(409);
  const forged = await a.as('bob')(`/matches/${o.match}/moves`, { move: ['~carryOn'], seq: 0 });
  expect(forged.body.ok).not.toBe(true);
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31_000 });
  const on = (await act('bob', t, 'claim', o)).body as Table;
  expect(on.status).toBe('playing');
  expect(on.match!.observation).toMatchObject({ result: null, turn: [1], seq: 1 });
  expect(on.claim).toBeNull();
  expect((await act('bob', t, 'claim', o)).status).toBe(409);
  const matches = a.app.services.get(MATCHES);
  expect(await matches.log(o.match)).toEqual([{ seat: 1, move: ['~carryOn'] }]);
  expect((await matches.carryOn(o.match, a.ids.ann, 0)).ok).toBe(false);
});

it('pushes each player their own view and survives reconnecting', async () => {
  const t = await open('ann', 'duel');
  const ann = watch('ann', t.id);
  await ann.until((x) => x.players[0].here);
  await act('bob', t, 'join');
  await ann.until((x) => x.status === 'playing' && !x.players[1].here);
  const bob = watch('bob', t.id);
  const on = await ann.until((x) => x.players[1].here);
  expect((await bob.until(() => true)).match!.observation.state.seat).toBe(1);

  await go('ann', on);
  await bob.until((x) => x.match!.observation.seq === 1);
  bob.ws.send('ping');
  await vi.waitFor(() => expect(bob.raw).toContain('pong'));
  bob.ws.close();
  expect(await bob.closed).toBe(1000);
  await ann.until((x) => !x.players[1].here);

  const back = watch('bob', t.id);
  expect((await back.until(() => true)).match!.observation).toMatchObject({ seq: 1, turn: [1] });
  expect(ann.raw.join()).not.toContain('hidden');

  back.ws.send('x'.repeat(500));
  expect(await back.closed).toBe(1009);
  expect(await watch(null, 'nope').closed).toBe(TABLE_GONE);
  expect(await watch('ann', t.id, 'https://evil.test').closed).not.toBe(1000);
});

it('forgets deleted players', async () => {
  const t = await started();
  const ann = watch('ann', t.id);
  await ann.until(() => true);
  await a.remove('bob');
  const left = await ann.until((x) => x.players.length === 1);
  expect(left).toMatchObject({ status: 'over', match: null });
  await a.remove('ann');
  expect(await a.app.store.all('SELECT * FROM tables')).toEqual([]);
});

it('expires idle tables and caps how many one player opens', async () => {
  const t = await open();
  for (let i = 1; i < TABLE_LIMITS.perPlayer; i++) {
    await a.publish(`g${i}`, race);
    await open('ann', `g${i}`);
  }
  expect((await a.as('ann')('/tables', { game: 'duel' })).status).toBe(409);
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + TABLE_LIMITS.idleMs + 1000 });
  expect((await a.as(null)(`/tables/${t.id}`)).status).toBe(404);
});

it('tells players when the leaderboards start over mid-game', async () => {
  const t = await started();
  const o = { match: t.match!.id };
  expect((await act('ann', t, 'rematch')).status).toBe(409);
  const ann = watch('ann', t.id);
  await ann.until((x) => x.ranked && !x.reset);
  const next = await a.publish('duel', duel);
  await a.app.store.tx(async () => a.app.services.get(MATCHES).unrank('duel'));
  const told = await ann.until((x) => x.reset);
  expect(told).toMatchObject({
    status: 'playing',
    ranked: false,
    version: next.version,
    match: { id: o.match, ranked: false },
  });
  expect((await go('ann', told)).body.ok).toBe(true);
  const asked = (await act('bob', t, 'rematch')).body as Table;
  expect(asked.match!.id).toBe(o.match);
  const fresh = (await act('ann', t, 'rematch')).body as Table;
  expect(fresh).toMatchObject({ ranked: true, reset: false, match: { version: next.version } });
  expect((await a.app.services.get(MATCHES).get(o.match))!.status).toBe('closed');

  await a.app.services.get(MATCHES).unrank('duel');
  await act('ann', t, 'rematch');
  const over = (await act('ann', t, 'forfeit', { match: fresh.match!.id })).body as Table;
  expect(over).toMatchObject({ status: 'over', reset: true });
  expect(over.players.some((p) => p.ready)).toBe(false);
});

it('closes every table of a deleted game', async () => {
  const on = await started();
  const idle = await open('cy', 'duel');
  const kept = await open('cy', 'race');
  const watchers = [watch('ann', on.id), watch('cy', idle.id)];
  for (const w of watchers) await w.until(() => true);
  await a.app.store.tx(async () => {
    await a.app.services.get(MATCHES).drop('duel');
    a.unpublish('duel');
  });
  for (const w of watchers) expect(await w.closed).toBe(GAME_GONE);
  expect((await a.app.services.get(MATCHES).get(on.match!.id))!.status).toBe('closed');
  expect(await a.app.store.all('SELECT id FROM tables')).toEqual([{ id: kept.id }]);
  expect((await a.as('ann')('/tables')).body).toEqual([]);
});

const hide = (who: string, hidden = true) =>
  a.as('mod')('/moderation/act', { target: { kind: 'player', player: a.ids[who] }, hidden });
const block = (who: string, other: string, blocked = true) =>
  a.as(who)(`/blocks/${a.ids[other]}`, { blocked });
const peek = (who: string, t: Table) => a.as(who)(`/tables/${t.id}`);

it('takes hidden players off every table', async () => {
  const on = await started();
  const idle = await open('bob', 'race');
  await act('cy', idle, 'join');
  const elsewhere = await open('cy', 'duel');
  const ann = watch('ann', on.id);
  const bob = watch('bob', on.id);
  const peeking = watch('bob', elsewhere.id);
  for (const w of [ann, bob, peeking]) await w.until(() => true);

  expect((await hide('bob')).status).toBe(200);
  expect(await bob.closed).toBe(TABLE_BARRED);
  expect(await peeking.closed).toBe(TABLE_BARRED);
  expect(await ann.until((x) => x.status === 'over')).toMatchObject({
    match: null,
    left: ['Former player'],
    players: [{ name: 'Ann' }],
  });
  expect((await a.app.services.get(MATCHES).get(on.match!.id))!.status).toBe('closed');
  expect(await see('cy', idle)).toMatchObject({ host: a.ids.cy, players: [{ ready: true }] });
  expect((await peek('bob', idle)).status).toBe(403);
  expect((await act('bob', idle, 'join')).status).toBe(403);
  expect((await a.as('bob')('/tables', { game: 'race' })).status).toBe(403);
  expect((await a.as('bob')('/tables')).body).toEqual([]);

  await hide('bob', false);
  expect((await act('bob', idle, 'join')).status).toBe(200);
});

it('keeps blocked players apart in both directions', async () => {
  const t = await open('ann');
  const mine = await open('bob', 'duel');
  const peeking = watch('bob', t.id);
  await peeking.until(() => true);
  await block('ann', 'bob');
  expect(await peeking.closed).toBe(TABLE_BARRED);
  expect(await peek('bob', t)).toEqual({
    status: 403,
    body: { error: "You can't join this table." },
  });
  expect((await act('bob', t, 'join')).status).toBe(403);
  expect((await peek('ann', mine)).body.error).toContain('You blocked');
  expect((await act('ann', mine, 'join')).status).toBe(403);

  // A third player's table keeps them apart too.
  const third = await open('cy');
  await act('bob', third, 'join');
  expect((await act('ann', third, 'join')).status).toBe(403);

  await block('ann', 'bob', false);
  expect((await act('bob', t, 'join')).status).toBe(200);
});

it('counts blocking during a shared match as the blocker forfeiting', async () => {
  const on = await started();
  const ann = watch('ann', on.id);
  const bob = watch('bob', on.id);
  for (const w of [ann, bob]) await w.until(() => true);
  const target = { kind: 'player', player: a.ids.bob };
  await a.as('ann')('/reports', { target, reason: 'harassment', block: true });
  expect(await ann.closed).toBe(TABLE_BARRED);
  expect(await bob.until((x) => x.status === 'over')).toMatchObject({
    host: a.ids.bob,
    match: { observation: { result: { winners: [1], forfeit: 0 } } },
    left: ['Ann'],
  });
  const matches = a.app.services.get(MATCHES);
  expect((await matches.history(a.ids.ann)).matches[0]).toMatchObject({
    won: false,
    forfeited: true,
  });
  expect((await a.as(null)('/games/duel/boards/wins')).body.rows).toMatchObject([
    { name: 'Bob', value: 1 },
  ]);
  expect((await a.as('ann')('/tables')).body).toEqual([]);
});

it('keeps a conceded forfeit through busy rules and restarts', async () => {
  const matches = a.app.services.get(MATCHES);
  const on = await started();
  const id = on.match!.id;
  const rules = await matches.rules((await matches.get(id))!.version);
  const was = MATCH_LIMITS.retryMs;
  MATCH_LIMITS.retryMs = 20;
  try {
    // A move already under way loses to the forfeit.
    const call = rules.call.bind(rules);
    const spy = vi.spyOn(rules, 'call').mockImplementationOnce(async (op, input) => {
      await matches.concede(id, a.ids.ann);
      await matches.concede(id, a.ids.bob);
      return call(op, input);
    });
    spy.mockRejectedValueOnce(new ExecError('busy', 'The server is busy'));
    const moving = matches.move(id, a.ids.ann, ['go']);
    expect((await moving).ok).toBe(false);
    await expect(matches.forfeit(id, a.ids.bob)).rejects.toThrow('over');
    await vi.waitFor(async () => expect((await matches.get(id))!.status).toBe('finished'));
    expect((await matches.get(id))!.result).toEqual({ winners: [1], forfeit: 0 });
    expect((await a.as(null)('/games/duel/boards/wins')).body.rows).toHaveLength(1);

    // Left over from before a restart, and never scorable.
    const next = (await started()).match!.id;
    await a.app.store.run('UPDATE matches SET conceded = 1 WHERE id = ?', next);
    spy.mockRejectedValue(new ExecError('busy', 'The server is busy'));
    await matches.sweep();
    await vi.waitFor(async () => expect((await matches.get(next))!.status).toBe('finished'));
    expect((await matches.get(next))!.result).toEqual({ winners: [0], forfeit: 1 });
    spy.mockRestore();
  } finally {
    MATCH_LIMITS.retryMs = was;
  }
});

it('stops sending to a socket whose session ended', async () => {
  const t = await started();
  const w = watch('ann', t.id);
  await w.until((x) => x.match?.observation.me === 0);
  const before = w.seen.length;
  expect((await a.as('ann')('/auth/signout', {})).status).toBe(200);
  await go('bob', t);
  await act('bob', t, 'forfeit', { match: t.match!.id });
  await w.closed;
  expect(w.seen).toHaveLength(before);
});

it('ignores refused actions from outsiders', async () => {
  const t = await started();
  const w = watch('ann', t.id);
  await w.until((x) => x.status === 'playing');
  const before = w.seen.length;
  expect((await act('cy', t, 'forfeit', { match: t.match!.id })).status).toBe(403);
  w.ws.send('ping');
  await vi.waitFor(() => expect(w.raw).toContain('pong'));
  expect(w.seen).toHaveLength(before);
  w.ws.close();
});

it('caps guest sockets from one address', async () => {
  await a.close();
  a = await arena({ duel }, ['ann', 'bob'], [tables, moderation], undefined, true);
  const t = await started();
  const all = Array.from({ length: TABLE_LIMITS.guestSocketsPerClient }, () => watch(null, t.id));
  await Promise.all(all.map((w) => w.until(() => true)));
  expect(await watch(null, t.id).closed).toBe(-1);
  const seated = watch('ann', t.id);
  await seated.until(() => true);
  all[0].ws.close();
  await all[0].closed;
  const next = watch(null, t.id);
  await next.until(() => true);
  for (const w of [...all, seated, next]) w.ws.close();
});
