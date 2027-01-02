import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { testServer } from '../core/testing';
import privacy from '../privacy';
import analytics, { analyticsFrom, REPLAY_SHARE } from '.';

const live = { ZOLVERY_DEV: '', ORIGIN: 'https://example.test' };
const on = { ...live, ZOLVERY_ANALYTICS: 'ask', POSTHOG_PROJECT_TOKEN: 'phc_test' };
const read = (env: NodeJS.ProcessEnv, more: { dev?: boolean; origin?: string } = {}) =>
  analyticsFrom({ env, dev: false, origin: 'https://example.test', ...more });

let done: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const d of done) await d();
  done = [];
});

async function start(env: NodeJS.ProcessEnv) {
  const dir = await mkdtemp(join(tmpdir(), 'analytics-'));
  await mkdir(join(dir, 'web'));
  await writeFile(join(dir, 'web/index.html'), 'app');
  const s = await testServer([analytics, privacy], { dataDir: dir, env });
  done.push(async () => {
    await s.close();
    await rm(dir, { recursive: true, force: true });
  });
  const policy = async (path: string) =>
    (await fetch(s.url + path)).headers.get('content-security-policy') ?? '';
  return {
    session: (await s.call('/api/session')).body,
    privacy: (await s.call('/api/privacy')).body,
    policy: await policy('/'),
    other: await policy('/play/x'),
  };
}

it('stays off without its own setting, even with a project token', async () => {
  const s = await start({ ...live, POSTHOG_PROJECT_TOKEN: 'phc_test' });
  expect(s.session).not.toHaveProperty('analytics');
  expect(s.privacy).not.toHaveProperty('analytics');
  expect(s.policy).toContain("connect-src 'self';");
  expect(read({ ...on, ZOLVERY_ANALYTICS: 'off' })).toBeNull();
});

it('stays off in development and on local servers', () => {
  expect(read(on, { dev: true })).toBeNull();
  expect(read(on, { origin: 'http://localhost:3700' })).toBeNull();
  expect(read(on, { origin: 'http://127.0.0.1:3700' })).toBeNull();
});

it('offers its settings and opens only connections to PostHog', async () => {
  const s = await start(on);
  expect(s.session.analytics).toEqual({
    token: 'phc_test',
    host: 'https://us.i.posthog.com',
    consent: 'ask',
    replay: REPLAY_SHARE,
  });
  expect(s.privacy.analytics).toBe('ask');
  expect(s.policy).toContain(
    "connect-src 'self' https://us.i.posthog.com https://us-assets.i.posthog.com;",
  );
  expect(s.policy).toContain("script-src 'self' 'wasm-unsafe-eval';");
  expect(s.other).toBe(s.policy);
});

it('refuses settings it cannot follow', () => {
  expect(() => read({ ...on, ZOLVERY_ANALYTICS: '1' })).toThrow(/ZOLVERY_ANALYTICS/);
  expect(() => read({ ZOLVERY_ANALYTICS: 'ask' })).toThrow(/POSTHOG_PROJECT_TOKEN/);
  expect(() => read({ ...on, POSTHOG_PROJECT_TOKEN: 'phs_x' })).toThrow(/phc_/);
  expect(() => read({ ...on, ZOLVERY_ANALYTICS_REPLAY: '20' })).toThrow(/from 0 to 1/);
  expect(read({ ...on, ZOLVERY_ANALYTICS_REPLAY: '0' })?.replay).toBe(0);
});
