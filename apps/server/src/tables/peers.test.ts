import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import type { PeerEvent, Table } from 'zolvery/platform';
import { rewrite } from '../auth/testing';
import { MATCH_LIMITS, MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import tables from '.';
import { PEER_TIMING, stunServers } from './peers';

const race = defineGame({
  name: 'Race',
  seats: 3,
  setup: ({ seats }) => ({ n: Array<number>(seats).fill(0), turn: 0, secret: 'hidden' }),
  turn: (s) => s.turn,
  moves: {
    go(s, _, { seat }) {
      s.n[seat]++;
      s.turn = (seat + 1) % s.n.length;
    },
  },
  view: (s, seat) => ({ n: s.n, seat }),
  end: (s) => {
    const w = s.n.findIndex((n) => n >= 2);
    return w < 0 ? null : { winners: [w] };
  },
  bot: () => ['go'],
  boards: { wins: { title: 'Wins', keep: 'sum', when: (_, f) => f.won, score: () => 1 } },
});

// Seat 0 opens, the bot plays 120 moves, and seat 0 finishes.
const lap = defineGame({
  name: 'Lap',
  seats: 2,
  setup: () => ({ n: 0 }),
  turn: (s) => (s.n === 0 || s.n > 120 ? 0 : 1),
  moves: {
    go(s) {
      s.n++;
    },
  },
  end: (s) => (s.n > 121 ? { winners: [0] } : null),
  bot: () => ['go'],
});

const past = {
  ...race,
  carryOn: {
    after: 30,
    play(s: any, [absent]: number[]) {
      s.turn = (absent + 1) % s.n.length;
    },
  },
} as any;
const wait = () => vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31_000 });
/** A game published while games could still ask to stay on the server. */
async function legacy() {
  const g = await a.publish('kept', { ...race, serverHosted: true } as any);
  Object.assign(g.manifest, { serverHosted: true });
}

let a: Awaited<ReturnType<typeof arena>>;
const timing = { ...PEER_TIMING };
beforeEach(async () => {
  Object.assign(PEER_TIMING, { graceMs: 50, relayMs: 300 });
  a = await arena({ race, lap, past }, ['ann', 'bob', 'cy', 'dee'], [tables, moderation]);
});
afterEach(async () => {
  vi.useRealTimers();
  Object.assign(PEER_TIMING, timing);
  await a.close();
});

const open = async (who = 'ann', o: object = {}): Promise<Table> =>
  (await a.as(who)('/tables', { game: 'race', ...o })).body;
const act = (who: string, t: Table, action: string, o: object = {}) =>
  a.as(who)(`/tables/${t.id}/${action}`, o);
const see = async (who: string | null, t: Table): Promise<Table> =>
  (await a.as(who)(`/tables/${t.id}`)).body;

function device(who: string, t: Table) {
  const peer = `device-${who}-${Math.random().toString(36).slice(2)}`;
  const ws = new WebSocket(`${a.url.replace('http', 'ws')}/api/live?table=${t.id}&peer=${peer}`, {
    headers: { cookie: a.cookies[who] },
  } as any);
  let last: Table | undefined;
  const events: PeerEvent[] = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.peer) events.push(m.peer);
    else last = m;
  };
  const until = (ok: (t: Table) => boolean) =>
    vi.waitFor(() => {
      expect(last && ok(last)).toBe(true);
      return last!;
    });
  const call = (action: string, o: object = {}, at = last!) =>
    a.as(who)(`/tables/${t.id}/peer/${action}`, {
      match: at.match!.id,
      term: at.peers!.term,
      peer,
      ...o,
    });
  const event = <K extends PeerEvent['kind']>(kind: K) =>
    vi.waitFor(() => {
      const e = events.find((x) => x.kind === kind);
      expect(e).toBeDefined();
      events.splice(events.indexOf(e!), 1);
      return e as Extract<PeerEvent, { kind: K }>;
    });
  return { ws, until, call, event, events };
}

async function started(game = 'race') {
  const t = await open('ann', { game });
  const ann = device('ann', t);
  await ann.until(() => true);
  const bob = device('bob', t);
  await act('bob', t, 'join');
  const cy = device('cy', t);
  await act('cy', t, 'join');
  for (const d of [ann, bob, cy]) await d.until((x) => x.peers?.host === a.ids.ann);
  return { t, ann, bob, cy };
}

const sdp =
  'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
const offer = { link: 'link-0001', kind: 'offer', sdp };

it('lets one device run a casual match that never counts', async () => {
  const { t, ann, bob } = await started();
  expect(t).toMatchObject({ casual: true, ranked: false, bots: null });
  expect((await see(null, t)).peers).toBeUndefined();
  expect((await see('dee', t)).peers).toBeUndefined();
  expect((await bob.call('claim')).status).toBe(403);
  expect((await ann.call('commit', { seat: 0, move: ['go'], seq: 0 })).status).toBe(409);
  expect((await ann.call('claim')).body.match.state.secret).toBe('hidden');

  expect((await ann.call('commit', { seat: 7, move: ['go'], seq: 0 })).status).toBe(400);
  expect((await ann.call('commit', { seat: 0, move: 'go', seq: 0 })).status).toBe(400);
  expect((await ann.call('commit', { seat: 0, move: ['go'], seq: 0 })).body).toEqual({ seq: 1 });
  expect((await ann.call('commit', { seat: 0, move: ['go'], seq: 0 })).body).toEqual({ seq: 1 });
  for (let seq = 1; seq < 4; seq++)
    expect((await ann.call('commit', { seat: seq % 3, move: ['go'], seq })).status).toBe(200);
  const over = await bob.until((x) => x.status === 'over');
  expect(over).toMatchObject({ ranked: false, reset: false });
  expect((await a.as(null)('/games/race/boards/wins')).body.rows).toEqual([]);
  expect((await a.app.services.get(MATCHES).history(a.ids.ann)).played).toBe(0);
});

it('passes signals only between the host and seated players', async () => {
  const { t, ann, bob, cy } = await started();
  const at = await ann.until(() => true);
  expect((await bob.call('signal', { to: a.ids.ann, signal: offer })).status).toBe(200);
  expect(await ann.event('signal')).toMatchObject({ from: a.ids.bob, signal: offer });
  expect((await bob.call('signal', { to: a.ids.cy, signal: offer })).status).toBe(403);
  expect((await ann.call('signal', { to: a.ids.bob, signal: offer })).status).toBe(400);
  const video = { ...offer, sdp: `${sdp}m=video 9 UDP/TLS/RTP/SAVPF 96\r\n` };
  expect((await bob.call('signal', { to: a.ids.ann, signal: video })).status).toBe(400);
  expect(
    (await bob.call('signal', { to: a.ids.ann, signal: offer, peer: 'someone-else' })).status,
  ).toBe(403);
  const dee = device('dee', t);
  await dee.until(() => true);
  expect((await dee.call('signal', { to: a.ids.ann, signal: offer }, at)).status).toBe(403);
  expect(cy.events).toEqual([]);
});

it('relays moves sent to the server and takes over from a silent host', async () => {
  const { t, ann, bob } = await started();
  await ann.call('claim');
  const id = (await see('ann', t)).match!.id;
  const send = (who: string, seq: number) =>
    a.as(who)(`/matches/${id}/moves`, { move: ['go'], seq });

  let sent = send('bob', 0);
  let r = await ann.event('relay');
  expect(r).toMatchObject({ seat: 1, seq: 0 });
  await ann.call('answer', { relay: r.id, reason: "It's not your turn" });
  expect((await sent).body).toMatchObject({ ok: false, reason: "It's not your turn" });

  sent = send('ann', 0);
  r = await ann.event('relay');
  await ann.call('commit', { seat: 0, move: r.move, seq: 0, relay: r.id });
  expect((await sent).body).toMatchObject({ ok: true, match: { observation: { seq: 1 } } });

  // No answer: the server applies the move and picks another host.
  expect((await send('bob', 1)).body.ok).toBe(true);
  await bob.until((x) => x.peers?.host === a.ids.bob);
});

it('hands the match on when the host goes away', async () => {
  const { t, ann, bob, cy } = await started();
  const before = await ann.until(() => true);
  await ann.call('claim');
  await ann.call('commit', { seat: 0, move: ['go'], seq: 0 });
  ann.ws.close();
  await bob.until((x) => x.peers?.host === a.ids.bob);
  expect((await bob.call('claim')).body).toMatchObject({
    match: { seq: 1 },
    recent: [{ seat: 0, move: ['go'] }],
  });
  const back = device('ann', t);
  await back.until((x) => x.peers?.host === a.ids.bob);
  expect((await ann.call('commit', { seat: 1, move: ['go'], seq: 1 }, before)).status).toBe(409);

  await bob.call('drop');
  await cy.until((x) => !!x.peers?.host && x.peers.host !== a.ids.bob);
  // An illegal move ends a host's turn at running the match.
  const next = (await see('cy', t)).peers!.host === a.ids.cy ? cy : back;
  await next.call('claim');
  expect((await next.call('commit', { seat: 0, move: ['go'], seq: 1 })).status).toBe(409);
});

it('fills seats with bots at casual tables only', async () => {
  const ranked = await open('ann', { casual: false });
  expect(ranked).toMatchObject({ casual: false, ranked: true });
  const bots = { strength: 'easy' };
  expect((await act('ann', ranked, 'setup', { bots })).status).toBe(400);
  expect(
    (await act('ann', ranked, 'setup', { casual: true, bots: { strength: 'x' } })).status,
  ).toBe(400);
  const set = (await act('ann', ranked, 'setup', { casual: true, bots })).body as Table;
  expect(set.bots).toEqual({ strength: 'easy', seats: 3 });
  expect(set.direct).toBe(true);
  await act('bob', ranked, 'join');
  expect((await act('bob', ranked, 'setup', { casual: true })).status).toBe(403);
  const on = (await act('ann', ranked, 'start')).body as Table;
  expect(on.match!.observation.seats.map((s) => s.name)).toEqual(['Ann', 'Bob', 'Bot']);
  expect(on.peers!.seats).toEqual([a.ids.ann, a.ids.bob, null]);
  const over = (await act('ann', on, 'forfeit', { match: on.match!.id })).body as Table;
  expect(over.left).toEqual([]);
  await act('bob', on, 'leave');
  const again = (await act('ann', on, 'rematch')).body as Table;
  expect(again.match!.observation.seats.map((s) => s.name)).toEqual(['Ann', 'Bot 1', 'Bot 2']);
});

it('keeps a casual table with bots on the server when asked', async () => {
  expect((await a.as('ann')('/tables', { game: 'race', direct: 'no' })).status).toBe(400);
  const t = await open('ann', { direct: false });
  expect(t).toMatchObject({ casual: true, direct: false, ranked: false });
  const ann = device('ann', t);
  await ann.until(() => true);
  await act('ann', t, 'setup', { bots: { strength: 'easy' } });
  await act('bob', t, 'join');
  // Bob joined expecting the server to keep secrets.
  expect((await act('ann', t, 'setup', { direct: true })).status).toBe(409);
  await act('ann', t, 'setup', { casual: false });
  const bots = { strength: 'easy' };
  expect((await act('ann', t, 'setup', { casual: true, bots })).body.direct).toBe(false);
  await act('ann', t, 'start');
  const on = await ann.until((x) => x.status === 'playing');
  expect(on).toMatchObject({ casual: true, direct: false, reset: false });
  expect(on.peers).toBeUndefined();
  expect(on.match!.observation.seats.map((s) => s.name)).toEqual(['Ann', 'Bob', 'Bot']);
  const claim = await ann.call('claim', { match: on.match!.id, term: 1 }, {
    ...on,
    peers: { term: 1 },
  } as Table);
  expect(claim.status).toBe(409);
  for (const [seq, who] of ['ann', 'bob', 'ann'].entries()) {
    const r = await a.as(who)(`/matches/${on.match!.id}/moves`, {
      move: ['go'],
      seq: seq === 2 ? 3 : seq,
    });
    expect(r.body.ok).toBe(true);
  }
  await ann.until((x) => x.status === 'over');
  expect((await a.app.services.get(MATCHES).history(a.ids.ann)).played).toBe(0);
  await act('bob', t, 'leave');
  expect((await act('ann', t, 'setup', { direct: true })).body.direct).toBe(true);
});

it('treats a game published with serverHosted like any other', async () => {
  await legacy();
  expect(await open('dee', { game: 'kept', direct: true })).toMatchObject({ direct: true });
  const { t, ann } = await started('kept');
  expect(t).toMatchObject({ casual: true, direct: true });
  expect((await ann.call('claim')).body.match.state.secret).toBe('hidden');
});

it('relays carrying on to the host and takes it only when asked', async () => {
  PEER_TIMING.relayMs = 5000;
  const { t, ann, bob } = await started('past');
  await ann.call('claim');
  const on = await bob.until((x) => !!x.claim);
  expect(on.claim).toMatchObject({ player: a.ids.ann, carryOn: true });
  const o = { match: on.match!.id };
  const move = ['~carryOn'];
  expect((await ann.call('commit', { seat: 1, move, seq: 0 })).status).toBe(400);

  wait();
  let asked = act('bob', t, 'claim', o);
  let r = await ann.event('relay');
  expect(r).toMatchObject({ seat: 1, move, seq: 0 });
  await ann.call('answer', { relay: r.id, reason: 'Not now' });
  expect(await asked).toMatchObject({ status: 409, body: { error: 'Not now' } });

  asked = act('bob', t, 'claim', o);
  r = await ann.event('relay');
  const commit = { seat: 1, move, seq: 0, relay: r.id };
  expect((await ann.call('commit', commit)).body).toEqual({ seq: 1 });
  expect((await ann.call('commit', commit)).body).toEqual({ seq: 1 });
  const next = (await asked).body as Table;
  expect(next.match!.observation).toMatchObject({ seq: 1, turn: [1] });
  expect(next.claim).toBeNull();

  // No answer: the server carries on itself.
  PEER_TIMING.relayMs = 100;
  wait();
  const after = (await act('ann', t, 'claim', o)).body as Table;
  expect(after.match!.observation).toMatchObject({ seq: 2, turn: [2] });
  expect(await a.app.services.get(MATCHES).log(o.match)).toEqual([
    { seat: 1, move },
    { seat: 0, move },
  ]);
});

it('takes a long run of bot moves from the host and gives the match back', async () => {
  const was = MATCH_LIMITS.botPauseMs;
  MATCH_LIMITS.botPauseMs = 150;
  try {
    const t = await open('ann', { game: 'lap' });
    const ann = device('ann', t);
    await ann.until(() => true);
    await act('ann', t, 'setup', { bots: { strength: 'easy' } });
    await act('ann', t, 'start');
    const before = await ann.until((x) => x.peers?.host === a.ids.ann);
    await ann.call('claim');
    expect((await ann.call('commit', { seat: 0, move: ['go'], seq: 0 })).body).toEqual({
      seq: 51,
    });
    await ann.until((x) => !!x.match?.botting && x.peers?.host === null);
    const after = await ann.until((x) => x.peers?.host === a.ids.ann && !x.match?.botting);
    expect(after.peers!.term).not.toBe(before.peers!.term);
    expect((await ann.call('claim')).body.match.seq).toBe(121);
    expect((await ann.call('commit', { seat: 0, move: ['go'], seq: 121 })).status).toBe(200);
    await ann.until((x) => x.status === 'over');
  } finally {
    MATCH_LIMITS.botPauseMs = was;
  }
});

it('invites only people played with, and respects blocks', async () => {
  const { t, ann } = await started();
  const on = await ann.until(() => true);
  await act('ann', t, 'forfeit', { match: on.match!.id });
  const next = await open();
  const partners = async () => (await a.as('ann')(`/tables/${next.id}/partners`)).body;
  expect((await partners()).map((p: any) => p.name).sort()).toEqual(['Bob', 'Cy']);
  expect((await a.as('bob')(`/tables/${next.id}/partners`)).status).toBe(403);
  expect((await act('ann', next, 'invite', { player: a.ids.dee })).status).toBe(404);

  await act('ann', next, 'invite', { player: a.ids.bob });
  await act('ann', next, 'invite', { player: a.ids.cy });
  expect((await a.as('bob')('/table-invites')).body).toMatchObject([
    { table: next.id, title: 'Race', from: { id: a.ids.ann, name: 'Ann' } },
  ]);
  expect((await see('bob', next)).invitedBy).toBe('Ann');
  await a.as('cy')(`/table-invites/${next.id}/decline`, {});
  await act('ann', next, 'invite', { player: a.ids.cy });
  expect((await a.as('cy')('/table-invites')).body).toEqual([]);

  await a.as('bob')(`/blocks/${a.ids.ann}`, { blocked: true });
  expect((await a.as('bob')('/table-invites')).body).toEqual([]);
  expect(await partners()).toEqual([{ id: a.ids.cy, name: 'Cy', invited: true }]);
  expect((await act('ann', next, 'invite', { player: a.ids.bob })).status).toBe(404);

  await rewrite(a, 'UPDATE players SET terms = -1 WHERE id = ?', a.ids.ann);
  expect((await act('ann', next, 'invite', { player: a.ids.cy })).body.code).toBe('terms');
  expect(await a.app.services.get(MATCHES).partners(a.ids.dee)).toEqual([]);
});

it('reads STUN servers', () => {
  expect(stunServers({}, true)).toEqual([]);
  expect(stunServers({}, false)).toHaveLength(1);
  expect(stunServers({ STUN_URLS: 'off' }, false)).toEqual([]);
  expect(() => stunServers({ STUN_URLS: 'https://x' }, false)).toThrow();
});
