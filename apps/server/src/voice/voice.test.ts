import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CLIENT_HEADER, can, GUEST, NAVIGATE_FLAG, VOICE_FLAG } from 'zolvery/platform';
import { NAVIGATING, questionsFor, type VoiceAsk } from 'zolvery/voice';
import { ModelError } from '../assist/provider';
import { billing, subscribe } from '../billing/testing';
import { BUDGET } from '../core/config';
import { createTally } from '../core/ledger';
import { ALL } from '../flags/contract';
import { switchable } from '../flags/testing';
import { arena } from '../matches/testing';
import privacy from '../privacy';
import { rally } from '../tables/testing';
import { voiceFeature } from '.';
import { fakeDecisions } from './fake';
import { openRouterDecisions, ownDecisions, type PaidModel, voiceModel } from './models';
import { noTotals, posthogTotals, type Report, reporterFrom } from './totals';

const L = BUDGET.voice;
const ASK: VoiceAsk = { heard: 'secret words', game: 'Rally', choices: ['Count up', 'Pass'] };
const SENT = {
  game: 'rally',
  reader: 'typesafe',
  heard: 'count up',
  choices: ['Count up', 'Pass'],
};

let a: Awaited<ReturnType<typeof arena>>;
let flags: ReturnType<typeof switchable>;
let asked: VoiceAsk[];
let fail: Error | null;
let reports: Report[];
let down: boolean;
let live: { flush(): Promise<void>; report(): Promise<void> };
let clock: number;

const model: PaidModel = {
  ...fakeDecisions(),
  async score(ask, signal) {
    asked.push(ask);
    if (fail) throw fail;
    return fakeDecisions().score(ask, signal);
  },
};

beforeEach(async () => {
  flags = switchable({ [VOICE_FLAG]: ALL });
  asked = [];
  fail = null;
  reports = [];
  down = false;
  clock = Date.parse('2027-01-05T18:00:00Z');
  const feature = voiceFeature({
    model,
    cap: 1000,
    now: () => clock,
    reporter: async (r) => {
      if (down) throw new Error('down');
      reports.push(r);
    },
    onReady: (v) => {
      live = v;
    },
  });
  a = await arena({}, ['ann', 'bob'], [flags.feature, billing, feature, privacy]);
  (await a.publish('rally', rally)).ownerId = null;
  await a.publish('theirs', rally);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await a.close();
});

const say = (who: string | null, more: object = {}) =>
  a.as(who)('/voice/decide', { ...SENT, ...more });
const rows = () => a.app.store.all('SELECT account, calls, cost FROM voice_tally ORDER BY account');

it('decides with the game named by the server', async () => {
  expect(await say('ann', { rules: 'made up', situation: 'Your turn' })).toEqual({
    status: 200,
    body: { kind: 'go', pick: 0 },
  });
  expect(asked[0]).toEqual({
    heard: 'count up',
    game: 'Rally',
    rules: 'Take turns counting up.',
    situation: 'Your turn',
    choices: SENT.choices,
  });
  expect((await say('ann', { heard: 'banana' })).body).toEqual({
    kind: 'miss',
    aside: true,
  });
  expect((await a.as('ann')('/voice')).body).toEqual({
    account: a.ids.ann,
    on: false,
    reader: 'typesafe',
    left: L.perDay - 2,
  });
  expect((await a.as('ann')('/voice?game=rally')).body.offered).toBe(false);
  expect((await a.as('ann')('/voice?game=theirs')).status).toBe(403);
  expect((await say('ann', { choices: [] })).status).toBe(400);
});

it('decides commands around the app behind a flag of their own', async () => {
  const around = { game: null, heard: 'open chess', choices: ['Open Chess', 'Go home'] };
  expect((await say('ann', around)).status).toBe(404);
  expect((await a.as(null)('/privacy')).body.voiceNavigation).toBeUndefined();
  flags.on(NAVIGATE_FLAG);
  expect((await a.as(null)('/privacy')).body).toMatchObject({
    voiceNavigation: true,
    voiceNavigationOnWeb: true,
  });
  // Apps get it only once the rule names them.
  a.headers[CLIENT_HEADER] = 'android';
  expect((await say('ann', around)).status).toBe(404);
  expect((await say('ann')).status).toBe(200);
  flags.onAt(NAVIGATE_FLAG, 'web', 'android');
  expect((await say('ann', around)).status).toBe(200);
  expect((await a.as(null)('/privacy')).body.voiceNavigationOnWeb).toBeUndefined();
  a.headers[CLIENT_HEADER] = 'web';
  flags.on(NAVIGATE_FLAG);
  asked = [];
  expect((await say(null, around)).status).toBe(401);
  expect((await say('ann', { ...around, reader: 'own' })).status).toBe(409);
  expect((await say('ann', { ...around, rules: 'made up' })).body).toEqual({ kind: 'go', pick: 0 });
  expect(asked[0]).toEqual({
    heard: 'open chess',
    game: NAVIGATING.game,
    rules: NAVIGATING.rules,
    choices: around.choices,
    app: true,
  });
  expect(Object.keys(questionsFor(asked[0]).questions)).toEqual(['move', 'sure']);
  const many = Array.from({ length: NAVIGATING.choices + 1 }, (_, i) => `Game ${i}`);
  expect((await say('ann', { ...around, choices: many })).status).toBe(400);
  // Shares the limits and counts of voice control.
  expect((await a.as('ann')('/voice')).body.left).toBe(L.perDay - 3);
  flags.off(VOICE_FLAG);
  expect((await say('ann', around)).status).toBe(404);
  expect((await a.as(null)('/privacy')).body.voiceNavigation).toBeUndefined();
});

it('follows what plans give of voice control', async () => {
  const around = { game: null, heard: 'open chess', choices: ['Open Chess', 'Go home'] };
  const give = (grants: object) =>
    flags.configure('zolvery-plans', { tiers: { free: { grants } } });
  const turn = () => a.as('ann')('/voice', { account: a.ids.ann, on: true });
  expect((await turn()).status).toBe(200);
  flags.on('zolvery-billing');
  flags.on(NAVIGATE_FLAG);
  give({ 'voice.commands': 1, 'voice.navigate': false });
  expect(await say('ann', around)).toMatchObject({
    status: 403,
    body: { code: 'plan', entitlement: 'voice.navigate' },
  });
  expect((await say('ann')).status).toBe(200);
  expect(await say('ann')).toMatchObject({
    status: 429,
    body: { code: 'limit', entitlement: 'voice.commands' },
  });
  expect((await a.as('ann')('/entitlements')).body.usage['voice.commands']).toEqual({
    used: 1,
    most: 1,
  });
  give({ 'voice.play': false });
  expect((await a.as('ann')('/voice')).body.on).toBe(false);
  expect((await turn()).body.entitlement).toBe('voice.play');
  expect((await say('ann')).body.entitlement).toBe('voice.play');
  await subscribe(a, a.ids.ann);
  expect((await a.as('ann')('/voice')).body.on).toBe(true);
  expect((await say('ann', around)).status).toBe(200);
});

it('sends nothing to a reader the player did not agree to', async () => {
  for (const reader of ['own', 'google', undefined])
    expect((await say('ann', { reader })).status).toBe(409);
  expect(asked).toEqual([]);
  expect((await say('ann')).status).toBe(200);
});

it('keeps whether each account has voice on', async () => {
  const turn = (who: string, on: unknown, account = a.ids[who]) =>
    a.as(who)('/voice', { account, on });
  const is = async (who: string, path = '/voice') => (await a.as(who)(path)).body.on;
  const kept = () => a.app.store.all('SELECT account FROM voice_on');

  expect(await is('ann')).toBe(false);
  expect(await turn('ann', true)).toEqual({
    status: 200,
    body: { account: a.ids.ann, on: true },
  });
  expect((await turn('ann', true)).status).toBe(200);
  expect(await is('ann')).toBe(true);
  expect(await is('ann', '/voice?game=rally')).toBe(true);
  expect(await is('bob')).toBe(false);

  expect((await turn('bob', false, a.ids.ann)).status).toBe(409);
  expect((await turn('ann', 'yes')).status).toBe(400);
  expect((await a.as(null)('/voice', { account: a.ids.ann, on: false })).status).toBe(401);
  expect(await is('ann')).toBe(true);

  await turn('ann', false);
  expect(await is('ann')).toBe(false);
  await turn('ann', true);
  for (let i = 0; i < L.switchesPerMinute; i++) await turn('bob', true);
  expect((await turn('bob', false)).status).toBe(429);
  expect(await kept()).toHaveLength(2);

  flags.off(VOICE_FLAG);
  expect((await turn('ann', false)).status).toBe(404);
  await a.remove('ann');
  expect(await kept()).toEqual([{ account: a.ids.bob }]);
});

it('is hidden while the flag is off and open only to accounts', async () => {
  expect((await a.as('ann')('/session')).body.flags).toEqual([VOICE_FLAG]);
  expect((await a.as(null)('/privacy')).body).toMatchObject({
    voice: 'typesafe',
    voiceTotals: true,
  });
  expect((await say(null)).status).toBe(401);
  expect((await say('ann', { game: 'theirs' })).status).toBe(403);
  expect(can({ ...GUEST, id: 'g', guest: { until: 1 } }, 'game.voice')).toBe(false);

  flags.some(VOICE_FLAG, [a.ids.ann]);
  expect((await say('ann')).status).toBe(200);
  expect((await say('bob')).status).toBe(404);

  flags.off(VOICE_FLAG);
  expect((await say('ann')).status).toBe(404);
  expect((await a.as('ann')('/voice')).status).toBe(404);
  expect((await a.as('ann')('/session')).body.flags).toBeUndefined();
  expect((await a.as(null)('/privacy')).body.voice).toBeUndefined();
  expect(asked).toHaveLength(1);

  await a.remove('ann');
  await live.flush();
  expect(await rows()).toEqual([]);
});

it('stops at the daily ceiling and renews the next day', async () => {
  // Each call holds 200 and costs 100.
  for (let i = 0; i < 9; i++) expect((await say(i % 2 ? 'ann' : 'bob')).status).toBe(200);
  const r = await say('ann');
  expect(r.status).toBe(429);
  expect(r.body.code).toBe('limit');
  await live.flush();
  expect(await rows()).toHaveLength(2);
  const again = await createTally(a.app.store, () => clock, {
    name: 'voice',
    cap: 1000,
    most: 1000,
    calls: 5,
    accounts: 10,
  });
  expect(again.spend()).toMatchObject({ spent: 900, calls: 9, accounts: 2 });
  expect(await again.short(a.ids.bob, 0)).toBe('share');
  expect((await a.as('mod')('/voice/budget')).body).toMatchObject({
    enabled: true,
    calls: 9,
    players: 2,
    spent: 0.0009,
    cap: 0.001,
    reporting: true,
  });
  expect((await a.as('ann')('/voice/budget')).status).toBe(403);
  expect((await a.as('mod')('/voice/budget', { cap: 1000 })).status).toBe(400);
  expect((await a.as('mod')('/voice/budget', { cap: 1 })).body.cap).toBe(1);
  expect((await say('ann')).status).toBe(200);

  clock += 86_400_000;
  expect((await say('ann')).status).toBe(200);
  expect((await a.as('mod')('/voice/budget')).body.month).toEqual({ calls: 11, spent: 0.0011 });
  await createTally(a.app.store, () => clock + 100 * 86_400_000, {
    name: 'voice',
    cap: 1,
    most: 1,
    calls: 1,
    accounts: 1,
  });
  expect(await rows()).toEqual([]);
});

it('limits how fast one account asks', async () => {
  for (let i = 0; i < L.perMinute; i++) await say('ann', { choices: [] });
  expect((await say('ann')).status).toBe(429);
  expect((await say('bob')).status).toBe(200);
});

it('reports totals and keeps them through an outage', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await live.report();
  expect(reports).toHaveLength(0);
  await say('ann');
  fail = new ModelError('no', 0);
  expect((await say('ann')).status).toBe(503);
  down = true;
  await live.report();
  down = false;
  fail = null;
  await say('bob', { heard: 'banana' });
  await live.report();
  expect(reports).toHaveLength(1);
  expect(reports[0].totals).toMatchObject({ played: 1, missed: 1, failed: 1, cost: 200 });
  expect(reports[0].today).toMatchObject({ calls: 3, accounts: 2 });
  expect(JSON.stringify(reports)).not.toContain(a.ids.ann);
});

it('stays off without a model', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const f = switchable({ [VOICE_FLAG]: ALL });
  const b = await arena({}, ['cy'], [f.feature, voiceFeature()]);
  expect((await b.as('cy')('/voice/decide', SENT)).status).toBe(404);
  expect((await b.as('cy')('/session')).body.flags).toBeUndefined();
  await b.close();
});

const reply = (status: number, body: unknown) =>
  vi.fn(async (_url: any, _init?: any) => new Response(JSON.stringify(body), { status }));
const ANSWER = {
  answers: { move: { choice: 'm0', probabilities: { m0: 1, m1: 0, none: 0 } } },
  usage: { cost: 0.0000182 },
};
const signal = new AbortController().signal;

it('asks OpenRouter without retention and keeps words out of logs', async () => {
  const fetcher = reply(200, ANSWER);
  const m = openRouterDecisions({ key: 'k', fetcher });
  expect(await m.score(ASK, signal)).toEqual({ scores: { choices: [1, 0], none: 0 }, cost: 19 });
  const sent = JSON.parse(fetcher.mock.calls[0][1].body);
  expect(sent.model).toBe('typesafe/jev-1.16');
  expect(sent.provider).toMatchObject({ data_collection: 'deny', zdr: true });
  expect(m.quote(ASK)).toBeGreaterThan(0);

  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const bad = openRouterDecisions({
    key: 'k',
    fetcher: reply(429, { error: { message: 'secret words' } }),
  });
  await expect(bad.score(ASK, signal)).rejects.toMatchObject({ cost: 0, retry: {} });
  expect(JSON.stringify(log.mock.calls)).not.toContain('secret words');
});

it('reads its settings', async () => {
  expect(voiceModel({}, false, fakeDecisions)).toBeNull();
  expect(voiceModel({ ZOLVERY_AI_FAKE: '1' }, false, fakeDecisions)).toBeNull();
  const c = voiceModel({ OPENROUTER_API_KEY: 'k' }, false, fakeDecisions)!;
  expect([c.model, c.reader]).toEqual(['typesafe/jev-1.16', 'typesafe']);
  for (const other of ['x/y', 'google/gemini-decision-2'])
    expect(() =>
      voiceModel({ OPENROUTER_API_KEY: 'k', ZOLVERY_VOICE_MODEL: other }, false, fakeDecisions),
    ).toThrow(/ZOLVERY_VOICE_PRICE/);
  expect(
    voiceModel(
      { OPENROUTER_API_KEY: 'k', ZOLVERY_VOICE_MODEL: 'x/y', ZOLVERY_VOICE_PRICE: '0.1' },
      false,
      fakeDecisions,
    )!.reader,
  ).toBe('openrouter');
  expect(() => voiceModel({ ZOLVERY_VOICE_URL: 'file:///x' }, false, fakeDecisions)).toThrow();
  expect(
    voiceModel({ ZOLVERY_VOICE_URL: 'http://model:8080/v1/decisions' }, false, fakeDecisions)!
      .reader,
  ).toBe('own');

  const fetcher = reply(200, ANSWER);
  const own = ownDecisions({ url: 'http://model/d', fetcher });
  expect((await own.score(ASK, signal)).cost).toBe(0);
  expect(fetcher.mock.calls[0][1].headers.authorization).toBeUndefined();
});

it('sends PostHog an anonymous event', async () => {
  expect(reporterFrom({ POSTHOG_PROJECT_TOKEN: 'phc_x' }, true)).toBeNull();
  expect(() => reporterFrom({ POSTHOG_PROJECT_TOKEN: 'phs_x' }, false)).toThrow();
  const fetcher = reply(200, {});
  await posthogTotals({ token: 'phc_x', fetcher })({
    model: 'm',
    totals: { ...noTotals(), played: 2, cost: 300, ms: 400 },
    today: { calls: 2, spent: 300, cap: 600, accounts: 1 },
  });
  const sent = JSON.parse(fetcher.mock.calls[0][1].body);
  expect(sent.distinct_id).toBe('zolvery-server');
  expect(sent.properties).toMatchObject({
    commands: 2,
    spend_usd: 0.0003,
    avg_ms: 200,
    today_cap_used: 0.5,
    $process_person_profile: false,
  });
});
