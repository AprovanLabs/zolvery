import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import {
  type Archive,
  BILLING_TERMS,
  CLIENT_HEADER,
  DEFAULT_PLANS,
  type Entitlements,
  grantedBy,
  plansWith,
} from 'zolvery/platform';
import { periodEnd } from 'zolvery/runtime';
import archive from '../archive';
import { auth, signIn } from '../auth/testing';
import { billing as billingOf } from '../core/app';
import { testServer } from '../core/testing';
import favorites from '../favorites';
import { devConfig, flagsFeature } from '../flags';
import { posthog, readSetting } from '../flags/posthog';
import type { createFlags } from '../flags/rules';
import type { Setting } from '../flags/source';
import { arena } from '../matches/testing';
import { billing, billingSwitch, billingWith, flags, subscribe } from './testing';

const game = defineGame({
  name: 'Daily',
  daily: { optional: true, content: ({ random }) => random.int(0, 100) },
  setup: () => ({ done: false }),
  moves: {
    stop(s) {
      s.done = true;
    },
  },
  end: (s) => (s.done ? { winners: [0] } : null),
});

let a: Awaited<ReturnType<typeof arena>> | undefined;
beforeEach(() => {
  for (const k of ['log', 'warn'] as const) vi.spyOn(console, k).mockImplementation(() => {});
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await a?.close();
  a = undefined;
});
const start = async (env?: NodeJS.ProcessEnv, f = flags) =>
  (a = await arena({ g: game, h: game, i: game }, ['ann'], [archive, favorites, f, billing], env));
const free = (grants: object) => ({ tiers: { free: { grants } } });

it('follows configured plans while running', async () => {
  const s = billingSwitch();
  s.on();
  const t = await start({}, s.flags);
  const ann = t.as('ann');
  const mine = async (): Promise<Entitlements> => (await ann('/entitlements')).body;
  expect((await ann('/session')).body.actor.plans).toBeUndefined();
  expect((await ann('/entitlements/games/g', {})).status).toBe(404);
  expect((await mine()).absent).toContain('ai.credits');

  const set = {
    tiers: { free: { grants: { 'archive.days': 3 } }, max: { status: 'soon' } },
  };
  s.configure(set);
  const page: Archive = (await ann('/games/g/archive')).body;
  expect(page.days.filter((d) => !d.locked)).toHaveLength(3);
  expect(page.note).toBe('The last 3 days are free to play.');
  expect((await ann('/session')).body.actor.plans).toBeUndefined();
  const e = await mine();
  expect(e).toMatchObject({ on: true, plan: 'free', grants: { 'archive.days': 3 } });
  expect(e.upgrades['archive.days']).toBe('pro');
  expect(e.tiers.map((x) => x.status)).toEqual(['on', 'on', 'soon']);

  // A mistake leaves the last good settings.
  s.configure(free({ 'archive.days': -1 }));
  expect(grantedBy(billingOf(t.app).plans, 'free', 'archive.days')).toBe(3);
  expect((await t.as('mod')('/flags')).body.configs[0]).toMatchObject({
    name: 'zolvery-plans',
    value: set,
    refused: expect.stringContaining('archive.days'),
  });

  s.configure({ tiers: { pro: { status: 'off' }, max: { status: 'off' } } });
  expect((await ann('/billing')).body.offers).toEqual([]);
  expect(
    (await ann('/billing/checkout', { offer: 'pro-month', agree: BILLING_TERMS })).status,
  ).toBe(400);

  s.configure(free({ 'archive.days': null }));
  expect((await ann('/games/g/archive')).body.unlock).toBeUndefined();
  s.configure(undefined);
  expect(billingOf(t.app).plans).toEqual(DEFAULT_PLANS);
});

it('sells a plan once what it pays for is provided', async () => {
  const t = await start(billingWith({ tiers: { max: { grants: { 'ai.credits': 400 } } } }));
  const offered = async () =>
    new Set((await t.as('ann')('/billing')).body.offers.map((o: any) => o.plan));
  expect([...(await offered())]).toEqual(['pro']);
  billingOf(t.app).provide('ai.credits');
  expect([...(await offered())]).toEqual(['pro', 'max']);
});

it('caps the different games played in a day', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(periodEnd('day')! - 3600_000);
  const t = await start(billingWith(free({ 'games.daily': 2 })));
  const ann = t.as('ann');
  const today = async () => (await ann('/entitlements')).body.usage['games.daily'];
  expect((await ann('/matches', { game: 'i', daily: true })).status).toBe(200);
  expect((await ann('/matches', { game: 'g', daily: false })).status).toBe(200);
  expect((await ann('/matches', { game: 'g', daily: false, fresh: true })).status).toBe(200);
  expect((await ann('/entitlements/games/h', {})).body).toMatchObject({
    items: ['g', 'h'],
    used: 2,
    most: 2,
  });
  expect(await ann('/matches', { game: 'i', daily: false })).toMatchObject({
    status: 429,
    body: { code: 'limit', entitlement: 'games.daily' },
  });
  expect((await ann('/entitlements/games/i', {})).status).toBe(429);
  expect((await ann('/entitlements/games/nope', {})).status).toBe(404);
  expect((await ann('/entitlements/games/g', {})).status).toBe(200);
  expect((await t.as(null)('/entitlements/games/g', {})).status).toBe(401);

  vi.setSystemTime(periodEnd('day')! + 3600_000);
  expect((await today()).items).toEqual([]);
  await subscribe(t, t.ids.ann);
  expect(await today()).toBeUndefined();
  await t.remove('ann');
  expect(await t.app.store.all('SELECT * FROM billing_games')).toEqual([]);
});

it('keeps placed gates out of app store builds', async () => {
  const t = await start(billingWith(free({ 'game.offline': false, 'games.daily': 3 })));
  const from = async (client: string) => {
    t.headers[CLIENT_HEADER] = client;
    return (await t.as('ann')('/entitlements')).body as Entitlements;
  };
  for (const c of ['web', 'android-internal'])
    expect((await from(c)).grants['game.offline']).toBe(false);
  for (const c of ['ios', 'android', 'other']) {
    const plans = await from(c);
    expect(plans.grants['game.offline']).toBe(true);
    expect(plans.grants['games.daily']).toBeNull();
    expect(plans.upsells['archive.days']).toBe(false);
    expect((await t.as('ann')('/entitlements/games/g', {})).status).toBe(404);
  }
});

it('answers what anyone is entitled to while billing is off', async () => {
  const t = await start({});
  for (const who of ['ann', null])
    expect((await t.as(who)('/entitlements')).body).toMatchObject({
      on: false,
      grants: { 'archive.days': null, 'game.favorites': 200 },
      tiers: [],
    });
});

it('counts and refuses allowances features keep themselves', async () => {
  const t = await start(billingWith(free({ 'game.favorites': 1 })));
  const ann = t.as('ann');
  const keep = (g: string) => ann(`/favorites/${g}`, { account: t.ids.ann, on: true });
  expect((await keep('g')).status).toBe(200);
  expect(await keep('h')).toMatchObject({
    status: 409,
    body: { code: 'limit', entitlement: 'game.favorites' },
  });
  expect((await ann('/entitlements')).body.usage['game.favorites']).toEqual({ used: 1, most: 1 });
  await subscribe(t, t.ids.ann);
  expect((await keep('h')).status).toBe(200);
});

it('reads settings from PostHog payloads', async () => {
  const def = (payload: unknown, more: object = {}, group: object = {}) => ({
    key: 'zolvery-plans',
    active: true,
    filters: {
      groups: [{ properties: [], rollout_percentage: 100, ...group }],
      payloads: payload === undefined ? {} : { true: payload },
    },
    ...more,
  });
  expect(readSetting(def('{"shown":["pro"]}'))).toEqual({ value: { shown: ['pro'] } });
  expect(readSetting(def({ shown: [] }))).toEqual({ value: { shown: [] } });
  expect(readSetting(def('{}', { active: false }))).toBeNull();
  for (const bad of [
    def(undefined),
    def('{'),
    def(JSON.stringify({ x: 'y'.repeat(20_000) })),
    def('{}', {}, { properties: [{ key: 'flag_group', type: 'person', value: 'zolvery-makers' }] }),
  ])
    expect(readSetting(bad)).toHaveProperty('refused');
  const p = posthog({
    key: 'phs_x',
    fetcher: (async () => Response.json({ flags: [def('{}')] })) as any,
  });
  expect((await p.read([], null, ['zolvery-plans']))!.settings!.get('zolvery-plans')).toEqual({
    value: {},
  });
  expect(() => devConfig('{"nope":1}', ['zolvery-plans'])).toThrow();
  expect(() => devConfig('[', [])).toThrow();
});

it('keeps accepted settings through a restart', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'plans-'));
  let settings = new Map<string, Setting>([
    ['zolvery-plans', { value: { tiers: { pro: { status: 'off' } } } }],
  ]);
  let down = false;
  const boot = async () => {
    let live!: Awaited<ReturnType<typeof createFlags>>;
    const f = flagsFeature({
      source: {
        name: 'Remote',
        url: null,
        read: async () => {
          if (down) throw new Error('down');
          return { rules: new Map(), settings, tag: null };
        },
      },
      onReady: (x) => {
        live = x;
      },
    });
    const s = await testServer([auth, f, billing], { dataDir });
    return {
      ...s,
      poll: () => live.refresh(),
      shown: () => plansWith(billingOf(s.app).plans, 'on'),
    };
  };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    let s = await boot();
    await signIn(s, 'ann');
    expect(s.shown()).toEqual(['max']);
    settings = new Map([['zolvery-plans', { refused: 'no' }]]);
    await s.poll();
    expect(s.shown()).toEqual(['max']);
    await s.close();
    down = true;
    s = await boot();
    expect(s.shown()).toEqual(['max']);
    down = false;
    settings = new Map();
    await s.poll();
    expect(s.shown()).toEqual(['pro', 'max']);
    await s.close();
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
