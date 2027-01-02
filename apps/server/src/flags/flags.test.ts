import { mkdtemp, rm } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  type Actor,
  CLIENT_HEADER,
  clientText,
  GUEST,
  profilePath,
  readClient,
} from 'zolvery/platform';
import { auth, signIn } from '../auth/testing';
import { clientOf } from '../core/http';
import { testServer } from '../core/testing';
import { arena } from '../matches/testing';
import flags, { devFlags, flagsFeature } from '.';
import {
  ALL,
  FLAGS,
  FLAGS_SERVICE,
  type FlagInfo,
  type FlagName,
  OFF,
  RETIRED,
  some,
  within,
} from './contract';
import { posthog, posthogFrom, readFlag } from './posthog';
import { type createFlags, flagId } from './rules';
import type { FlagSource, Reading } from './source';
import { switchable } from './testing';

const F: FlagName = 'zolvery-billing';
const MODS = 'zolvery-moderators';
const closers: (() => Promise<void>)[] = [];
let logged: string[];
beforeEach(() => {
  logged = [];
  for (const k of ['log', 'warn', 'error'] as const)
    vi.spyOn(console, k).mockImplementation((...m) => void logged.push(m.join(' ')));
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
  vi.restoreAllMocks();
});

function remote() {
  const r = {
    rules: new Map<string, Reading>(),
    down: false,
    tag: null as string | null,
    source: {
      name: 'Remote',
      url: 'https://flags.test',
      read: async (_, since) => {
        if (r.down) throw new Error('down');
        if (since && since === r.tag) return null;
        return { rules: new Map(r.rules), tag: r.tag };
      },
    } as FlagSource,
  };
  return r;
}

async function boot(
  o: {
    source?: FlagSource;
    dataDir?: string;
    list?: Record<string, FlagInfo>;
    env?: NodeJS.ProcessEnv;
  } = {},
) {
  let live!: Awaited<ReturnType<typeof createFlags>>;
  const f = o.source
    ? flagsFeature({
        source: o.source,
        list: o.list,
        onReady: (x) => {
          live = x;
        },
      })
    : flags;
  const s = await testServer([auth, f], { dataDir: o.dataDir, env: o.env });
  let closed = false;
  const close = async () => {
    if (!closed) await s.close();
    closed = true;
  };
  closers.push(close);
  const service = s.app.services.get(FLAGS_SERVICE);
  return {
    ...s,
    close,
    flags: service,
    on: (a: Actor) => service.on(F, service.subject(a)),
    poll: () => live.refresh(),
    status: async () => live.status(),
    idOf: async (a: Actor) => (await live.idOf(a)).id,
  };
}

it('lists flags with lasting names and a review date', () => {
  for (const [name, f] of Object.entries(FLAGS)) {
    expect(name).toMatch(/^zolvery(-[a-z0-9]+)+$/);
    expect(name).not.toMatch(/-(disable|no|new|v2|test)(-|$)/);
    expect(RETIRED).not.toContain(name);
    expect(f.review).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(Date.parse(f.review) - Date.now()).toBeLessThanOrEqual(90 * 86_400_000);
    expect(f.owner && f.title && f.about).toBeTruthy();
  }
});

it('is off without a source', async () => {
  const s = await boot();
  const mod = await signIn(s, 'mod', { moderator: true });
  expect(s.on(mod.actor)).toBe(false);
  expect(s.flags.everyone(F)).toBe(false);
  expect((await s.call('/api/flags', undefined, mod.headers)).body).toMatchObject({
    source: null,
    checked: null,
    flags: Object.keys(FLAGS).map((name) => ({ name, mode: 'off' })),
  });
});

it('follows rules for some and for everyone', async () => {
  const r = remote();
  const s = await boot({ source: r.source });
  const heard: string[] = [];
  s.flags.onChange((n) => heard.push(n));
  const ann = await signIn(s, 'ann');
  const bob = await signIn(s, 'bob');
  const mod = await signIn(s, 'mod', { moderator: true });
  const maker = await signIn(s, 'maker', { maker: true });
  const guest: Actor = { ...ann.actor, guest: { until: 1 } };

  const id = await s.idOf(ann.actor);
  expect(id).toMatch(/^zolvery-[0-9a-f]{16,}$/);
  r.rules.set(F, { rule: some([id, 'zolvery-0000000000000000', bob.id], [MODS]) });
  await s.poll();
  await s.poll();
  expect(heard).toEqual([F]);
  expect([ann.actor, bob.actor, mod.actor, maker.actor, guest, GUEST].map(s.on)).toEqual([
    true,
    false,
    true,
    false,
    false,
    false,
  ]);
  expect([s.flags.anyone(F), s.flags.everyone(F)]).toEqual([true, false]);
  expect((await s.call('/api/session', undefined, ann.headers)).body.flags).toBeUndefined();
  expect(logged.join('\n')).toContain(`some ${MODS} accounts=1`);
  expect(logged.join('\n')).not.toContain(id);
  expect(logged.join('\n')).not.toContain(ann.id);

  expect((await s.call('/api/flags', undefined, ann.headers)).status).toBe(403);
  expect((await s.call('/api/flags/id', { player: 'ann' }, ann.headers)).status).toBe(403);
  expect((await s.call('/api/flags', undefined, mod.headers)).body.flags[0]).toMatchObject({
    mode: 'some',
    groups: [MODS],
    accounts: [{ id: ann.id, name: 'ann' }],
  });
  const ask = (player: unknown) => s.call('/api/flags/id', { player }, mod.headers);
  const want = { id, player: { id: ann.id, name: 'ann' }, on: [F] };
  expect((await ask(' ANN ')).body).toEqual(want);
  expect((await ask(`https://zolvery.test${profilePath(ann.id)}?x=1`)).body).toEqual(want);
  expect((await ask('bob')).body.on).toEqual([]);
  expect((await ask('nobody')).status).toBe(404);
  expect((await ask('')).status).toBe(400);

  r.rules.set(F, { rule: ALL });
  await s.poll();
  expect(s.flags.everyone(F) && s.on(GUEST) && s.on(guest)).toBe(true);

  r.rules.set(F, { refused: 'Nope.' });
  await s.poll();
  await s.poll();
  expect(s.flags.everyone(F)).toBe(true);
  expect((await s.status()).flags[0].refused).toBe('Nope.');
  expect(logged.filter((l) => l.includes('Nope.'))).toHaveLength(1);

  r.rules.delete(F);
  await s.poll();
  expect(s.flags.anyone(F)).toBe(false);
  expect((await s.status()).flags[0].refused).toBeUndefined();
});

it('lets the owner refuse a rule and reconsiders it on every poll', async () => {
  const r = remote();
  r.tag = '1';
  r.rules.set(F, { rule: some([], [MODS]) });
  const s = await boot({ source: r.source });
  let why: string | null = 'Not yet.';
  s.flags.guard(F, (rule) => (rule.mode === 'all' ? why : null));
  expect(() => s.flags.guard(F, () => null)).toThrow();
  r.tag = '2';
  r.rules.set(F, { rule: ALL });
  await s.poll();
  expect((await s.status()).flags[0]).toMatchObject({ mode: 'some', refused: 'Not yet.' });
  await s.poll();
  expect(s.flags.everyone(F)).toBe(false);
  why = null;
  await s.poll();
  expect(s.flags.everyone(F)).toBe(true);
  expect((await s.status()).flags[0].refused).toBeUndefined();
});

it('keeps saved rules through restarts and outages', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'flags-'));
  closers.push(() => rm(dataDir, { recursive: true, force: true }));
  const r = remote();
  let s = await boot({ source: r.source, dataDir });
  const ann = await signIn(s, 'ann');
  r.rules.set(F, { rule: some([await s.idOf(ann.actor)], []) });
  await s.poll();
  await s.close();

  r.down = true;
  s = await boot({ source: r.source, dataDir });
  expect(s.on(ann.actor)).toBe(true);
  await s.poll();
  expect(await s.status()).toMatchObject({ checked: null, failure: 'down' });
  expect(logged.filter((l) => l.includes('down'))).toHaveLength(1);
  await s.app.store.run("UPDATE flag_rules SET rule = 'broken'");
  await s.close();

  s = await boot({ source: r.source, dataDir });
  expect(s.flags.anyone(F)).toBe(false);
  r.down = false;
  await s.poll();
  expect(s.on(ann.actor)).toBe(true);
  expect((await s.status()).failure).toBeNull();
  s.flags.guard(F, (rule) => (rule.mode === 'off' ? null : 'No longer.'));
  expect(s.flags.anyone(F)).toBe(false);
  await s.close();

  s = await boot({ source: r.source, dataDir });
  expect(s.on(ann.actor)).toBe(true);
  await s.close();
  s = await boot({ dataDir });
  expect(s.flags.anyone(F)).toBe(false);
  expect(await s.app.store.all('SELECT * FROM flag_rules')).toEqual([]);
});

it('gives one flag id to concurrent asks and reads rules without a query', async () => {
  const sent: string[] = [];
  const s = await testServer([auth, flags], {
    env: { ZOLVERY_FLAGS: F },
    db: { queue: false, onQuery: (q) => void sent.push(q) },
  });
  closers.push(() => s.close());
  const { id, actor } = await signIn(s, 'ann');
  const ids = await Promise.all([1, 2, 3].map(() => flagId(s.app.store, id)));
  expect(new Set(ids).size).toBe(1);
  const service = s.app.services.get(FLAGS_SERVICE);
  sent.length = 0;
  expect(service.on(F, service.subject(actor))).toBe(true);
  expect(service.everyone(F)).toBe(true);
  expect(sent).toEqual([]);
});

it('forgets deleted accounts', async () => {
  const r = remote();
  let live!: Awaited<ReturnType<typeof createFlags>>;
  const f = flagsFeature({
    source: r.source,
    onReady: (x) => {
      live = x;
    },
  });
  const a = await arena({}, ['ann'], [f]);
  closers.push(a.close);
  const service = a.app.services.get(FLAGS_SERVICE);
  const { id } = (await a.as('mod')('/flags/id', { player: 'ann' })).body;
  r.rules.set(F, { rule: some([id], []) });
  await live.refresh();
  expect(service.anyone(F)).toBe(true);
  await a.remove('ann');
  expect(service.anyone(F)).toBe(false);
  expect(await a.app.store.all('SELECT * FROM flag_ids')).toEqual([]);
  expect(JSON.stringify(await a.app.store.all('SELECT * FROM flag_rules'))).not.toContain(id);
  await live.refresh();
  expect(service.anyone(F)).toBe(false);
});

it('tells the browser about flags meant for it and marks overdue reviews', async () => {
  const r = remote();
  r.rules.set(F, { rule: ALL });
  const s = await boot({
    source: r.source,
    list: { [F]: { ...FLAGS[F], client: true, review: '2020-01-01' } },
  });
  expect((await s.call('/api/session')).body.flags).toEqual([F]);
  expect((await s.status()).flags[0]).toMatchObject({
    title: FLAGS[F].title,
    overdue: true,
    mode: 'all',
  });
  expect(s.flags.on('zolvery-unknown' as FlagName, s.flags.subject(GUEST))).toBe(false);
  expect(s.flags.subject(null as unknown as Actor).account).toBeNull();
});

it('reads ZOLVERY_FLAGS in development only and PostHog only outside it', async () => {
  const s = await boot({ env: { ZOLVERY_FLAGS: F } });
  expect(s.flags.everyone(F)).toBe(true);
  expect(() => devFlags('zolvery-nope', [F])).toThrow();
  expect([...devFlags(` ${F}, `, [F])]).toEqual([[F, ALL]]);

  const fetcher = vi.spyOn(globalThis, 'fetch');
  const d = await boot({ env: { POSTHOG_SECRET_KEY: 'phs_x' } });
  expect(d.flags.anyone(F)).toBe(false);
  expect(fetcher.mock.calls.some(([u]) => String(u).includes('posthog'))).toBe(false);

  const p = await boot({ env: { ZOLVERY_DEV: '0', ZOLVERY_FLAGS: F } });
  expect(p.flags.anyone(F)).toBe(false);

  const t = switchable();
  t.on(F);
  const u = await testServer([auth, t.feature]);
  closers.push(u.close);
  expect(u.app.services.get(FLAGS_SERVICE).everyone(F)).toBe(true);
  t.off(F);
  expect(u.app.services.get(FLAGS_SERVICE).everyone(F)).toBe(false);
});

const def = (groups: unknown[], more: object = {}, top: object = {}) => ({
  id: 1,
  key: F,
  active: true,
  deleted: false,
  ensure_experience_continuity: false,
  evaluation_runtime: 'server',
  bucketing_identifier: 'distinct_id',
  filters: {
    groups,
    multivariate: null,
    aggregation_group_type_index: null,
    payloads: {},
    ...more,
  },
  ...top,
});
const set = (properties: unknown[], rollout_percentage: number | null = 100) => ({
  properties,
  rollout_percentage,
  variant: null,
  condition_id: 'c1',
  description: 'Early players',
  aggregation_group_type_index: null,
});
const is = (key: string, value: unknown, more: object = {}) => ({
  key,
  value,
  type: 'person',
  operator: 'exact',
  ...more,
});

it('reads PostHog definitions', () => {
  const rule = (d: Record<string, any>) => readFlag(d);
  expect(rule(def([set([])], {}, { active: false }))).toEqual({ rule: OFF });
  expect(rule(def([set([])], {}, { deleted: true }))).toEqual({ rule: OFF });
  expect(rule(def([set([], 0)]))).toEqual({ rule: OFF });
  expect(rule(def([set([])]))).toEqual({ rule: ALL });
  expect(rule(def([set([], null)], { version: 1, multivariate: { variants: [] } }))).toEqual({
    rule: ALL,
  });
  expect(
    rule(
      def([
        set([is('flag_account', ['ZOLVERY-AA', 'zolvery-bb'])]),
        set([is('flag_group', 'Zolvery-Moderators', { operator: undefined })]),
        set([], 0),
      ]),
    ),
  ).toEqual({ rule: some(['zolvery-aa', 'zolvery-bb'], [MODS]) });
  expect(rule(def([set([is('flag_group', MODS)]), set([])]))).toEqual({ rule: ALL });

  const many = Array.from({ length: 101 }, (_, i) => `zolvery-${i}`);
  for (const bad of [
    def([set([])], {}, { ensure_experience_continuity: true }),
    def([set([])], {}, { bucketing_identifier: 'device_id' }),
    def([set([])], { version: 2 }),
    def([set([])], { groups: undefined }),
    def([set([])], { multivariate: { variants: [{ key: 'a' }] } }),
    def([set([])], { holdout: { exclusion_percentage: 10 } }),
    def([set([])], { feature_enrollment: true }),
    def([set([])], { aggregation_group_type_index: 0 }),
    def([set([], 50)]),
    def([{ ...set([]), aggregation_group_type_index: 0 }]),
    def([set([is('flag_group', MODS), is('flag_account', 'x')])]),
    def([set([is('flag_group', MODS, { type: 'cohort' })])]),
    def([set([is('flag_group', MODS, { operator: 'is_not' })])]),
    def([set([is('flag_group', MODS, { negation: true })])]),
    def([set([is('flag_account', 5)])]),
    def([set([is('flag_group', 'other-group')])]),
    def([set([is('email', 'a@b.c')])]),
    def([set([is('flag_account', many)])]),
    def([set([]), set([], 10)]),
  ])
    expect(rule(bad), JSON.stringify(bad)).toHaveProperty('refused');
});

it('polls PostHog with the key and the last ETag', async () => {
  const calls: { url: string; init: RequestInit & { headers: any } }[] = [];
  const answers = [
    Response.json(
      { flags: [def([set([])]), def([], {}, { key: 'other' })] },
      { headers: { etag: '"1"' } },
    ),
    new Response(null, { status: 304 }),
    new Response('no', { status: 401 }),
    new Response('no', { status: 402 }),
    Response.json({}),
    new Response('secret body'),
  ];
  const p = posthog({
    key: 'phs_x',
    fetcher: (async (url: string, init: any) => {
      calls.push({ url, init });
      return answers.shift()!;
    }) as typeof fetch,
  });
  expect(p.url).toBe('https://us.posthog.com/feature_flags');
  const got = (await p.read([F], null))!;
  expect([...got.rules]).toEqual([[F, { rule: ALL }]]);
  expect(calls[0].url).toBe('https://us.i.posthog.com/flags/definitions');
  expect(calls[0].init.headers.authorization).toBe('Bearer phs_x');
  expect(calls[0].init.redirect).toBe('error');
  expect(await p.read([F], got.tag)).toBeNull();
  expect(calls[1].init.headers['if-none-match']).toBe('"1"');
  await expect(p.read([F], got.tag)).rejects.toThrow('401');
  await expect(p.read([F], got.tag)).rejects.toThrow('quota');
  await expect(p.read([F], got.tag)).rejects.toThrow();
  await expect(p.read([F], got.tag)).rejects.toThrow('no list of flags');

  expect(posthogFrom({})).toBeNull();
  expect(
    posthogFrom({ POSTHOG_SECRET_KEY: 'phs_x', POSTHOG_HOST: 'https://eu.i.posthog.com' })?.url,
  ).toBe('https://eu.posthog.com/feature_flags');
  expect(() => posthogFrom({ POSTHOG_SECRET_KEY: 'phx_x' })).toThrow();
  expect(() =>
    posthogFrom({ POSTHOG_SECRET_KEY: 'phs_x', POSTHOG_HOST: 'https://example.com' }),
  ).toThrow();
});

it('tells clients apart', () => {
  const of = (said?: string, agent = 'Mozilla/5.0') =>
    clientOf({ headers: { [CLIENT_HEADER]: said, 'user-agent': agent } } as any as IncomingMessage);
  expect(of('web')).toEqual({ platform: 'web' });
  expect(of()).toEqual({ platform: 'other' });
  expect(of('tv')).toEqual({ platform: 'other' });
  expect(of('ios/1.2')).toEqual({ platform: 'ios', version: '1.2' });
  expect(of('android')).toEqual({ platform: 'android' });
  expect(of('web', 'Mobile/15E148 ZolveryApp/2')).toEqual({ platform: 'ios' });
  expect(of(undefined, 'Zolvery/1.1 ZolveryApp/2')).toEqual({ platform: 'ios', version: '1.1' });
  expect(of('ios/1.3', 'Mobile/15E148 ZolveryApp/2')).toEqual({ platform: 'ios', version: '1.3' });
  expect(of('other', 'Mobile/15E148 ZolveryApp/2')).toEqual({ platform: 'other' });
  expect(of('web', 'Zolvery/0.1')).toEqual({ platform: 'other' });

  const channel = 'internal';
  const inside = 'Zolvery/1.1 ZolveryApp/2 ZolveryChannel/internal';
  expect(of('android-internal')).toEqual({ platform: 'android', channel });
  expect(of(undefined, inside)).toEqual({ platform: 'ios', version: '1.1', channel });
  expect(
    of('ios/1.1', 'Mobile/15E148 ZolveryApp/2 ZolveryChannel/internal ZolveryHandoff/1'),
  ).toEqual({
    platform: 'ios',
    version: '1.1',
    channel,
  });
  expect(of('other', inside)).toEqual({ platform: 'other' });
  // Only the iOS app's own user agent names its channel.
  expect(of('ios-internal/1.1', 'Mobile/15E148 ZolveryApp/2')).toEqual({
    platform: 'ios',
    version: '1.1',
  });
  expect(of('ios-internal')).toEqual({ platform: 'ios' });
  expect(of('web-internal')).toEqual({ platform: 'other' });
  expect(of('android-beta')).toEqual({ platform: 'other' });
  expect(clientText({ platform: 'ios', version: '1.1', channel })).toBe('ios-internal/1.1');
});

it('limits a flag to internal builds of the apps', async () => {
  const W: FlagName = 'zolvery-friends';
  const r = remote();
  r.rules.set(W, { rule: within(ALL, ['web', 'ios-internal', 'android-internal']) });
  const s = await boot({ source: r.source });
  const ann = await signIn(s, 'ann');
  const at = (c: string) => s.flags.on(W, s.flags.subject(ann.actor, readClient(c)));
  expect(
    ['web', 'ios-internal/1.1', 'android-internal', 'ios/1.1', 'android', 'other'].map(at),
  ).toEqual([true, true, true, false, false, false]);
  const seen = async (agent: string) =>
    (await s.call('/api/session', undefined, { ...ann.headers, 'user-agent': agent })).body.flags;
  expect(await seen('Zolvery/1.1 ZolveryApp/2 ZolveryChannel/internal')).toEqual([W]);
  expect(await seen('Zolvery/1.1 ZolveryApp/2')).toBeUndefined();
  // The public still gets it on the website alone.
  expect(s.flags.webOnly(W)).toBe(true);
  expect(s.flags.webOnly(W, readClient('web'))).toBe(true);
  expect(s.flags.webOnly(W, readClient('android'))).toBe(true);
  expect(s.flags.webOnly(W, readClient('android-internal'))).toBe(false);

  r.rules.set(W, { rule: within(ALL, ['ios@1.2']) });
  await s.poll();
  expect(at('ios-internal/1.2')).toBe(true);
  expect(at('ios-internal/1.1')).toBe(false);
  expect([...devFlags(`${W}:web+ios-internal@1.2`, [W])]).toEqual([
    [W, { mode: 'all', platforms: ['ios-internal@1.2', 'web'] }],
  ]);
});

it('limits a flag to the places it declares or its rule names', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'flags-'));
  closers.push(() => rm(dataDir, { recursive: true, force: true }));
  const W: FlagName = 'zolvery-friends';
  const r = remote();
  r.rules.set(W, { rule: ALL });
  r.rules.set(F, { rule: within(ALL, ['web']) });
  let s = await boot({ source: r.source, dataDir });
  const ann = await signIn(s, 'ann');
  const at = (c: string) => s.flags.on(W, s.flags.subject(ann.actor, readClient(c)));
  const seen = async (c: string) =>
    (await s.call('/api/session', undefined, { ...ann.headers, [CLIENT_HEADER]: c })).body.flags;
  const status = async (n: string) => (await s.status()).flags.find((f) => f.name === n);

  expect(await status(F)).toMatchObject({ mode: 'off', refused: expect.any(String) });
  expect((await status(W))?.platforms).toEqual(['web']);
  expect([at('web'), at('ios/9'), at('android'), at('other')]).toEqual([true, false, false, false]);
  expect(s.flags.on(W, s.flags.subject(ann.actor))).toBe(false);
  expect(s.flags.granted(W, s.flags.subject(ann.actor))).toBe(true);
  expect(s.flags.webOnly(W)).toBe(true);
  expect(s.flags.webOnly(F)).toBe(false);
  expect(await seen('web')).toEqual([W]);
  expect(await seen('android')).toBeUndefined();
  expect((await s.call('/api/session', undefined, ann.headers)).body.flags).toBeUndefined();

  r.rules.set(W, { rule: within(some([await s.idOf(ann.actor)], []), ['ios@1.2', 'web']) });
  await s.poll();
  await s.close();
  r.down = true;
  s = await boot({ source: r.source, dataDir });
  expect([at('web'), at('ios/1.2'), at('ios/1.10'), at('ios/1.1.9'), at('ios')]).toEqual([
    true,
    true,
    true,
    false,
    false,
  ]);
  expect(s.flags.webOnly(W)).toBe(false);
  expect([...devFlags(`${W}:web+ios@1.2`, [W])]).toEqual([
    [W, { mode: 'all', platforms: ['ios@1.2', 'web'] }],
  ]);
  expect(() => devFlags(`${W}:tv`, [W])).toThrow();
});

it('reads platforms from PostHog definitions', () => {
  const on = (...v: string[]) => is('flag_platform', v);
  const mods = is('flag_group', MODS);
  expect(readFlag(def([set([on('web', 'ios-internal', 'Android-Internal')])]))).toEqual({
    rule: { mode: 'all', platforms: ['android-internal', 'ios-internal', 'web'] },
  });
  expect(readFlag(def([set([on('web', 'IOS@1.2')])]))).toEqual({
    rule: { mode: 'all', platforms: ['ios@1.2', 'web'] },
  });
  expect(
    readFlag(def([set([mods, on('web')]), set([on('web'), is('flag_account', 'a')])])),
  ).toEqual({ rule: { mode: 'some', accounts: ['a'], groups: [MODS], platforms: ['web'] } });
  for (const bad of [
    [set([on('tv')])],
    [set([on()])],
    [set([on('web@1')])],
    [set([on('ios@soon')])],
    [set([on('web-internal')])],
    [set([on('ios-beta')])],
    [set([on('web'), on('ios')])],
    [set([mods, on('web')]), set([is('flag_account', 'a')])],
    [set([on('web')]), set([mods, on('ios')])],
  ])
    expect(readFlag(def(bad)), JSON.stringify(bad)).toHaveProperty('refused');
});
