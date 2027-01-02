import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import {
  ANY_MATCH,
  CLIENT_HEADER,
  MATCHMAKING_LIMITS as L,
  MATCHMAKING_FLAG,
  MATCHMAKING_PATH,
  type MatchSearch,
  type MatchWishes,
  type Table,
} from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { signIn } from '../auth/testing';
import { BILLING_ON, billing, billingWith, flags, subscribe } from '../billing/testing';
import { PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { switchable } from '../flags/testing';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import { notificationsFeature } from '../notifications';
import { type Alert, NOTIFICATIONS } from '../notifications/service';
import privacy from '../privacy';
import tables from '../tables';
import { atTable, count, probed, rally } from '../tables/testing';
import { matchmakingFeature } from '.';

const duel = defineGame({
  ...rally,
  name: 'Duel',
  boards: {
    wins: {
      title: 'Wins',
      keep: 'sum',
      when: (_: unknown, f: { humans: number; won: boolean }) => f.humans > 1 && f.won,
      score: () => 1,
    },
  },
} as any);
const trio = defineGame({ ...rally, name: 'Trio', seats: 3 } as any);

let a: Awaited<ReturnType<typeof arena>>;
let probe: ReturnType<typeof probed>;
let flag: ReturnType<typeof switchable>;
let clock: number;
let alerts: (Alert & { to: string })[];
const wait = BUDGET.notifications.waitMs;

async function boot(extra = false, plans?: object) {
  clock = Date.now();
  alerts = [];
  flag = switchable();
  flag.on(MATCHMAKING_FLAG);
  probe = probed(matchmakingFeature(() => clock));
  const push = notificationsFeature({
    accept: (o) => ({ endpoint: String(o.endpoint), keys: '' }),
    send: async (d, alert) => {
      alerts.push({ ...alert, to: d.endpoint });
      return 'sent';
    },
  });
  a = await arena(
    { duel, trio, made: rally },
    ['ann', 'bob', 'cy', 'dee'],
    extra
      ? [tables, moderation, flags, billing, push, privacy, probe.feature]
      : [tables, moderation, flag.feature, push, privacy, probe.feature],
    extra
      ? {
          ...(plans ? billingWith(plans) : {}),
          ZOLVERY_FLAGS: `${BILLING_ON.ZOLVERY_FLAGS},${MATCHMAKING_FLAG}`,
        }
      : undefined,
  );
  Object.assign((await a.app.catalog.get('duel'))!, {
    ownerId: null,
    app: { chat: { order: 1 } },
    playerContent: {},
    meta: { length: 'quick' },
  });
  Object.assign((await a.app.catalog.get('trio'))!, { ownerId: null, app: {}, playerContent: {} });
}

beforeEach(async () => {
  BUDGET.notifications.waitMs = 5;
  await boot();
});
afterEach(async () => {
  BUDGET.notifications.waitMs = wait;
  vi.useRealTimers();
  await a.close();
});

const look = async (who: string, w: Partial<MatchWishes> = {}): Promise<MatchSearch> => {
  const r = await a.as(who)('/matchmaking', { ...ANY_MATCH, ...w });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
};
const see = async (who: string): Promise<MatchSearch> => (await a.as(who)('/matchmaking')).body;
const kind = async (who: string) => (await see(who)).state.kind;
const leave = async (who: string) => (await a.as(who)('/matchmaking/leave', {})).body;
const offerOf = async (who: string) => {
  const { state } = await see(who);
  if (state.kind !== 'offer') throw new Error(`No offer: ${JSON.stringify(state)}`);
  return state.offer;
};
const answer = async (who: string, accept = true): Promise<MatchSearch> =>
  (await a.as(who)('/matchmaking/answer', { offer: (await offerOf(who)).id, accept })).body;
const tableOf = async (who: string): Promise<Table> => {
  const { state } = await see(who);
  if (state.kind !== 'matched') throw new Error(`Not matched: ${JSON.stringify(state)}`);
  return (await a.as(who)(`/tables/${state.table}`)).body;
};
const after = async (ms: number) => {
  clock += ms;
  await probe.sweep();
};
const heard = async () => {
  await new Promise((r) => setTimeout(r, 20));
  await a.app.services.get(NOTIFICATIONS).idle();
  return alerts.splice(0);
};
async function matched(w: Partial<MatchWishes> = {}) {
  await look('ann', w);
  await look('bob', w);
  await answer('ann');
  await answer('bob');
  return tableOf('ann');
}

it('stays hidden while the flag is off', async () => {
  expect((await a.as(null)('/privacy')).body.matchmaking).toBe(true);
  flag.off(MATCHMAKING_FLAG);
  expect((await a.as('ann')('/matchmaking')).status).toBe(404);
  expect((await a.as('ann')('/matchmaking', ANY_MATCH)).status).toBe(404);
  expect((await a.as(null)('/privacy')).body.matchmaking).toBeUndefined();
});

it('needs an account that accepted the terms', async () => {
  expect((await a.as(null)('/matchmaking', ANY_MATCH)).status).toBe(401);
  expect((await a.as(null)('/matchmaking')).body).toEqual({
    wishes: null,
    state: { kind: 'idle' },
  });
  a.cookies.eve = (await signIn(a, 'eve', { terms: false })).cookie;
  expect((await a.as('eve')('/matchmaking', ANY_MATCH)).body.code).toBe('terms');
});

it('refuses choices that fit no game', async () => {
  const no = async (w: object) => (await a.as('ann')('/matchmaking', w)).status;
  expect(await no({ pace: 'soon' })).toBe(400);
  expect(await no({ games: ['made'] })).toBe(400);
  expect(await no({ games: ['trio'], pace: 'unhurried' })).toBe(400);
  expect(await no({ games: ['duel'], sizes: ['few'] })).toBe(400);
  expect(await no({ skill: 'godlike' })).toBe(400);
});

it('seats players once both accept', async () => {
  await a.as('ann')('/notifications', { endpoint: 'ann' });
  expect((await look('ann', { games: ['duel'] })).state).toMatchObject({
    kind: 'waiting',
    others: 0,
  });
  expect((await a.as('bob')('/matchmaking/room')).body).toEqual({
    waiting: { live: 1, unhurried: 0 },
    wanted: [{ slug: 'duel', players: 1 }],
    refusal: null,
  });
  const { state } = await look('bob');
  expect(state).toMatchObject({
    kind: 'offer',
    offer: { players: 2, ready: 0, game: { title: 'Duel' } },
  });
  expect(JSON.stringify(state)).not.toContain('Ann');
  const [alert] = await heard();
  expect(alert).toMatchObject({ to: 'ann', title: 'Players found for Duel', ttl: 30 });
  expect(new URL(alert.url).pathname).toBe(MATCHMAKING_PATH);
  expect((await answer('ann')).state).toMatchObject({ offer: { accepted: true, ready: 1 } });
  expect((await answer('bob')).state).toMatchObject({
    kind: 'matched',
    pace: 'live',
    others: [{ id: a.ids.ann, name: 'Ann' }],
  });
  const t = await tableOf('ann');
  expect(t).toMatchObject({ status: 'playing', matched: true, direct: false, casual: true });
  expect(t.guests).toBeUndefined();
  expect(await leave('ann')).toEqual({ wishes: null, state: { kind: 'idle' } });
  expect(await kind('ann')).toBe('idle');
});

it('keeps a matched table closed and fixed', async () => {
  const at = atTable(a);
  const t = await matched({ ranked: true });
  expect(t.ranked).toBe(true);
  const over = (await at.act('ann', t, 'forfeit', { match: t.match!.id })).body as Table;
  expect(over.status).toBe('over');
  expect(await kind('ann')).toBe('idle');
  expect((await at.act('cy', t, 'join')).status).toBe(409);
  const host = t.host === a.ids.ann ? 'ann' : 'bob';
  expect((await at.act(host, t, 'setup', { casual: true })).status).toBe(409);
  expect((await at.act(host, t, 'settings', { settings: {} })).status).toBe(409);
  expect((await a.as(host)(`/tables/${t.id}/partners`)).body).toEqual([]);
  expect((await a.as(host)(`/tables/${t.id}/brief`)).body.free).toBe(0);
  await at.act('ann', t, 'rematch', {});
  const again = (await at.act('bob', t, 'rematch', {})).body as Table;
  expect(again).toMatchObject({ status: 'playing', matched: true, direct: false });
});

it('leaves out games where players make content', async () => {
  Object.assign((await a.app.catalog.get('trio'))!, { playerContent: { words: 'limited' } });
  clock += BUDGET.matchmaking.gamesMs + 1;
  await probe.sweep();
  expect((await a.as('ann')('/matchmaking', { ...ANY_MATCH, games: ['trio'] })).status).toBe(400);
});

it('keeps matched strangers out of later invitations', async () => {
  const at = atTable(a);
  const t = await matched();
  await at.act('ann', t, 'forfeit', { match: t.match!.id });
  await at.act('ann', t, 'rematch', {});
  await at.act('bob', t, 'rematch', {});
  const mine = await at.open('ann', { game: 'made' });
  const partners = async () => (await a.as('ann')(`/tables/${mine.id}/partners`)).body;
  expect(await partners()).toEqual([]);
  expect((await at.act('ann', mine, 'invite', { player: a.ids.bob })).status).toBe(404);
  // Playing together by choice still counts.
  const chosen = await at.started({ game: 'made' });
  expect(chosen.status).toBe('playing');
  const next = await at.open('ann', { game: 'duel' });
  expect((await a.as('ann')(`/tables/${next.id}/partners`)).body).toMatchObject([
    { id: a.ids.bob },
  ]);
});

it('waits less long for a first move', async () => {
  const at = atTable(a);
  const t = await matched();
  const first = t.match!.observation.seats[0].name.toLowerCase();
  const second = first === 'ann' ? 'bob' : 'ann';
  const seen = await at.see(second, t);
  expect(seen.claim!.at - Date.now()).toBeLessThanOrEqual(L.noShowMs.live);
  await at.move(first, t);
  expect((await at.see(first, t)).claim!.at - Date.now()).toBeGreaterThan(L.noShowMs.live);
});

it('drops whoever declines or misses and keeps the others in line', async () => {
  await look('ann');
  await look('bob');
  expect((await answer('bob', false)).state.kind).toBe('idle');
  expect((await see('ann')).state).toMatchObject({ kind: 'waiting', again: true });
  await look('cy');
  await answer('ann');
  await after(L.acceptMs);
  expect(await see('cy')).toEqual({ wishes: ANY_MATCH, state: { kind: 'idle', ended: 'missed' } });
  expect((await see('ann')).state).toMatchObject({ kind: 'waiting', waitedMs: L.acceptMs });
});

it('lets players change their choices and leave', async () => {
  await look('ann', { games: ['trio'] });
  clock += 5000;
  expect((await look('ann', { games: ['duel'] })).state).toMatchObject({ waitedMs: 5000 });
  await look('bob');
  await leave('bob');
  expect(await kind('ann')).toBe('waiting');
  await leave('ann');
  expect(await count(a.app.store, 'match_searches')).toBe(0);
});

it('ends searches that run out or are abandoned', async () => {
  await look('ann');
  await after(L.awayMs);
  expect((await see('ann')).state).toEqual({ kind: 'idle', ended: 'away' });
  await look('ann');
  clock += L.liveMs;
  await see('ann');
  await probe.sweep();
  expect((await see('ann')).state).toEqual({ kind: 'idle', ended: 'expired' });
  await after(L.keepMs + 1);
  expect(await count(a.app.store, 'match_searches')).toBe(0);
});

it('starts turn-based matches at once and tells everyone', async () => {
  for (const who of ['ann', 'bob']) await a.as(who)('/notifications', { endpoint: who });
  await look('ann', { pace: 'unhurried' });
  await after(86_400_000);
  await look('bob', { pace: 'unhurried' });
  expect(await tableOf('ann')).toMatchObject({
    pace: 'unhurried',
    matched: true,
    status: 'playing',
  });
  expect((await heard()).map((x) => x.to).sort()).toEqual(['ann', 'bob']);
});

it('moves those open to either pace to turn-based play when they step away', async () => {
  await look('ann', { pace: 'either' });
  await after(L.awayMs);
  await look('bob', { pace: 'unhurried' });
  expect((await tableOf('ann')).pace).toBe('unhurried');
});

it('keeps blocked players apart', async () => {
  await a.as('ann')(`/blocks/${a.ids.bob}`, { blocked: true });
  await look('ann');
  expect((await a.as('bob')('/matchmaking/room')).body.waiting.live).toBe(0);
  expect((await look('bob')).state).toMatchObject({ kind: 'waiting', others: 0 });
  await look('cy');
  expect(await kind('ann')).toBe('offer');
  await a.as('cy')(`/blocks/${a.ids.ann}`, { blocked: true });
  await probe.sweep();
  expect(await kind('ann')).toBe('waiting');
  expect(await kind('cy')).toBe('offer');
});

it('forgets deleted and hidden players', async () => {
  await look('ann', { games: ['trio'] });
  await look('bob', { games: ['trio'] });
  await a.remove('ann');
  await a.app.services.get(PLAYERS).setHidden(a.ids.bob, true);
  expect(await count(a.app.store, 'match_searches')).toBe(0);
  expect((await look('cy', { games: ['trio'] })).state).toMatchObject({ others: 0 });
});

it('picks up searches kept from before a restart', async () => {
  await a.app.store.run(
    "INSERT INTO match_searches (player, wishes, since, state, touched) VALUES (?, ?, ?, 'waiting', ?)",
    a.ids.ann,
    JSON.stringify({ ...ANY_MATCH, pace: 'unhurried' }),
    clock,
    clock,
  );
  expect(await kind('ann')).toBe('waiting');
  expect((await look('bob', { pace: 'unhurried' })).state.kind).toBe('matched');
});

it('runs on the server under paid plans and respects the daily allowance', async () => {
  await a.close();
  await boot(true);
  const use = (who: string, n: number) =>
    a.app.store.run(
      "INSERT INTO billing_usage (player, kind, day, used) VALUES (?, 'table.matches', ?, ?)",
      a.ids[who],
      platformDay(),
      n,
    );
  await use('cy', 20);
  expect((await a.as('cy')('/matchmaking/room')).body.refusal).toMatch(/tomorrow/);
  expect((await a.as('cy')('/matchmaking', ANY_MATCH)).status).toBe(409);
  await use('ann', 5);
  const t = await matched();
  expect(t.direct).toBe(false);
  expect(t.device).toBeUndefined();
  const used = await a.app.store.get<{ used: number }>(
    'SELECT used FROM billing_usage WHERE player = ?',
    a.ids.bob,
  );
  expect(used?.used).toBe(1);
});

it('follows what plans give of finding players', async () => {
  await a.close();
  await boot(true, {
    tiers: {
      free: { grants: { 'table.seek': false } },
      pro: { grants: { 'table.matched': 1 } },
    },
  });
  expect(await a.as('cy')('/matchmaking', ANY_MATCH)).toMatchObject({
    status: 403,
    body: { code: 'plan', entitlement: 'table.seek' },
  });
  for (const who of ['ann', 'bob']) await subscribe(a, a.ids[who]);
  await matched();
  expect((await a.as('ann')('/entitlements')).body.usage['table.matched']).toEqual({
    used: 1,
    most: 1,
  });
  expect((await a.as('ann')('/matchmaking/room')).body.refusal).toMatch(/1 matched game/);
  expect(await a.as('ann')('/matchmaking', ANY_MATCH)).toMatchObject({
    status: 429,
    body: { code: 'limit', entitlement: 'table.matched' },
  });
});

/** Asks as `who` from another client. */
const from = (client: string, who: string, path: string, body?: unknown, agent = 'test') =>
  a.call(`/api${path}`, body, {
    cookie: a.cookies[who],
    [CLIENT_HEADER]: client,
    'user-agent': agent,
  });
/** Gives `who` another device, signed in apart. */
async function device(who: string, name: string, client: string, transport = 'web') {
  a.app.services.get(NOTIFICATIONS).transport('apns') ??
    a.app.services.get(NOTIFICATIONS).carry('apns', {
      accept: (o) => ({ endpoint: String(o.endpoint), keys: '' }),
      send: async (d, alert) => {
        alerts.push({ ...alert, to: d.endpoint });
        return 'sent';
      },
    });
  a.cookies[name] = (await signIn(a, who)).cookie;
  expect((await from(client, name, '/notifications', { endpoint: name, transport })).status).toBe(
    200,
  );
}

it('stays on the website while the apps go without', async () => {
  await device('ann', 'browser', 'web');
  await device('ann', 'phone', 'ios/1.2', 'apns');
  await device('ann', 'chrome', 'android');
  for (const client of ['ios/1.2', 'android', 'other']) {
    const ask = (path: string, body?: unknown) => from(client, 'ann', path, body);
    expect((await ask('/session')).body.flags ?? []).not.toContain(MATCHMAKING_FLAG);
    expect((await ask('/matchmaking')).status).toBe(404);
    expect((await ask('/matchmaking/room')).status).toBe(404);
    expect((await ask('/matchmaking', ANY_MATCH)).status).toBe(404);
    expect((await ask('/matchmaking/answer', { offer: 'x', accept: true })).status).toBe(404);
    expect((await ask('/matchmaking/leave', {})).status).toBe(404);
    expect((await ask('/privacy')).body).toMatchObject({
      matchmaking: true,
      matchmakingOnWeb: true,
    });
  }
  await look('ann', { games: ['duel'] });
  await look('bob', { games: ['duel'] });
  const sent = await heard();
  expect(sent.map((g) => g.to)).toEqual(['browser']);
  expect(sent[0].webOnly).toBe(true);
  await answer('ann');
  await answer('bob');
  const t = await tableOf('ann');
  // The game itself carries over.
  expect((await from('android', 'ann', `/tables/${t.id}`)).status).toBe(200);

  flag.onAt(MATCHMAKING_FLAG, 'web', 'android-internal');
  expect((await from('android-internal', 'ann', '/matchmaking')).status).toBe(200);
  expect((await from('android', 'ann', '/matchmaking')).status).toBe(404);
  expect((await a.as(null)('/privacy')).body.matchmakingOnWeb).toBe(true);
  expect((await from('android-internal', 'ann', '/privacy')).body.matchmakingOnWeb).toBeUndefined();

  flag.onAt(MATCHMAKING_FLAG, 'web', 'android');
  expect((await from('android', 'ann', '/matchmaking')).status).toBe(200);
  expect((await a.as(null)('/privacy')).body.matchmakingOnWeb).toBeUndefined();
});
