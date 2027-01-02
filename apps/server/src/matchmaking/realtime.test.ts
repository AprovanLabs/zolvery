import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  ANY_MATCH,
  MATCHMAKING_LIMITS as L,
  MATCHMAKING_FLAG,
  type MatchSearch,
  type MatchWishes,
  type Table,
} from 'zolvery/platform';
import { BUDGET } from '../core/config';
import { switchable } from '../flags/testing';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import tables from '../tables';
import { TABLES } from '../tables/events';
import { PEER_TIMING } from '../tables/peers';
import { atTable, deviceAt, live, probed, rally } from '../tables/testing';
import { matchmakingFeature } from '.';

let a: Awaited<ReturnType<typeof arena>>;
let probe: ReturnType<typeof probed>;
let at: ReturnType<typeof atTable>;
const timing = { ...PEER_TIMING };
const cap = BUDGET.matchmaking.realtime;

beforeEach(async () => {
  Object.assign(PEER_TIMING, { watchMs: 20, hideMs: 100 });
  const flag = switchable();
  flag.on(MATCHMAKING_FLAG);
  probe = probed(matchmakingFeature());
  a = await arena(
    { live: { ...live, seats: [2, 6] } as any, rally },
    ['ann', 'bob', 'cy', 'dee'],
    [tables, moderation, flag.feature, probe.feature],
  );
  for (const slug of ['live', 'rally'])
    Object.assign((await a.app.catalog.get(slug))!, { ownerId: null, app: {}, playerContent: {} });
  at = atTable(a);
});
afterEach(async () => {
  Object.assign(PEER_TIMING, timing);
  BUDGET.matchmaking.realtime = cap;
  await a.close();
});

const wants: Partial<MatchWishes> = { games: ['live'] };
const look = async (who: string, w = wants): Promise<MatchSearch> =>
  (await a.as(who)('/matchmaking', { ...ANY_MATCH, ...w })).body;
const see = async (who: string): Promise<MatchSearch> => (await a.as(who)('/matchmaking')).body;
const accept = async (who: string) => {
  const { state } = await see(who);
  if (state.kind !== 'offer') throw new Error(`No offer: ${JSON.stringify(state)}`);
  await a.as(who)('/matchmaking/answer', { offer: state.offer.id, accept: true });
};
async function matched() {
  await look('ann');
  await look('bob');
  await accept('ann');
  await accept('bob');
  const { state } = await see('ann');
  if (state.kind !== 'matched') throw new Error('Not matched');
  expect(state.arriving).toBe(true);
  return at.see('ann', { id: state.table } as Table);
}

const said = `.${JSON.stringify({ t: 'live', m: {} })}`;
const nameOf = (id: string | null | undefined) => (id === a.ids.ann ? 'ann' : 'bob');

/** Both players arrive and their games speak. */
async function playing(
  t: Table,
  devices: Record<string, ReturnType<typeof deviceAt>> = {
    ann: deviceAt(a, 'ann', t),
    bob: deviceAt(a, 'bob', t),
  },
) {
  const on = await devices.ann.until((x) => !!x.peers?.host && x.match?.id === t.match!.id);
  await devices.bob.until((x) => x.peers?.term === on.peers!.term);
  const host = nameOf(on.peers!.host);
  const guest = host === 'ann' ? 'bob' : 'ann';
  await devices[host].call('claim');
  devices[guest].forward(host, said);
  await devices[host].event();
  devices[host].forward(guest, said);
  await devices[guest].event();
  const seat = (who: string) => on.peers!.seats.indexOf(a.ids[who]);
  return { on, devices, host, guest, seat };
}

it('matches real-time games only for those who ask', async () => {
  await look('ann');
  expect((await look('bob', {})).state.kind).toBe('waiting');
  expect((await a.as('cy')('/matchmaking', { ...ANY_MATCH, ...wants, ranked: true })).status).toBe(
    400,
  );
  const { state, wishes } = await look('cy', { realtime: true });
  expect(wishes?.realtime).toBe(true);
  expect(state).toMatchObject({
    kind: 'offer',
    offer: { players: 2, ranked: false, realtime: true, game: { slug: 'live' } },
  });
});

it('relays a casual match of two with bots and keeps only its winners', async () => {
  const t = await matched();
  expect(t).toMatchObject({ matched: true, device: true, casual: true, ranked: false });
  expect(t.bots).toEqual({ strength: 'medium', seats: L.realtime.field });
  expect(t.match!.observation.seats).toHaveLength(L.realtime.field);
  const { on, devices, host, guest } = await playing(t);
  expect(on.peers!.ice).toEqual([]);
  expect(on.peers!.device).toMatchObject({ matched: true });
  expect(on.peers!.device!.relayed.sort()).toEqual([a.ids.ann, a.ids.bob].sort());
  const sdp =
    'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
  const signal = { link: 'link-0001', kind: 'offer', sdp };
  expect((await devices[guest].call('signal', { to: a.ids[host], signal })).status).toBe(403);

  await devices[host].call('report', { seq: 1, turn: [1], mover: 0, result: null });
  expect((await devices[guest].until((x) => x.match?.observation.seq === 1)).claim).toBeNull();
  expect((await at.see(guest, t)).match!.observation.turn).toEqual([]);
  const result = { winners: [0], label: 'Something rude' };
  await devices[host].call('report', { seq: 2, turn: [], mover: 0, result });
  const over = await devices[guest].until((x) => x.status === 'over');
  expect(over.match!.observation.result).toEqual({ winners: [0] });

  await at.act(host, t, 'rematch');
  const again = (await at.act(guest, t, 'rematch')).body as Table;
  expect(again.host).toBe(a.ids[guest]);
  const next = await playing(again, devices);
  expect(next.host).toBe(guest);
  const quit = (await at.act(guest, t, 'forfeit', { match: again.match!.id })).body as Table;
  expect(quit.match!.observation.result).toEqual({
    winners: [next.seat(host)],
    forfeit: next.seat(guest),
  });
  // Neither match makes the two contacts.
  expect(again.matched).toBe(true);
  expect(
    await a.app.store.all(
      'SELECT matched FROM matches WHERE id = ? OR id = ?',
      t.match!.id,
      again.match!.id,
    ),
  ).toEqual([{ matched: 1 }, { matched: 1 }]);
  expect(await a.app.services.get(MATCHES).partners(a.ids.ann)).toEqual([]);
});

it('leaves out real-time games where players make content', async () => {
  Object.assign((await a.app.catalog.get('live'))!, { playerContent: { words: 'limited' } });
  expect((await a.as('ann')('/matchmaking', { ...ANY_MATCH, ...wants })).status).toBe(400);
});

it('refuses larger groups', async () => {
  const players = [a.ids.ann, a.ids.bob, a.ids.cy];
  await expect(
    a.app.services
      .get(TABLES)
      .gather({ game: 'live', players, settings: {}, pace: 'live', ranked: false }),
  ).rejects.toThrow(/number of players/);
});

it('calls off a match someone missed and returns the other to the line', async () => {
  PEER_TIMING.arriveMs = 1000;
  const t = await matched();
  const ann = deviceAt(a, 'ann', t);
  expect((await ann.until(() => true)).peers?.host).toBeNull();
  await ann.until((x) => x.status === 'over');
  expect((await see('ann')).state).toMatchObject({ kind: 'waiting', again: true });
  expect((await see('bob')).state).toEqual({ kind: 'idle', ended: 'absent' });
});

it('blames whoever stayed silent once both arrived', async () => {
  PEER_TIMING.arriveMs = 2000;
  const t = await matched();
  const devices = { ann: deviceAt(a, 'ann', t), bob: deviceAt(a, 'bob', t) };
  const on = await devices.ann.until((x) => !!x.peers?.host);
  await devices.bob.until((x) => x.peers?.term === on.peers!.term);
  const host = nameOf(on.peers!.host);
  const guest = host === 'ann' ? 'bob' : 'ann';
  await devices[host].call('claim');
  devices[guest].forward(host, said);
  await devices[guest].until((x) => x.status === 'over');
  expect((await see(guest)).state.kind).toBe('waiting');
  expect((await see(host)).state).toEqual({ kind: 'idle', ended: 'absent' });
});

it('hands the game over from a hidden host and lets the other claim it', async () => {
  PEER_TIMING.winMs = 400;
  const t = await matched();
  const { devices, host, guest, seat } = await playing(t);
  devices[host].ws.send('away');
  const held = await devices[guest].until((x) => !!x.claim);
  expect(held.claim!.player).toBe(a.ids[host]);
  expect((await at.see(host, t)).claim).toBeNull();
  await devices[guest].until((x) => x.peers?.host === a.ids[guest]);
  await new Promise((r) => setTimeout(r, held.claim!.at - Date.now() + 20));
  const over = (await at.act(guest, t, 'claim', { match: t.match!.id })).body as Table;
  expect(over.match!.observation.result).toEqual({
    winners: [seat(guest)],
    forfeit: seat(host),
  });
});

it('forgets an absence once the player is back', async () => {
  const t = await matched();
  const { devices, host, guest } = await playing(t);
  devices[guest].ws.send('away');
  await devices[host].until((x) => !!x.claim);
  devices[guest].ws.send('back');
  await devices[host].until((x) => !x.claim);
});

it('gives the win to whoever stayed', async () => {
  PEER_TIMING.forfeitMs = 200;
  const t = await matched();
  const { devices, host, guest, seat } = await playing(t);
  devices[guest].ws.close();
  const over = await devices[host].until((x) => x.status === 'over');
  expect(over.match!.observation.result?.winners).toEqual([seat(host)]);
});

it('closes a match that outlasts its game', async () => {
  PEER_TIMING.overtimeMs = -100_000;
  PEER_TIMING.arriveMs = 2000;
  const t = await matched();
  const { devices } = await playing(t);
  expect((await devices.ann.until((x) => x.status === 'over')).match).toBeNull();
});

it('carries only so many at once', async () => {
  BUDGET.matchmaking.realtime = 1;
  await look('ann');
  await look('bob');
  expect((await look('cy')).state).toMatchObject({ kind: 'waiting', busy: true });
  expect((await look('dee')).state.kind).toBe('waiting');
  await accept('ann');
  await accept('bob');
  await probe.sweep();
  expect((await see('cy')).state).toMatchObject({ kind: 'waiting', busy: true });
  // Other games go on.
  await look('dee', { games: ['rally'] });
  await look('cy', { realtime: true });
  expect((await see('cy')).state).toMatchObject({ offer: { game: { slug: 'rally' } } });

  const { state } = await see('ann');
  if (state.kind !== 'matched') throw new Error('Not matched');
  const t = await at.see('ann', { id: state.table } as Table);
  await at.act('ann', t, 'forfeit', { match: t.match!.id });
  await vi.waitFor(() => expect(a.app.services.get(TABLES).realtimeRoom()).toBe(1));
});
