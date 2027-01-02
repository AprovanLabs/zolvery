import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import type { TelemetryExportArgs } from 'zolvery/telemetry';
import { read } from 'zolvery/telemetry/testing';
import { billingServer } from './billing-server';
import { nativeApp } from './native-app';

let server: Awaited<ReturnType<typeof billingServer>>;
const received: TelemetryExportArgs[] = [];
const receiver = createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  received.push(JSON.parse(body));
  res.end('{}');
});

test.beforeAll(async () => {
  await new Promise<void>((r) => receiver.listen(0, '127.0.0.1', r));
  server = await billingServer({
    ZOLVERY_DEV: '',
    ZOLVERY_FLAGS: '',
    ORIGIN: 'https://zolvery.test',
    POSTHOG_PROJECT_TOKEN: 'phc_e2e',
    ZOLVERY_ANALYTICS: 'ask',
    ZOLVERY_ANALYTICS_REPLAY: '0',
    // Browsers are offered telemetry only when the server sends to PostHog, so tests add it below.
    ZOLVERY_TELEMETRY: `http://127.0.0.1:${(receiver.address() as AddressInfo).port}`,
    ZOLVERY_TELEMETRY_SAMPLE: '1',
  });
});
test.afterAll(async () => {
  await server?.close();
  receiver.close();
});

async function posthog(context: BrowserContext) {
  const batches: TelemetryExportArgs[] = [];
  const asked: string[] = [];
  const auth: string[] = [];
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
    Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined });
  });
  const patch = (path: string, fn: (b: any) => void) =>
    context.route(`**${path}`, async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      fn(body);
      await route.fulfill({ response: res, json: body });
    });
  await patch('/api/session', (b) => {
    b.analytics.telemetry = { sample: 1, flags: ['zolvery-voice'] };
  });
  await patch('/api/privacy', (b) => {
    b.webTelemetry = true;
  });
  await context.route(/posthog\.com/, async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    asked.push(pathname);
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (pathname.startsWith('/array/'))
      return route.fulfill({ headers, json: { hasFeatureFlags: false } });
    if (pathname.startsWith('/i/v1/') && req.method() === 'POST') {
      batches.push(req.postDataJSON());
      auth.push(req.headers().authorization);
    }
    await route.fulfill({ headers, json: { status: 1 } });
  });
  return { batches, asked, auth, read: () => read(batches) };
}

const allowed = (context: BrowserContext) =>
  context.addInitScript(() => {
    if (window === window.top) localStorage.setItem('zolvery.analytics', '"on"');
  });
const move = (page: Page, to: string) =>
  page.evaluate((to) => {
    history.pushState(null, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, to);
/** Hides the page, which sends what was gathered. */
const hide = (page: Page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete (document as any).visibilityState;
  });

test('a consenting browser sends totals and stops when turned off @phone', async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  const ph = await posthog(context);
  const blocked: string[] = [];
  page.on('console', (m) => /Content Security Policy/.test(m.text()) && blocked.push(m.text()));
  await page.goto(`${server.url}/?secret=hunter2`);
  const ask = page.getByRole('complementary', { name: 'Website analytics' });
  await expect(ask).toBeVisible();
  await hide(page);
  await page.waitForTimeout(500);
  expect(ph.asked).toEqual([]);

  await ask.getByRole('button', { name: 'Allow' }).click();
  await expect
    .poll(
      async () => {
        await hide(page);
        return ph.read().sum('zolvery.web.visits');
      },
      { timeout: 15_000 },
    )
    .toBe(1);

  await move(page, '/play/four-in-a-row?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await page
    .frameLocator('iframe')
    .getByRole('button', { name: /^Column 1, row 3,/ })
    .click();
  await expect
    .poll(
      async () => {
        await hide(page);
        return ph.read().sum('zolvery.web.move.duration', { mode: 'local' });
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);
  const got = ph.read();
  expect(got.sum('zolvery.web.game.open', { mode: 'local' })).toBe(1);
  expect(got.sum('zolvery.web.plays', { mode: 'local', event: 'start' })).toBe(1);
  expect(got.sum('zolvery.web.pages', { route: '/play/:slug' })).toBe(1);
  expect(got.sum('zolvery.web.request.duration', { area: 'games' })).toBeGreaterThan(0);
  expect(got.points[0].resource).toMatchObject({
    'service.name': 'zolvery-web',
    'zolvery.flags': 'zolvery-voice',
  });
  expect(got.points[0].resource['service.version']).toMatch(/^[0-9a-f]{16}$/);
  expect(ph.auth[0]).toBe('Bearer phc_e2e');
  expect(got.text).not.toMatch(/hunter2|four-in-a-row|distinct/);
  expect(blocked).toEqual([]);

  await move(page, '/privacy');
  await expect(page.getByRole('heading', { name: 'Keeping Zolvery running well' })).toBeVisible();
  await expect(page.getByText('On some visits, totals of how often')).toBeVisible();
  await expect(page.getByText('and the server totals described above')).toBeVisible();
  await page.getByRole('switch', { name: 'Help improve Zolvery' }).click();
  const before = ph.batches.length;
  await move(page, '/support');
  await expect(page.getByRole('heading', { name: 'Help with Zolvery' })).toBeVisible();
  await hide(page);
  await page.waitForTimeout(1000);
  expect(ph.batches.length).toBe(before);
});

test('the phone apps send none', async ({ browser, page }) => {
  const agent = await page.evaluate(() => navigator.userAgent);
  for (const app of ['ios', 'android']) {
    const context = await browser.newContext({
      userAgent: app === 'ios' ? `${agent} ZolveryApp/2` : agent,
    });
    const ph = await posthog(context);
    await allowed(context);
    const p = await context.newPage();
    if (app === 'ios') await nativeApp(p, server.url, 'app');
    await p.goto(`${server.url}/privacy${app === 'android' ? '?shell=android' : ''}`);
    await expect(p.getByRole('heading', { name: 'Keeping Zolvery running well' })).toBeVisible();
    await p.waitForTimeout(3000);
    await hide(p);
    await p.waitForTimeout(500);
    expect(ph.asked, app).toEqual([]);
    await context.close();
  }
});

test('the server reports its work and the page says so before scripts run', async ({ request }) => {
  const html = await (await request.get(`${server.url}/privacy`)).text();
  expect(html).toContain('Keeping Zolvery running well');
  expect(html).toContain('and the server totals described above');
  await request.get(`${server.url}/api/games`, { headers: { 'x-zolvery-client': 'web' } });
  await server.restart({});
  const got = read(received);
  expect(got.sum('zolvery.requests', { feature: 'core', outcome: 'ok' })).toBeGreaterThan(0);
  expect(got.sum('zolvery.server.memory')).toBeGreaterThan(0);
  expect(got.spans.map((s) => s.name)).toContain('GET /api/games');
  expect(got.logs.map((l) => l.labels.signal)).toContain('server.started');
  expect(got.points[0].resource['service.version']).toMatch(/^[0-9a-f]{16}$/);
});
