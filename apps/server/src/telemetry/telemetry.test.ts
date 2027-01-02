import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { CLIENT_HEADER } from 'zolvery/platform';
import { counter, type TelemetryExportArgs } from 'zolvery/telemetry';
import { collector, read } from 'zolvery/telemetry/testing';
import analytics, { analyticsFrom } from '../analytics';
import { auth, signIn } from '../auth/testing';
import { defineFeature, telemetry } from '../core/app';
import { HttpError } from '../core/http';
import { testServer } from '../core/testing';
import { switchable } from '../flags/testing';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import privacy from '../privacy';
import tables from '../tables';
import { atTable, rally } from '../tables/testing';
import feature, { telemetryFeature } from '.';
import { SAMPLE, telemetryFrom } from './config';
import { ACTIONS, UNMEASURED } from './metrics';

const live = { env: {}, dev: false, origin: 'https://example.test' };
const from = (env: NodeJS.ProcessEnv, more = {}) => telemetryFrom({ ...live, env, ...more });
const web = { [CLIENT_HEADER]: 'web' };

const closers: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0)) await c();
  vi.restoreAllMocks();
});

const own = counter('own');
const things = defineFeature({
  name: 'things',
  setup(app) {
    app.route('GET /api/things/:id', async () => {
      telemetry(app).count(own);
      await app.rules.run('p', []);
      return { ok: true };
    });
    app.route('GET /api/broken', () => {
      throw new Error('secret detail');
    });
    app.route('GET /api/gone', () => {
      throw new HttpError(404, 'Not found');
    });
  },
});
const widgets = defineFeature({
  name: 'widgets',
  setup(app) {
    app.route('GET /api/widgets', async () => app.rules.run('p', []));
  },
});
const executor = { run: async () => 1 };

it('stays off unless configured', async () => {
  expect(from({ POSTHOG_PROJECT_TOKEN: 'phc_x' })).toBeNull();
  expect(from({ ZOLVERY_TELEMETRY: 'off' })).toBeNull();
  const on = { ZOLVERY_TELEMETRY: 'posthog', POSTHOG_PROJECT_TOKEN: 'phc_x' };
  expect(from(on)).toMatchObject({ posthog: true, sample: SAMPLE, release: null });
  expect(from(on, { dev: true })).toBeNull();
  expect(from(on, { origin: 'http://localhost:3700' })).toBeNull();
  expect(from({ ZOLVERY_TELEMETRY: 'http://127.0.0.1:4318' }, { dev: true })?.posthog).toBe(false);
  expect(() => from({ ZOLVERY_TELEMETRY: 'posthog' })).toThrow(/POSTHOG_PROJECT_TOKEN/);
  expect(() => from({ ZOLVERY_TELEMETRY: 'on' })).toThrow(/ZOLVERY_TELEMETRY/);
  expect(() => from({ ZOLVERY_TELEMETRY: 'https://elsewhere.test' })).toThrow(/localhost/);
  expect(() => from({ ...on, ZOLVERY_TELEMETRY_SAMPLE: '5' })).toThrow(/0 to 1/);
  expect(() => from({ ...on, ZOLVERY_RELEASE: 'a b' })).toThrow(/ZOLVERY_RELEASE/);

  const s = await testServer([feature, privacy]);
  closers.push(s.close);
  expect(s.app.observer).toBeNull();
  expect(telemetry(s.app).on).toBe(false);
  expect((await s.call('/api/privacy')).body).not.toHaveProperty('telemetry');
});

it('measures requests without anything that names a person', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const to = collector();
  const s = await testServer([telemetryFeature({ to, release: 'r9' }), things, widgets, privacy], {
    executor,
  });
  closers.push(s.close);
  expect((await s.call('/api/privacy')).body.telemetry).toBe(true);
  await s.call('/api/things/player-123?q=hidden', undefined, web);
  await s.call('/api/things/player-456', undefined, { [CLIENT_HEADER]: 'ios/1.0' });
  await s.call('/api/broken', undefined, web);
  await s.call('/api/broken', undefined, { [CLIENT_HEADER]: 'android' });
  await s.call('/api/gone', undefined, web);
  await s.call('/api/widgets', undefined, web);
  await s.call('/health');
  await telemetry(s.app).flush();
  const got = to.read();

  expect(got.points[0].resource).toMatchObject({
    'service.name': 'zolvery-server',
    'service.version': 'r9',
  });
  const n = (outcome: string) => got.sum('zolvery.requests', { feature: 'things', outcome });
  expect([n('ok'), n('failed'), n('refused')]).toEqual([2, 2, 1]);
  expect(got.sum('zolvery.request.duration', { feature: 'things' })).toBe(5);
  expect(got.sum('zolvery.errors', { feature: 'things', kind: 'unexpected' })).toBe(2);
  expect(got.sum('own')).toBe(2);
  expect(got.sum('zolvery.rules.runs', { outcome: 'ok' })).toBe(2);
  expect(got.sum('zolvery.server.memory')).toBeGreaterThan(0);
  expect(got.logs.map((l) => l.labels)).toEqual(
    expect.arrayContaining([
      { signal: 'server.started', value: 1 },
      { signal: 'server.error', value: 2, feature: 'things', kind: 'unexpected' },
    ]),
  );
  // Only the website's requests are traced.
  const roots = got.spans.filter((x) => !x.parentSpanId);
  expect(roots.map((x) => x.name).sort()).toEqual([
    'GET /api/broken',
    'GET /api/gone',
    'GET /api/things/:id',
  ]);
  const root = roots.find((x) => x.name === 'GET /api/things/:id')!;
  expect(root.labels).toEqual({ feature: 'things', 'http.response.status_code': 200 });
  expect(got.spans.find((x) => x.parentSpanId === root.spanId)?.name).toBe('rules');
  for (const word of [
    'player-1',
    'player-4',
    'hidden',
    'secret detail',
    'widgets',
    'ios',
    'health',
  ])
    expect(got.text).not.toContain(word);
});

it('follows release flags', async () => {
  const to = collector();
  const flags = switchable();
  const s = await testServer([auth, flags.feature, telemetryFeature({ to }), things], { executor });
  closers.push(s.close);
  const mod = await signIn(s, 'mod', { moderator: true });
  flags.some('zolvery-voice', [], ['zolvery-moderators']);
  await s.call('/api/things/1', undefined, mod.headers);
  await s.call('/api/things/1');
  flags.on('zolvery-voice');
  await s.call('/api/things/1');
  await telemetry(s.app).flush();
  const got = to.read();
  const flag = 'zolvery-voice';
  expect(got.sum('zolvery.flag.requests', { flag, state: 'on' })).toBe(1);
  expect(got.sum('zolvery.flag.requests', { flag, state: 'off' })).toBe(1);
  expect(got.sum('zolvery.flag.mode', { flag })).toBe(2);
  expect(
    got.logs.filter((l) => l.labels.signal === 'flag.changed').map((l) => l.labels.mode),
  ).toEqual(['some', 'all']);
});

it('counts actions, matches, and tables', async () => {
  const to = collector();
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
  const a = await arena(
    { solo, rally },
    ['ann', 'bob'],
    [tables, moderation, telemetryFeature({ to })],
  );
  closers.push(a.close);
  const m = await a.play('ann', 'solo', ['win']);
  const t = await atTable(a).started();
  await telemetry(a.app).flush();
  const got = to.read();
  expect(got.sum('zolvery.actions', { action: 'match.opened' })).toBe(1);
  expect(got.sum('zolvery.actions', { action: 'match.moved' })).toBe(1);
  expect(got.sum('zolvery.actions', { action: 'table.joined' })).toBe(1);
  expect(got.sum('zolvery.matches.finished', { kind: 'ranked' })).toBe(1);
  expect(got.sum('zolvery.tables.events', { event: 'started', pace: 'unhurried' })).toBe(1);
  for (const word of [m.id, t.id, a.ids.ann, 'rally']) expect(got.text).not.toContain(word);
});

it('sends the rest to an OTLP receiver when the server closes', async () => {
  const batches: TelemetryExportArgs[] = [];
  const paths: string[] = [];
  const sink = createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    paths.push(req.url!);
    batches.push(JSON.parse(body));
    res.end('{}');
  });
  await new Promise<void>((r) => sink.listen(0, '127.0.0.1', r));
  closers.push(() => sink.close());
  const at = `http://127.0.0.1:${(sink.address() as AddressInfo).port}`;
  const s = await testServer([feature], {
    env: { ZOLVERY_TELEMETRY: at, ZOLVERY_TELEMETRY_SAMPLE: '1' },
  });
  await s.call('/api/session', undefined, web);
  await s.close();
  expect(paths.sort()).toEqual(['/v1/logs', '/v1/metrics', '/v1/traces']);
  expect(read(batches).sum('zolvery.requests', { feature: 'core' })).toBe(1);
});

it('offers browsers telemetry only inside website analytics', async () => {
  const env = {
    ZOLVERY_DEV: '',
    ORIGIN: live.origin,
    POSTHOG_PROJECT_TOKEN: 'phc_x',
    ZOLVERY_TELEMETRY: 'posthog',
  };
  expect(analyticsFrom({ ...live, env })).toBeNull();
  const both = { ...env, ZOLVERY_ANALYTICS: 'ask' };
  expect(analyticsFrom({ ...live, env: both })?.telemetry).toEqual({ sample: SAMPLE });
  expect(
    analyticsFrom({ ...live, env: { ...both, ZOLVERY_TELEMETRY_SAMPLE: '0' } }),
  ).not.toHaveProperty('telemetry');

  const flags = switchable({ 'zolvery-friends': { mode: 'all' } });
  flags.some('zolvery-voice', [], ['zolvery-moderators']);
  flags.on('zolvery-billing');
  const s = await testServer([auth, flags.feature, analytics, privacy], { env: both });
  closers.push(s.close);
  expect((await s.call('/api/session')).body.analytics.telemetry).toEqual({
    sample: SAMPLE,
    flags: ['zolvery-friends'],
  });
  expect((await s.call('/api/privacy')).body.webTelemetry).toBe(true);
});

it('names routes and features that exist', () => {
  const src = join(import.meta.dirname, '..');
  const code = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.startsWith('telemetry'))
    .map((f) => readFileSync(join(src, f), 'utf8'))
    .join('\n');
  const known = (spec: string) => {
    if (code.includes(`'${spec}'`)) return true;
    const board = /^(POST) \/api\/games\/:slug\/boards(\/.*)$/.exec(spec);
    if (board) return code.includes(`\`${board[1]} \${base}${board[2]}\``);
    const m = /^(POST \/api\/tables\/:id)\/(\w+)$/.exec(spec);
    return !!m && code.includes(`${m[1]}/\${action}`) && code.includes(`'${m[2]}'`);
  };
  expect(Object.keys(ACTIONS).filter((a) => !known(a))).toEqual([]);
  for (const f of UNMEASURED) expect(existsSync(join(src, f, 'index.ts')), f).toBe(true);
});
