import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type Archive, BILLING_TERMS, CLIENT_HEADER, DEFAULT_PLANS } from 'zolvery/platform';
import { periodEnd } from 'zolvery/runtime';
import archive from '../archive';
import { auth, signIn } from '../auth/testing';
import { billing as billingOf } from '../core/app';
import { testServer } from '../core/testing';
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
  (a = await arena({ g: game, h: game, i: game }, ['ann'], [archive, f, billing], env));

it('follows configured plans while running', async () => {
  const s = billingSwitch();
  s.on();
  const t = await start({}, s.flags);
  const ann = t.as('ann');
  expect((await ann('/session')).body.actor.plans).toBeUndefined();
  expect((await ann('/billing/games')).status).toBe(404);

  s.configure({ limits: { archiveDays: { free: 3 } }, shown: ['pro'], soon: ['max'] });
  const page: Archive = (await ann('/games/g/archive')).body;
  expect(page.days.filter((d) => !d.locked)).toHaveLength(3);
  expect(page.note).toBe('The last 3 days are free to play.');
  expect((await ann('/session')).body.actor.plans.soon).toEqual(['max']);
  expect((await ann('/billing')).body.plans.shown).toEqual(['pro']);

  // A mistake leaves the last good settings.
  s.configure({ limits: { archiveDays: { free: -1 } } });
  expect(billingOf(t.app).plans.limits.archiveDays.free).toBe(3);
  expect((await t.as('mod')('/flags')).body.configs[0]).toMatchObject({
    name: 'zolvery-plans',
    value: { shown: ['pro'] },
    refused: expect.stringContaining('archiveDays'),
  });

  s.configure({ shown: [] });
  expect((await ann('/billing')).body.offers).toEqual([]);
  expect(
    (await ann('/billing/checkout', { offer: 'pro-month', agree: BILLING_TERMS })).status,
  ).toBe(400);

  s.configure({ features: { 'archive.full': 'free' } });
  expect((await ann('/games/g/archive')).body.unlock).toBeUndefined();
  s.configure(undefined);
  expect(billingOf(t.app).plans).toEqual(DEFAULT_PLANS);
});

it('sells a plan once what it pays for is provided', async () => {
  const t = await start(billingWith({ features: { 'ai.credits': 'max' } }));
  const offered = async () =>
    new Set((await t.as('ann')('/billing')).body.offers.map((o: any) => o.plan));
  expect([...(await offered())]).toEqual(['pro']);
  billingOf(t.app).provide('ai.credits');
  expect([...(await offered())]).toEqual(['pro', 'max']);
});

it('caps the different games played in a day', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(periodEnd('day')! - 3600_000);
  const t = await start(billingWith({ limits: { dailyGames: { free: 2 } } }));
  const ann = t.as('ann');
  expect((await ann('/matches', { game: 'i', daily: true })).status).toBe(200);
  expect((await ann('/matches', { game: 'g', daily: false })).status).toBe(200);
  expect((await ann('/matches', { game: 'g', daily: false, fresh: true })).status).toBe(200);
  expect((await ann('/billing/games/h', {})).body).toMatchObject({ played: ['g', 'h'], most: 2 });
  expect(await ann('/matches', { game: 'i', daily: false })).toMatchObject({
    status: 429,
    body: { code: 'games' },
  });
  expect((await ann('/billing/games/i', {})).status).toBe(429);
  expect((await ann('/billing/games/nope', {})).status).toBe(404);
  expect((await ann('/billing/games/g', {})).status).toBe(200);
  expect((await t.as(null)('/billing/games')).status).toBe(401);

  vi.setSystemTime(periodEnd('day')! + 3600_000);
  expect((await ann('/billing/games')).body.played).toEqual([]);
  await subscribe(t, t.ids.ann);
  expect((await ann('/billing/games')).status).toBe(404);
  await t.remove('ann');
  expect(await t.app.store.all('SELECT * FROM billing_games')).toEqual([]);
});

it('keeps placed gates out of app store builds', async () => {
  const t = await start(
    billingWith({ features: { 'game.offline': 'pro' }, limits: { dailyGames: { free: 3 } } }),
  );
  const from = async (client: string) => {
    t.headers[CLIENT_HEADER] = client;
    return (await t.as('ann')('/session')).body.actor.plans;
  };
  for (const c of ['web', 'android-internal'])
    expect((await from(c)).features['game.offline']).toBe('pro');
  for (const c of ['ios', 'android', 'other']) {
    const plans = await from(c);
    expect(plans.features['game.offline']).toBe('free');
    expect(plans.limits.dailyGames.free).toBeNull();
    expect(plans.upsells.archive).toBe(false);
    expect((await t.as('ann')('/billing/games')).status).toBe(404);
  }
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
  let settings = new Map<string, Setting>([['zolvery-plans', { value: { shown: ['max'] } }]]);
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
    return { ...s, poll: () => live.refresh(), shown: () => billingOf(s.app).plans.shown };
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
