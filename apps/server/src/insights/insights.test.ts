import { afterEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { CLIENT_HEADER, type GameSummary } from 'zolvery/platform';
import { addDays, platformDay } from 'zolvery/runtime';
import { collector } from 'zolvery/telemetry/testing';
import { BILLING, NO_BILLING, telemetry } from '../core/app';
import { posthogEvents, type ServerEvent } from '../flags/posthog';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import privacy from '../privacy';
import { fakePublishing } from '../publish/testing';
import stats from '../stats';
import tables from '../tables';
import { TABLES } from '../tables/events';
import { atTable, rally } from '../tables/testing';
import { telemetryFeature } from '../telemetry';
import usage from '../usage';
import type { Usage } from '../usage/service';
import feature, { INSIGHTS, type InsightsConfig, insightsFeature, insightsFrom } from '.';
import { ratingsOf } from './ratings';
import { DAY_EVENT, dayReport, dayStart, GAME_EVENT, MATCHES_EVENT, returns } from './report';
import { ACTIVITY_EVENT, tally } from './tally';

const solo = defineGame({
  name: 'Solo',
  setup: () => ({ done: false }),
  moves: {
    win(s) {
      s.done = true;
    },
  },
  end: (s) => (s.done ? { winners: [0] } : null),
  boards: { best: { title: 'Best', score: () => 1 } },
});

let a: Awaited<ReturnType<typeof arena>> | undefined;
afterEach(async () => {
  await a?.close();
  a = undefined;
});

async function start(more: Partial<InsightsConfig> = {}, others: any[] = []) {
  const sent: ServerEvent[] = [];
  let clock = Date.now();
  const f = insightsFeature({
    send: async (e) => void sent.push(...e),
    now: () => clock,
    least: 2,
    ...more,
  });
  a = await arena(
    { solo, rally },
    ['ann', 'bob'],
    [fakePublishing().feature, stats, usage, tables, moderation, f, privacy, ...others],
  );
  const s = a;
  const svc = s.app.services.get(INSIGHTS);
  await svc.run();
  sent.length = 0;
  const tomorrow = async () => {
    await s.app.services.get(TABLES).told();
    clock += 86_400_000;
    await svc.run();
  };
  const named = (e: string) => sent.filter((x) => x.event === e).map((x) => x.properties);
  return { s, sent, svc, tomorrow, named };
}

it('stays off unless configured, with both wider switches off', async () => {
  const live = { dev: false, origin: 'https://example.test' };
  const on = { ZOLVERY_INSIGHTS: 'posthog', POSTHOG_PROJECT_TOKEN: 'phc_x' };
  expect(insightsFrom({ ...live, env: { POSTHOG_PROJECT_TOKEN: 'phc_x' } })).toBeNull();
  expect(insightsFrom({ ...live, env: on })).toMatchObject({ platforms: false, plans: false });
  expect(
    insightsFrom({ ...live, env: { ...on, ZOLVERY_INSIGHTS_PLATFORMS: 'on' } })?.platforms,
  ).toBe(true);
  expect(insightsFrom({ ...live, dev: true, env: on })).toBeNull();
  expect(() => insightsFrom({ ...live, env: { ZOLVERY_INSIGHTS: 'posthog' } })).toThrow(/TOKEN/);
  expect(() => insightsFrom({ ...live, env: { ZOLVERY_INSIGHTS: '1' } })).toThrow(/off or/);
  expect(() => insightsFrom({ ...live, env: { ...on, ZOLVERY_INSIGHTS_PLANS: '1' } })).toThrow(
    /off or on/,
  );
  a = await arena({}, [], [feature, privacy]);
  expect(a.app.services.find(INSIGHTS)).toBeUndefined();
  expect((await a.as(null)('/privacy')).body).not.toHaveProperty('insights');
});

it('measures who comes back', () => {
  const ages = new Map([
    ['a', new Set([0])],
    ['b', new Set([1, 0])],
    ['c', new Set([1])],
    ['d', new Set([7, 3])],
    ['e', new Set([30, 2])],
    ['f', new Set([30, 20])],
  ]);
  expect(returns(ages, 1)).toMatchObject({
    players: 2,
    new_players: 1,
    returning_players: 1,
    week_players: 5,
    month_players: 6,
    repeat_players: 2,
    d1_cohort: 2,
    d1_returned: 1,
    d1_rate: 0.5,
    d7_rate: 1,
    d30_rate: 0.5,
  });
  expect(returns(ages, 5)).not.toHaveProperty('d1_rate');
});

it('leaves out games with few players and names no one', () => {
  const g = (slug: string) =>
    ({
      slug,
      ownerId: null,
      manifest: { seats: { min: 1, max: 1 }, daily: null, boards: [] },
    }) as unknown as GameSummary;
  const day = '2027-01-10';
  expect(platformDay(dayStart(day))).toBe(day);
  expect(platformDay(dayStart(day) - 1)).toBe(addDays(day, -1));
  const row = (game: string, player: string) => ({ game, player, day, served: 1 });
  const input = {
    day,
    games: [g('big'), g('small')],
    rows: [row('big', 'p1'), row('big', 'p2'), row('small', 'p1'), row('hidden', 'p3')],
    matches: [],
    least: 2,
    most: 10,
  };
  const events = dayReport(input);
  expect(events.map((e) => e.event)).toEqual([DAY_EVENT, GAME_EVENT]);
  expect(events[0].properties).toMatchObject({ players: 2, games_per_player: 1.5 });
  expect(events[1].properties).toMatchObject({ game: 'big', players: 2 });
  expect(JSON.stringify(events)).not.toMatch(/p1|hidden/);
  expect(dayReport(input).map((e) => e.uuid)).toEqual(events.map((e) => e.uuid));
  expect(events[0].uuid).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
});

it('reports a day of play once', async () => {
  const { s, sent, svc, tomorrow, named } = await start();
  expect((await s.as(null)('/privacy')).body).toMatchObject({ insights: true });
  const m = await s.play('ann', 'solo', ['win']);
  await s.play('bob', 'solo', ['win']);
  await s.as('ann')('/games/solo/rating', { up: true });
  await s.as('bob')('/games/solo/rating', { up: false, reason: 'hard' });
  const t = await atTable(s).started();
  await tomorrow();
  await svc.run();
  expect(named(DAY_EVENT)).toHaveLength(1);
  expect(named(DAY_EVENT)[0]).toMatchObject({ segment: 'all', players: 2, new_players: 2 });
  expect(named(GAME_EVENT)).toEqual([
    expect.objectContaining({
      game: 'solo',
      has_leaderboard: true,
      players: 2,
      likes: 1,
      dislikes: 1,
      like_rate: 0.5,
      top_dislike: 'hard',
      started: 2,
      finished: 2,
      won: 2,
    }),
  ]);
  expect(named(MATCHES_EVENT)).toContainEqual(
    expect.objectContaining({ kind: 'ranked', opponents: 'solo', finished: 2, online: false }),
  );
  expect(named(ACTIVITY_EVENT)).toContainEqual(
    expect.objectContaining({ what: 'table', event: 'started', pace: 'turn_based', count: 1 }),
  );
  const text = JSON.stringify(sent);
  for (const word of [m.id, t.id, s.ids.ann, 'Ann', 'platform', 'chat'])
    expect(text).not.toContain(word);
  expect(s.app.observer).toBeNull();
});

it('splits by platform and counts chat games only when switched on', async () => {
  const to = collector();
  const { s, tomorrow, named } = await start({ platforms: true }, [telemetryFeature({ to })]);
  expect((await s.as(null)('/privacy')).body.insightsPlatforms).toBe(true);
  const g = (await s.app.catalog.get('rally'))!;
  Object.assign(g, { ownerId: null, app: { chat: {} } });
  s.headers[CLIENT_HEADER] = 'ios/1.0';
  const t = (await s.as('ann')('/tables', { game: 'rally', preset: 'chat' })).body;
  s.headers[CLIENT_HEADER] = 'web';
  await atTable(s).act('bob', t, 'join');
  await tomorrow();
  const got = named(ACTIVITY_EVENT);
  expect(got).toContainEqual(
    expect.objectContaining({ what: 'action', action: 'table.opened', platform: 'ios' }),
  );
  expect(got).toContainEqual(
    expect.objectContaining({ what: 'action', action: 'table.joined', platform: 'web' }),
  );
  expect(got).toContainEqual(expect.objectContaining({ what: 'chat', event: 'opened' }));
  expect(got).toContainEqual(expect.objectContaining({ what: 'chat', event: 'joined' }));
  await telemetry(s.app).flush();
  expect(to.read().sum('zolvery.actions', { action: 'table.joined' })).toBe(1);
});

it('splits by plan only when switched on', async () => {
  const { s, tomorrow, named } = await start({ plans: true });
  s.app.services.provide(BILLING, {
    ...NO_BILLING,
    enabled: true,
    anyone: true,
    entitle: async (x) => ({ ...x, plan: 'pro' }),
  });
  await s.play('ann', 'solo', ['win']);
  await s.play('bob', 'solo', ['win']);
  await s.as('ann')('/games/solo/rating');
  await tomorrow();
  expect(named(DAY_EVENT).map((e) => e.segment)).toEqual(['all', 'pro']);
});

it('outlines matches against bots', async () => {
  const { s } = await start();
  const matches = s.app.services.get(MATCHES);
  await matches.create({
    game: (await s.app.catalog.get('rally'))!,
    seats: [
      { player: null, name: 'Bot', bot: 'hard' },
      { player: s.ids.ann, name: 'Ann' },
    ],
  });
  const [o] = await matches.outlines(['rally'], 0, Date.now() + 1000, 10);
  expect(o).toMatchObject({ seats: 2, bots: 1, strength: 'hard', person: 1, status: 'open' });
});

it('prefers the popularity snapshot for ratings', async () => {
  const ratings = vi.fn();
  const source = {
    ratings,
    popularity: async () => ({
      games: [
        { slug: 'a', likes: 9, dislikes: 1, reasons: { dull: 1 }, quality: 0.8, trending: true },
        { slug: 'b', likes: 1, dislikes: 0, reasons: {}, quality: 0.7, trending: false },
      ],
    }),
  } as unknown as Usage;
  const got = await ratingsOf(source, ['a', 'b'], 5);
  expect(ratings).not.toHaveBeenCalled();
  expect(got.get('a')).toMatchObject({ liked: 90, liked_band: '90-100', trending: true });
  expect(got.get('b')).toEqual({ trending: false });
});

it('bounds counts and sends them in one batch', async () => {
  const t = tally(2);
  for (const x of ['a', 'a', 'b', 'c']) t.add({ x });
  const events = t.take();
  expect(events.map((e) => e.properties.count)).toEqual([2, 1]);
  expect(t.take()).toEqual([]);
  const fetcher = vi.fn(async (..._: unknown[]) => new Response('{}'));
  await posthogEvents({ token: 'phc_x', fetcher: fetcher as any })(events);
  const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
  expect(url).toBe('https://us.i.posthog.com/batch/');
  expect(JSON.parse(init.body as string).batch[0]).toMatchObject({
    distinct_id: 'zolvery-server',
    properties: { $process_person_profile: false, $geoip_disable: true },
  });
});
