import { afterEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import {
  CLIENT_HEADER,
  type GamePopularity,
  type GameSummary,
  type PopularityReport,
} from 'zolvery/platform';
import { addDays, platformDay } from 'zolvery/runtime';
import { collector } from 'zolvery/telemetry/testing';
import { signInFrom } from '../auth/testing';
import { BILLING, defineFeature, NO_BILLING, telemetry } from '../core/app';
import { offerTotals } from '../core/totals';
import favorites from '../favorites';
import { posthogEvents, type ServerEvent } from '../flags/posthog';
import { MATCHES, type MatchOutline } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import privacy from '../privacy';
import { fakePublishing } from '../publish/testing';
import showcase from '../showcase';
import stats from '../stats';
import tables from '../tables';
import { TABLES } from '../tables/events';
import { atTable, rally } from '../tables/testing';
import { telemetryFeature } from '../telemetry';
import usage from '../usage';
import { USAGE } from '../usage/service';
import feature, { INSIGHTS, type InsightsConfig, insightsFeature, insightsFrom } from '.';
import { tally as played } from './played';
import { popularityOf } from './popularity';
import {
  DAY_EVENT,
  dayReport,
  dayStart,
  GAME_EVENT,
  GROUP_EVENT,
  MATCHES_EVENT,
  returns,
  TOTAL_EVENT,
} from './report';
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

const daily = defineGame({ ...solo, name: 'Daily', daily: {} } as any);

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
    { solo, rally, daily },
    ['ann', 'bob'],
    [fakePublishing().feature, stats, usage, tables, moderation, f, privacy, ...others],
  );
  const s = a;
  const svc = s.app.services.get(INSIGHTS);
  await svc.run();
  sent.length = 0;
  const tomorrow = async () => {
    await s.app.services.get(TABLES).told();
    await s.app.services.get(USAGE).recompute();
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
  expect(returns(ages, 1)).toMatchObject({
    d1_week_cohort: 3,
    d1_week_returned: 1,
    d7_week_rate: 1,
    last_week_players: 1,
    kept_players: 1,
    week_new_players: 3,
    returned_players: 1,
  });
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
  expect(events.map((e) => e.event).filter((e) => e !== GROUP_EVENT)).toEqual([
    DAY_EVENT,
    GAME_EVENT,
  ]);
  expect(events[0].properties).toMatchObject({ players: 2, games_per_player: 1.5 });
  expect(events.at(-1)!.properties).toMatchObject({ game: 'big', players: 2, player_share: 1 });
  const ago = (n: number) => dayStart(addDays(day, -n)) + 1000;
  const [first] = dayReport({
    ...input,
    rows: [
      { ...row('big', 'p1'), day: addDays(day, -8) },
      { ...row('big', 'p1'), day: addDays(day, -5) },
    ],
    arrivals: new Map([
      ['p1', ago(8)],
      ['p2', ago(8)],
      ['p3', ago(0)],
    ]),
  });
  expect(first.properties).toMatchObject({
    signups: 1,
    signup_cohort: 2,
    activation_rate: 0.5,
    activated_again: 1,
  });
  expect(JSON.stringify(events)).not.toMatch(/p1|hidden/);
  expect(dayReport(input).map((e) => e.uuid)).toEqual(events.map((e) => e.uuid));
  expect(events[0].uuid).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
});

it('reports a day of play once', async () => {
  const { s, sent, svc, tomorrow, named } = await start({}, [favorites]);
  expect((await s.as(null)('/privacy')).body).toMatchObject({ insights: true });
  const m = await s.play('ann', 'solo', ['win']);
  await s.play('bob', 'solo', ['win']);
  await s.as('ann')('/games/solo/rating', { up: true });
  await s.as('bob')('/games/solo/rating', { up: false, reason: 'hard' });
  await s.as('ann')('/favorites/solo', { account: s.ids.ann, on: true });
  const t = await atTable(s).started();
  await tomorrow();
  await svc.run();
  expect(named(DAY_EVENT)).toHaveLength(1);
  expect(named(DAY_EVENT)[0]).toMatchObject({
    segment: 'all',
    players: 2,
    new_players: 2,
    like_rate: 0.5,
    favorite_rate: 0.5,
  });
  expect(named(GAME_EVENT)).toEqual([
    expect.objectContaining({
      game: 'solo',
      has_leaderboard: true,
      players: 2,
      likes: 1,
      dislikes: 1,
      like_rate: 0.5,
      top_dislike: 'hard',
      favorites: 1,
      favorited: 1,
      favorite_players: 2,
      favorite_rate: 0.5,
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
  expect(named(DAY_EVENT)[0]).toMatchObject({
    signups: 4,
    signups_played: 2,
    matches_started: 3,
    match_players: 2,
    match_guests: 0,
    pairs: 1,
  });
  expect(named(MATCHES_EVENT)).toContainEqual(
    expect.objectContaining({ kind: 'ranked', opponents: 'solo', timed: 2, took_under_1m: 2 }),
  );
  expect(named(GROUP_EVENT)).toContainEqual(
    expect.objectContaining({ by: 'tenure', value: 'new', players: 2 }),
  );
  expect(named(GROUP_EVENT)).toContainEqual(
    expect.objectContaining({
      by: 'has_leaderboard',
      value: 'true',
      week_won: 2,
      favorite_rate: 0.5,
    }),
  );
  expect(named(TOTAL_EVENT)).toContainEqual(
    expect.objectContaining({ what: 'ratings', game: 'solo', likes: 1, dislikes: 1 }),
  );
  expect(named(TOTAL_EVENT)).toContainEqual(expect.objectContaining({ what: 'hours' }));
  expect(named(ACTIVITY_EVENT)).toContainEqual(
    expect.objectContaining({ what: 'action', action: 'table.opened', count: 1 }),
  );
  expect(named(ACTIVITY_EVENT)).toContainEqual(
    expect.objectContaining({ event: 'started', opponents: 'people', ranked: false }),
  );
  expect(text).not.toContain('match.moved');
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
  expect(o).toMatchObject({
    seats: 2,
    bots: 1,
    strength: 'hard',
    person: 1,
    status: 'open',
    players: [s.ids.ann],
  });
});

it('times moves and counts how table matches end', async () => {
  const { s, tomorrow, named } = await start();
  const matches = s.app.services.get(MATCHES);
  const at = atTable(s);
  const t = await at.started();
  await at.move('ann', t);
  await at.move('bob', t);
  await at.act('ann', t, 'forfeit', { match: t.match!.id });
  const list = await matches.outlines(['rally'], 0, Date.now() + 1000, 10);
  const times = await matches.moveTimes(list, 50);
  expect(times.get(t.match!.id)).toMatchObject({ gaps: 1, movers: 2 });
  await tomorrow();
  expect(named(ACTIVITY_EVENT)).toContainEqual(
    expect.objectContaining({ event: 'turn', waited: expect.any(Number) }),
  );
  expect(named(ACTIVITY_EVENT)).toContainEqual(
    expect.objectContaining({ event: 'over', outcome: 'forfeited', moves: expect.any(Number) }),
  );
});

it('gathers totals other features offer and counts guests who sign in', async () => {
  const broken = defineFeature({
    name: 'broken',
    setup: (app) =>
      offerTotals(app, async () => {
        throw new Error('no totals');
      }),
  });
  const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { s, tomorrow, named } = await start({}, [showcase, broken]);
  const now = Date.now();
  const db = s.app.store;
  await db.run(
    'INSERT INTO showcase_arrivals (day, game, kind, visits) VALUES (?, ?, ?, ?)',
    platformDay(now),
    'solo',
    'entry',
    3,
  );
  for (const who of ['ann', 'bob'])
    await db.run(
      `INSERT INTO board_entries (id, game, board, period, player, name, entry, average, mix, at)
       VALUES (?, 'solo', 'crowd', 'd', ?, 'n', '1', 1, 0, ?)`,
      who,
      s.ids[who],
      now,
    );
  await db.run(
    'INSERT INTO board_votes (entry, voter, value, at) VALUES (?, ?, 2, ?)',
    'ann',
    s.ids.bob,
    now,
  );
  await db.run(
    "INSERT INTO board_reactions (entry, who, kind, at) VALUES ('ann', ?, 'like', ?)",
    s.ids.bob,
    now,
  );
  await s.visitor('v1', 'daily');
  await s.visitor('v2', 'daily');
  await signInFrom(s, 'newcomer', s.cookies.v2);
  await vi.waitFor(async () => {
    await s.app.services.get(INSIGHTS).run();
    expect(named(ACTIVITY_EVENT)).toContainEqual(
      expect.objectContaining({ what: 'conversion', event: 'new', count: 1 }),
    );
  });
  await tomorrow();
  quiet.mockRestore();
  const totals = named(TOTAL_EVENT);
  expect(totals).toContainEqual(
    expect.objectContaining({ what: 'arrivals', kind: 'entry', game: 'solo', visits: 3 }),
  );
  expect(totals).toContainEqual(
    expect.objectContaining({ what: 'entries', game: 'solo', count: 2 }),
  );
  expect(totals).toContainEqual(
    expect.objectContaining({ what: 'judgments', game: 'all', count: 1 }),
  );
  expect(totals).toContainEqual(expect.objectContaining({ what: 'entry_likes', game: 'all' }));
  expect(totals).not.toContainEqual(expect.objectContaining({ what: 'judgments', game: 'solo' }));
  expect(named(DAY_EVENT)[0]).toMatchObject({ match_guests: 1 });
});

it('sums up matches', () => {
  const m = (o: Partial<MatchOutline>): MatchOutline => ({
    id: 'm',
    game: 'g',
    mode: 'live',
    status: 'finished',
    ranked: true,
    guest: false,
    solo: true,
    daily: false,
    casual: false,
    archived: false,
    device: false,
    matched: false,
    series: null,
    result: { winners: [0] },
    startedAt: 0,
    touchedAt: 90_000,
    endedAt: 120_000,
    moves: 4,
    seats: 2,
    bots: 1,
    vacant: 0,
    strength: 'easy',
    person: 0,
    players: ['p'],
    ...o,
  });
  const got = played(
    [
      m({}),
      m({ result: { winners: [1] } }),
      m({ result: { winners: [] } }),
      m({ status: 'closed', result: null, players: ['q'] }),
      m({ status: 'open', result: null, moves: 0, touchedAt: 0, players: ['r'] }),
    ],
    { account: (id) => id === 'p' },
  );
  expect(got).toMatchObject({
    started: 5,
    finished: 3,
    closed: 1,
    open: 1,
    untouched: 1,
    won: 1,
    lost: 1,
    drawn: 1,
    replays: 2,
    median_seconds: 120,
    took_under_5m: 3,
    unfinished_moves: 4,
    unfinished_seconds: 90,
    match_players: 3,
    match_guests: 2,
  });
});

it('reports popularity of games and pools it over small ones', () => {
  const game = (g: Partial<GamePopularity>) =>
    ({
      rank: 1,
      players: 0,
      likes: 0,
      dislikes: 0,
      likeRate: null,
      reasons: {},
      quality: 0.8,
      favorites: 0,
      favorited: 0,
      favoriteRate: null,
      asked: 0,
      dismissed: 0,
      responseRate: null,
      trend: 0.4,
      trending: false,
      topRated: false,
      ...g,
    }) as GamePopularity;
  const got = popularityOf(
    {
      games: [
        game({
          slug: 'a',
          players: 10,
          likes: 9,
          dislikes: 1,
          likeRate: 0.9,
          reasons: { dull: 1 },
          favorites: 6,
          favorited: 5,
          favoriteRate: 0.5,
          asked: 8,
          dismissed: 2,
          responseRate: 0.75,
          trending: true,
        }),
        game({
          slug: 'b',
          rank: 2,
          players: 2,
          likes: 1,
          likeRate: 1,
          favorites: 1,
          favorited: 1,
          favoriteRate: 0.5,
          asked: 1,
          responseRate: 1,
        }),
      ],
      categories: [{ category: 'puzzle', trend: 1.5, trending: true }],
    } as unknown as PopularityReport,
    5,
  );
  expect(got.game('a')).toMatchObject({
    liked: 90,
    liked_band: '90-100',
    response_rate: 0.75,
    favorites: 6,
    favorite_rate: 0.5,
    trend: 0.4,
    trending: true,
  });
  expect(got.game('b')).toEqual({ rank: 2, trending: false, top_rated: false });
  expect(got.over(['b'])).toEqual({});
  expect(got.over(['a', 'b'], 'puzzle')).toEqual({
    likes: 10,
    dislikes: 1,
    ratings: 11,
    like_rate: 0.909,
    asked: 9,
    dismissed: 2,
    favorites: 7,
    favorited: 6,
    favorite_players: 12,
    favorite_rate: 0.5,
    trend: 1.5,
    trending: true,
  });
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
