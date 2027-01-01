import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type PeerEvent, type Table, TERMS_VERSION } from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { BILLING_ON, billing, billingPreview, flags, subscribe } from '../billing/testing';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import tables from '.';
import { createPeers, type Endpoint, PEER_TIMING } from './peers';

const race = defineGame({
  name: 'Race',
  seats: [2, 3],
  setup: ({ seats }) => ({ n: Array<number>(seats).fill(0), turn: 0 }),
  turn: (s) => s.turn,
  moves: {
    go(s, _, { seat }) {
      s.n[seat]++;
      s.turn = (seat + 1) % s.n.length;
    },
  },
  end: (s) => {
    const w = s.n.findIndex((n) => n >= 2);
    return w < 0 ? null : { winners: [w] };
  },
  bot: () => ['go'],
  boards: { wins: { title: 'Wins', keep: 'sum', when: (_, f) => f.won, score: () => 1 } },
});
const hidden = { ...race, name: 'Hidden', view: (s: any) => ({ n: s.n }) } as any;

const past = {
  ...hidden,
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
  const g = await a.publish('kept', { ...hidden, serverHosted: true } as any);
  Object.assign(g.manifest, { serverHosted: true });
}

let a: Awaited<ReturnType<typeof arena>>;
const timing = { ...PEER_TIMING };
beforeEach(async () => {
  Object.assign(PEER_TIMING, { aloneGraceMs: 150, confirmMs: 600, benchMs: 300 });
  a = await arena(
    { race, hidden, past, duel: { ...race, seats: 2 } as any },
    ['ann', 'bob', 'cy', 'dee'],
    [tables, moderation, flags, billing],
    BILLING_ON,
  );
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
const matches = () => a.app.services.get(MATCHES);

function device(who: string, t: Table, more = '') {
  const peer = `device-${who}-${Math.random().toString(36).slice(2)}`;
  const ws = new WebSocket(
    `${a.url.replace('http', 'ws')}/api/live?table=${t.id}&peer=${peer}${more}`,
    { headers: { cookie: a.cookies[who] } } as any,
  );
  let last: Table | undefined;
  const events: PeerEvent[] = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.peer) events.push(m.peer);
    else last = m;
  };
  const until = (ok: (t: Table) => boolean) =>
    vi.waitFor(
      () => {
        expect(last && ok(last)).toBe(true);
        return last!;
      },
      { timeout: 5000 },
    );
  const call = (action: string, o: object = {}) =>
    a.as(who)(`/tables/${t.id}/peer/${action}`, {
      match: last!.match!.id,
      term: last!.peers!.term,
      peer,
      ...o,
    });
  const event = () =>
    vi.waitFor(() => {
      expect(events.length).toBeGreaterThan(0);
      return events.shift()!;
    });
  const forward = (to: string, part: string) =>
    ws.send(JSON.stringify({ term: last!.peers!.term, to: a.ids[to], link: 'link-0001', part }));
  return { ws, until, call, event, events, forward };
}

async function started(game = 'race', more = '') {
  const t = await open('ann', { game });
  const ann = device('ann', t);
  await ann.until(() => true);
  await act('bob', t, 'join');
  const bob = device('bob', t, more);
  await bob.until(() => true);
  await act('ann', t, 'start');
  const on = await ann.until((x) => x.peers?.host === a.ids.ann);
  await bob.until((x) => x.peers?.host === a.ids.ann);
  return { t, ann, bob, id: on.match!.id };
}

const win = { seq: 3, turn: [], mover: 0, result: { winners: [0] } };
const sdp =
  'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
const offer = { link: 'link-0001', kind: 'offer', sdp };

it('leaves tables alone while paid plans are on for only some', async () => {
  await a.close();
  a = await arena({ race }, ['ann'], [tables, moderation, billingPreview(), billing]);
  expect((await a.as('mod')('/session')).body.actor).toMatchObject({ plan: 'free', preview: true });
  const t = await open('mod', { direct: false });
  expect(t).toMatchObject({ direct: false });
  expect(t.allowance).toBeUndefined();
  expect((await open('mod', { direct: true })).device).toBeUndefined();
});

it('keeps a record without state for a match devices run', async () => {
  const { t, ann, bob, id } = await started();
  const r = (await matches().get(id))!;
  expect(r).toMatchObject({ device: true, direct: true, ranked: false });
  expect(r.match).toMatchObject({ seed: '', state: null });
  const on = await see('bob', t);
  expect(on.device).toBe(true);
  expect(on.match).toMatchObject({ device: true, observation: { state: null, me: 1 } });
  expect(on.peers!.device).toMatchObject({ checked: true, floor: 0, relayed: [] });
  expect(on.peers!.device!.setup.seats.map((s) => s.name)).toEqual(['Ann', 'Bob']);

  expect((await ann.call('report', win)).status).toBe(409);
  expect((await ann.call('claim')).body).toEqual({ save: null });
  expect((await ann.call('commit', { seat: 0, move: ['go'], seq: 0 })).status).toBe(400);
  expect((await a.as('ann')(`/matches/${id}/moves`, { move: ['go'], seq: 0 })).body.ok).toBe(false);
  expect((await bob.call('report', win)).status).toBe(403);
  expect((await ann.call('report', { seq: 1, turn: [7] })).status).toBe(400);
  expect((await ann.call('report', { seq: 1, turn: [1], mover: 0, result: null })).status).toBe(
    200,
  );
  await bob.until((x) => x.match?.observation.seq === 1);
  expect(await matches().mover(id)).toBe(0);
  expect((await a.as('bob')('/tables')).body[0].myTurn).toBe(true);
  expect((await see('ann', t)).claim?.player).toBe(a.ids.bob);
  expect((await ann.call('report', { seq: 0, turn: [0], result: null })).status).toBe(409);

  // A checked result waits for the other device.
  await ann.call('report', { ...win, save: 'proof' });
  await bob.until((x) => x.peers?.device?.ending?.seq === 3);
  expect((await bob.call('proof')).body).toEqual({ save: 'proof' });
  await bob.call('confirm', win);
  const over = await bob.until((x) => x.status === 'over');
  expect(over.match!.observation.result).toEqual({ winners: [0] });
  expect((await matches().history(a.ids.ann, { casual: true })).matches[0]).toMatchObject({
    won: true,
    unverified: true,
  });
  expect((await matches().history(a.ids.ann)).played).toBe(0);
  expect(await matches().log(id)).toEqual([]);
  expect(await a.app.store.all('SELECT * FROM table_leases')).toEqual([]);

  await act('ann', t, 'rematch');
  const again = (await act('bob', t, 'rematch')).body as Table;
  expect(again.match!.id).not.toBe(id);
  expect(again.match!.device).toBe(true);
  const quit = (await act('bob', t, 'forfeit', { match: again.match!.id })).body as Table;
  expect(quit.match!.observation.result).toEqual({ winners: [1], forfeit: 0 });
});

it('records unchecked results at once and unconfirmed ones after a wait', async () => {
  const h = await started('hidden');
  await h.ann.call('claim');
  expect((await h.bob.call('dispute')).status).toBe(400);
  await h.ann.call('report', win);
  await h.bob.until((x) => x.status === 'over');

  const c = await started();
  await c.ann.call('claim');
  await c.ann.call('report', win);
  expect((await c.bob.until((x) => x.status === 'over')).match).not.toBeNull();
});

it('stops a match when devices disagree', async () => {
  const { ann, bob } = await started();
  await ann.call('claim');
  expect((await ann.call('dispute')).status).toBe(403);
  await ann.call('report', win);
  await bob.call('confirm', { seq: 3, result: { winners: [1] } });
  const over = await ann.until((x) => x.status === 'over');
  expect(over).toMatchObject({ match: null, disputed: true });

  const next = await started();
  await next.ann.call('claim');
  await next.bob.call('dispute');
  expect((await next.ann.until((x) => x.status === 'over')).disputed).toBe(true);
});

it('hands a saved copy to the next host and closes abandoned matches', async () => {
  const { t, ann, bob, id } = await started();
  await ann.call('claim');
  await ann.call('report', { seq: 2, turn: [0], mover: 1, result: null });
  expect((await ann.call('save', { seq: 1, save: 'copy' })).status).toBe(200);
  expect((await ann.call('save', { seq: 2, save: 'copy' })).status).toBe(429);
  expect((await ann.call('save', { seq: 2, save: 'x'.repeat(170_000) })).status).toBe(400);
  expect(await a.app.store.get('SELECT host, saved FROM table_leases WHERE match = ?', id)).toEqual(
    {
      host: a.ids.ann,
      saved: 1,
    },
  );
  ann.ws.close();
  await bob.until((x) => x.peers?.host === null);
  const took = await bob.until((x) => x.peers?.host === a.ids.bob);
  expect(took.peers!.device!.floor).toBe(1);
  expect((await bob.call('claim')).body).toEqual({ save: 'copy' });
  // The new host may go back to the copy.
  expect((await bob.call('report', { seq: 1, turn: [1], mover: 0, result: null })).status).toBe(
    200,
  );
  PEER_TIMING.orphanMs = 200;
  bob.ws.close();
  await vi.waitFor(async () => expect((await see('ann', t)).status).toBe('over'), {
    timeout: 5000,
  });
  expect((await matches().get(id))!.status).toBe('closed');
});

it('forwards messages between the host and players', async () => {
  const { ann, bob } = await started();
  await ann.call('claim');
  bob.forward('ann', 'open');
  expect(await ann.event()).toMatchObject({ kind: 'forward', from: a.ids.bob, part: 'open' });
  const big = `.${'x'.repeat(5000)}`;
  ann.forward('bob', big);
  expect(await bob.event()).toMatchObject({ kind: 'forward', part: big });
  const closed = new Promise((r) => {
    bob.ws.onclose = (e) => r(e.code);
  });
  bob.ws.send('{nope');
  expect(await closed).toBe(1008);
});

it('keeps server hosting and hidden addresses for subscribers', async () => {
  const no = await a.as('ann')('/tables', { game: 'race', direct: false });
  expect(no).toMatchObject({ status: 403, body: { code: 'plan' } });
  const t = await open();
  expect(t).toMatchObject({ direct: true, device: true });
  expect(t.allowance).toBeUndefined();
  expect((await act('ann', t, 'setup', { direct: false })).body.code).toBe('plan');

  // Asking to hide does nothing without a plan.
  const free = await started('race', '&shield=1');
  expect((await see('bob', free.t)).peers!.device!.relayed).toEqual([]);
  expect((await free.bob.call('signal', { to: a.ids.ann, signal: offer })).status).toBe(200);
  await act('ann', free.t, 'forfeit', { match: free.id });

  await subscribe(a, a.ids.cy, 'pro');
  const own = await open('cy');
  expect(own).toMatchObject({ direct: false, allowance: { left: 100, most: 100 } });
  expect(own.device).toBeUndefined();
  expect((await act('cy', own, 'setup', { direct: true })).body.device).toBe(true);

  await subscribe(a, a.ids.bob, 'pro');
  const hid = await started('race', '&shield=1');
  expect((await see('ann', hid.t)).peers!.device!.relayed).toEqual([a.ids.bob]);
  expect((await hid.bob.call('signal', { to: a.ids.ann, signal: offer })).status).toBe(403);
});

it('makes tables a host already opened private once they subscribe', async () => {
  const t = await open('ann', { game: 'hidden', direct: true });
  await act('bob', t, 'join');
  expect((await act('ann', t, 'setup', { bots: null })).body.direct).toBe(true);
  await subscribe(a, a.ids.ann, 'pro');
  const now = await see('ann', t);
  expect(now).toMatchObject({ direct: false, allowance: { left: 100, most: 100 } });
  expect(now.device).toBeUndefined();
});

it('treats a game published with serverHosted like any other', async () => {
  await legacy();
  expect(await open('ann', { game: 'kept' })).toMatchObject({ direct: true, device: true });
  const no = await a.as('ann')('/tables', { game: 'kept', direct: false });
  expect(no).toMatchObject({ status: 403, body: { code: 'plan' } });
  await subscribe(a, a.ids.cy, 'pro');
  expect(await open('cy', { game: 'kept' })).toMatchObject({ direct: false });
});

it('relays carrying on to the device running the match', async () => {
  const { t, ann, bob, id } = await started('past');
  const o = { match: id };
  await ann.call('claim');
  await ann.call('report', { seq: 0, turn: [0], mover: null, result: null });
  expect((await bob.until((x) => !!x.claim)).claim).toMatchObject({ carryOn: true });

  wait();
  let asked = act('bob', t, 'claim', o);
  let r = (await ann.event()) as Extract<PeerEvent, { kind: 'relay' }>;
  expect(r).toMatchObject({ kind: 'relay', seat: 1, move: ['~carryOn'], seq: 0 });
  await ann.call('answer', { relay: r.id, reason: 'Not now' });
  expect(await asked).toMatchObject({ status: 409, body: { error: 'Not now' } });

  asked = act('bob', t, 'claim', o);
  r = (await ann.event()) as typeof r;
  const report = { seq: 1, turn: [1], mover: 1, result: null };
  expect((await ann.call('answer', { relay: r.id, report })).status).toBe(200);
  const next = (await asked).body as Table;
  expect(next.match!.observation).toMatchObject({ seq: 1, turn: [1] });
  expect(next.claim).toBeNull();

  wait();
  asked = act('ann', t, 'claim', o);
  r = (await ann.event()) as typeof r;
  await ann.call('answer', { relay: r.id, report: { ...win, seq: 2 } });
  expect(((await asked).body as Table).status).toBe('over');
});

it('keeps unhurried and ranked tables on the server', async () => {
  await legacy();
  for (const o of [{ pace: 'unhurried' }, { casual: false }, { game: 'kept', casual: false }]) {
    const t = await open('ann', o);
    expect(t.direct).toBe(false);
    expect(t.device).toBeUndefined();
    expect(t.allowance).toEqual({ left: 20, most: 20 });
    await act('bob', t, 'join');
    const on = (await act('ann', t, 'start')).body as Table;
    expect(await matches().get(on.match!.id)).toMatchObject({ device: false });
    expect(on.match!.observation.state).not.toBeNull();
    await act('ann', t, 'forfeit', { match: on.match!.id });
    await a.app.store.run('DELETE FROM billing_usage');
  }
  // Others who sat down for a ranked game with secrets can't be moved to devices.
  const t = await open('ann', { game: 'hidden', casual: false });
  await act('bob', t, 'join');
  expect((await act('ann', t, 'setup', { casual: true })).status).toBe(409);
});

it('limits the server-run matches one owner starts in a day', async () => {
  const t = await open('ann', { game: 'duel', casual: false });
  await a.app.store.run(
    "INSERT INTO billing_usage (player, kind, day, used) VALUES (?, 'tableMatches', ?, 19)",
    a.ids.ann,
    platformDay(),
  );
  const ann = device('ann', t);
  await ann.until((x) => x.allowance?.left === 1);
  const on = (await act('bob', t, 'join')).body as Table;
  expect(on.status).toBe('playing');
  expect(on.allowance).toBeUndefined();
  await act('ann', t, 'forfeit', { match: on.match!.id });
  expect((await see('ann', t)).allowance).toEqual({ left: 0, most: 20 });
  expect((await act('ann', t, 'rematch')).status).toBe(429);
  expect((await act('bob', t, 'rematch')).status).toBe(429);
  expect((await a.as('ann')('/tables', { game: 'race', casual: false })).status).toBe(429);
  // Device-run tables and other people's tables stay open.
  expect((await open('ann')).device).toBe(true);
  const theirs = await open('cy', { game: 'duel', casual: false });
  expect((await act('ann', theirs, 'join')).body.status).toBe('playing');
});

it('keeps who hosts and the saved copy across a restart', async () => {
  const { t, ann, id } = await started();
  await ann.call('claim');
  await ann.call('save', { seq: 2, save: 'copy' });
  const term = (await see('ann', t)).peers!.term;
  // A second service over the same store stands in for a restart.
  const here: Endpoint[] = ['bob', 'ann'].map((n) => ({
    player: a.ids[n],
    peer: `again-${n}`,
    socket: { send() {}, close() {} },
  }));
  const again = createPeers(a.app, { present: async () => here, changed() {} });
  await again.restore();
  const r = (await matches().get(id))!;
  await again.settle(t.id, r);
  const p = (await again.of(r, a.ids.ann))!;
  expect(p).toMatchObject({ host: a.ids.ann, device: { floor: 2 } });
  expect(p.term).toBeGreaterThan(term);
  const call = { match: id, term: p.term, peer: 'again-ann' };
  expect(await again.call(t.id, r, a.ids.ann, 'claim', call)).toEqual({ save: 'copy' });
  await again.close();
  expect(await a.app.store.get('SELECT host FROM table_leases WHERE match = ?', id)).toEqual({
    host: a.ids.ann,
  });
});

it('keeps tables guests host on the server within the free allowance', async () => {
  const { body: t } = await a.as(null)('/tables/guest', {
    name: 'Gus',
    terms: TERMS_VERSION,
    game: 'duel',
  });
  expect(t).toMatchObject({ direct: false, allowance: { left: 20, most: 20 } });
  await act('ann', t, 'join');
  const on = await see('ann', t);
  expect(on.status).toBe('playing');
  expect(on.match?.device).toBeUndefined();
  expect(await a.app.store.get('SELECT used FROM billing_usage WHERE player = ?', t.host)).toEqual({
    used: 1,
  });
});

it('counts an early invitation once against the allowance', async () => {
  const ask = { pace: 'unhurried', players: 2 };
  const later = await open('ann', { ...ask, game: 'race', players: 3 });
  expect(later.allowance).toEqual({ left: 20, most: 20 });
  await a.app.store.run(
    "INSERT INTO billing_usage (player, kind, day, used) VALUES (?, 'tableMatches', ?, 19)",
    a.ids.ann,
    platformDay(),
  );
  const t = await open('ann', { ...ask, game: 'duel' });
  expect(t).toMatchObject({ invitation: { open: [1] }, allowance: { left: 0 } });
  expect(t.device).toBeUndefined();
  expect((await open('ann', { ...ask, game: 'duel' })).id).toBe(t.id);
  const on = (await act('bob', t, 'join')).body as Table;
  expect(on.match!.observation.me).toBe(1);

  await act('bob', later, 'join');
  const full = (await act('cy', later, 'join')).body as Table;
  expect(full).toMatchObject({ status: 'waiting', invitation: { players: 3 } });
  expect(full.players).toHaveLength(3);
});

const live = defineGame({
  name: 'Live',
  seats: [2, 3],
  setup: ({ seats }) => ({ n: Array<number>(seats).fill(0) }),
  moves: {},
  realtime: { rate: 30, maxSteps: 3000, tick() {}, bot: () => 1 },
});

it.each([false, true])('runs real-time tables on devices (plans: %s)', async (plans) => {
  await a.close();
  Object.assign(PEER_TIMING, { graceMs: 150, aloneGraceMs: 60_000 });
  a = await arena(
    { live },
    ['ann', 'bob'],
    plans ? [tables, moderation, flags, billing] : [tables, moderation],
    plans ? BILLING_ON : undefined,
  );
  if (plans) await subscribe(a, a.ids.ann, 'pro');
  const ask = (o: object) => a.as('ann')('/tables', { game: 'live', ...o });
  expect((await ask({ direct: false })).status).toBe(409);
  expect((await ask({ pace: 'unhurried' })).status).toBe(409);
  const guest = { name: 'Gus', terms: TERMS_VERSION, game: 'live' };
  expect((await a.as(null)('/tables/guest', guest)).status).toBe(403);

  const t = await open('ann', { game: 'live' });
  expect(t).toMatchObject({ direct: true, device: true, casual: true });
  expect((await act('ann', t, 'setup', { pace: 'unhurried' })).status).toBe(409);
  const { t: on, ann, bob, id } = await started('live', '&relay=1');
  const seen = await see('bob', on);
  expect(seen.match).toMatchObject({ device: true, realtime: true });
  expect(seen.peers!.device).toMatchObject({ checked: false, relayed: [a.ids.bob] });
  expect(await matches().get(id)).toMatchObject({ mode: 'live', ranked: false });
  expect((await matches().get(id))!.match!.seed).toBe('');

  await ann.call('claim');
  bob.forward('ann', 'open');
  expect(await ann.event()).toMatchObject({ kind: 'forward', part: 'open' });
  // A burst is thinned out and the socket stays open.
  for (let i = 0; i < 450; i++) ann.forward('bob', '.x');
  await ann.call('save', { seq: 10, save: 'copy' });
  await ann.call('report', { seq: 10, turn: [], mover: 0, result: null });
  expect(ann.ws.readyState).toBe(WebSocket.OPEN);
  ann.ws.close();
  await bob.until((x) => x.peers?.host === a.ids.bob);
  expect((await bob.call('claim')).body).toEqual({ save: 'copy' });
  await bob.call('report', { ...win, seq: 11 });
  const over = await bob.until((x) => x.status === 'over');
  expect(over.match!.observation.result).toEqual({ winners: [0] });
});

it('judges reports sent together against the match as the earlier left it', async () => {
  const { t, ann, id } = await started('hidden');
  await ann.call('claim');
  const at = (seq: number) => ann.call('report', { seq, turn: [0], mover: 0, result: null });
  expect((await at(1)).status).toBe(200);
  const r = (await matches().get(id))!;
  const term = (await see('ann', t)).peers!.term;
  const here: Endpoint[] = [
    { player: a.ids.ann, peer: 'again-ann', socket: { send() {}, close() {} } },
  ];
  const again = createPeers(a.app, { present: async () => here, changed() {} });
  await again.settle(t.id, r);
  const call = { match: id, term: (await again.of(r, a.ids.ann))!.term, peer: 'again-ann' };
  expect(call.term).toBeGreaterThan(term);
  await again.call(t.id, r, a.ids.ann, 'claim', call);
  const send = (seq: number) =>
    again.call(t.id, r, a.ids.ann, 'report', { ...call, seq, turn: [0], mover: 0, result: null });
  const [ahead, behind] = await Promise.allSettled([send(5), send(3)]);
  expect(ahead.status).toBe('fulfilled');
  expect(behind).toMatchObject({ status: 'rejected', reason: { status: 409 } });
  expect((await matches().get(id))!.match!.seq).toBe(5);

  // A record read before the match ended starts nothing.
  await matches().close(id);
  await again.left(t.id);
  await again.settle(t.id, r);
  expect(await a.app.store.all('SELECT match FROM table_leases')).toEqual([]);
  await again.close();
});

it('keeps a match claimed while the wait for a host ran out', async () => {
  const { t, id } = await started();
  const r = (await matches().get(id))!;
  await a.app.store.run('UPDATE table_leases SET host = NULL');
  let gate = Promise.resolve();
  const here: Endpoint[] = [
    { player: a.ids.ann, peer: 'again-ann', socket: { send() {}, close() {} } },
  ];
  const again = createPeers(a.app, {
    present: async () => {
      await gate;
      return here;
    },
    changed() {},
  });
  PEER_TIMING.orphanMs = 100;
  await again.settle(t.id, r);
  const call = { match: id, term: (await again.of(r, a.ids.ann))!.term, peer: 'again-ann' };
  let release = () => {};
  gate = new Promise((done) => {
    release = done;
  });
  const claimed = again.call(t.id, r, a.ids.ann, 'claim', call);
  await new Promise((done) => setTimeout(done, 200));
  release();
  await claimed;
  await again.left(t.id);
  expect((await matches().get(id))!.status).toBe('open');
  await again.close();
});
