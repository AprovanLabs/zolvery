import { gunzipSync } from 'node:zlib';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { billingServer } from './billing-server';
import { nativeApp } from './native-app';
import { reconfigure } from './people';

const TOKEN = 'phc_e2e';
let server: Awaited<ReturnType<typeof billingServer>>;
test.beforeAll(async () => {
  server = await billingServer({
    ZOLVERY_DEV: '',
    ZOLVERY_FLAGS: '',
    ORIGIN: 'https://zolvery.test',
    POSTHOG_PROJECT_TOKEN: TOKEN,
    ZOLVERY_ANALYTICS: 'ask',
    ZOLVERY_ANALYTICS_REPLAY: '1',
  });
});
test.afterAll(() => server?.close());

interface Sent {
  event: string;
  properties: Record<string, any>;
}

const unzip = (b: Buffer) => (b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b).toString();
/** Recordings pack parts of themselves as gzip held in a string. */
const unpack = (v: any): any => {
  if (Array.isArray(v)) return v.map(unpack);
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)]));
  if (typeof v === 'string' && v.startsWith('\u001f\u008b'))
    return unpack(JSON.parse(unzip(Buffer.from(v, 'latin1'))));
  return v;
};

/** Answers for PostHog and keeps what browsers send it. */
async function posthog(context: BrowserContext, { human = true } = {}) {
  const sent: Sent[] = [];
  const asked: string[] = [];
  if (human)
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
      Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined });
    });
  await context.route(/posthog\.com/, async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    asked.push(pathname);
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (pathname.startsWith('/array/'))
      return route.fulfill({
        headers,
        json: {
          supportedCompression: ['gzip', 'gzip-js'],
          hasFeatureFlags: false,
          autocapture_opt_out: false,
          // As PostHog's servers answer: clicks come only as `$elements_chain`.
          elementsChainAsString: true,
          capturePerformance: { network_timing: true, web_vitals: true },
          consoleLogRecordingEnabled: true,
          sessionRecording: { endpoint: '/s/', consoleLogRecordingEnabled: true },
        },
      });
    const body = req.postDataBuffer();
    if (body?.length && !pathname.startsWith('/flags')) {
      const got = JSON.parse(unzip(body));
      for (const e of Array.isArray(got) ? got : (got.batch ?? [got])) sent.push(unpack(e));
    }
    await route.fulfill({ headers, json: { status: 1 } });
  });
  const named = (event: string) => sent.filter((e) => e.event === event);
  const seen = (event: string) =>
    expect.poll(() => named(event).length, { message: event, timeout: 15_000 }).toBeGreaterThan(0);
  return { sent, asked, named, seen, text: () => JSON.stringify(sent) };
}

const ask = (page: Page) => page.getByRole('complementary', { name: 'Website analytics' });
const allowed = (context: BrowserContext) =>
  context.addInitScript(() => {
    if (window === window.top) localStorage.setItem('zolvery.analytics', '"on"');
  });
const kept = (page: Page) =>
  page.evaluate(() =>
    [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((k) => /ph_/.test(k)),
  );

/** Moves within the app, as a link would. */
const move = (page: Page, to: string) =>
  page.evaluate((to) => {
    history.pushState(null, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, to);

test('stays off on a server that did not turn it on', async ({ page, context }) => {
  const ph = await posthog(context);
  await allowed(context);
  await page.goto('/privacy');
  await expect(
    page.getByText('Zolvery shows no ads and uses no ad trackers or other third-party tracking.'),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Website analytics' })).toHaveCount(0);
  expect(ph.asked).toEqual([]);
});

test('sends nothing before consent, then measures and stops @phone', async ({ page, context }) => {
  test.setTimeout(60_000);
  const ph = await posthog(context);
  const chunks: string[] = [];
  const blocked: string[] = [];
  page.on('request', (r) => /\/assets\/client-/.test(r.url()) && chunks.push(r.url()));
  page.on('console', (m) => /Content Security Policy/.test(m.text()) && blocked.push(m.text()));
  await page.goto(`${server.url}/?utm_source=news&secret=hunter2`);
  await expect(ask(page)).toContainText('We use anonymous usage data to make Zolvery better.');
  await ask(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const box = (await ask(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.waitForTimeout(1000);
  expect(ph.asked).toEqual([]);
  expect(chunks).toEqual([]);

  await ask(page).getByRole('button', { name: 'Allow' }).click();
  await expect(ask(page)).toHaveCount(0);
  await ph.seen('$pageview');
  expect(ph.named('$pageview')[0].properties).toMatchObject({
    $current_url: `${server.url}/?utm_source=news`,
    utm_source: 'news',
    app: 'zolvery-web',
    signed_in: false,
    $geoip_disable: true,
    $process_person_profile: false,
  });

  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('Broke at /invite/abcdef for "Ada"');
    });
  });
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByLabel('Search games').fill('zzprivate');
  await expect(page).toHaveURL(/zzprivate/);
  await ph.seen('$exception');
  expect(ph.named('$exception')[0].properties.$exception_list[0].value).toBe(
    'Broke at [path] for "…"',
  );
  await ph.seen('$autocapture');
  expect(ph.named('$autocapture')[0].properties.$elements_chain).toContain('button.');

  await page.evaluate(() => {
    const a = document.createElement('a');
    a.className = 'probe';
    a.href = '/invite/tokensecret?secret=hunter2';
    a.setAttribute('aria-label', 'tokensecret');
    a.textContent = 'tokensecret';
    a.style.cssText = 'position:fixed;top:200px;left:20px;z-index:99999;padding:20px';
    a.addEventListener('click', (e) => e.preventDefault());
    document.body.append(a);
  });
  await page.locator('a.probe').click();
  await page.locator('a.probe').evaluate((a) => a.remove());
  const link = `${server.url}/invite/:token`;
  await expect
    .poll(() => ph.named('$autocapture').map((e) => e.properties.$elements_chain), {
      timeout: 15_000,
    })
    .toContainEqual(
      expect.stringContaining(
        `a.probe:attr__class="probe"attr__href="${link}"href="${link}"nth-child=`,
      ),
    );

  await move(page, '/invite/tokensecret');
  await expect
    .poll(() => ph.named('$pageview').map((e) => e.properties.$pathname), { timeout: 15_000 })
    .toContain('/invite/:token');
  await ph.seen('$snapshot');
  const replay = JSON.stringify(ph.named('$snapshot'));
  expect(replay).toContain('Zolvery');
  expect(replay).toContain('*********');
  expect(replay).not.toContain('/invite/');

  await move(page, '/privacy');
  const toggle = page.getByRole('switch', { name: 'Help improve Zolvery' });
  await expect(toggle).toBeChecked();
  const records = page.getByText('OpenRouter tells PostHog when it happened');
  await expect(records).toContainText('kept apart from it, and so are the request records');
  await expect(records).toContainText('. Deleting your account');
  await expect(records).not.toContainText('never contact PostHog');
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  expect(await kept(page)).toEqual([]);
  await page.waitForTimeout(3500);
  const before = ph.sent.length;
  await move(page, '/support');
  await expect(page.getByRole('heading', { name: 'Help with Zolvery' })).toBeVisible();
  await page.waitForTimeout(4000);
  expect(ph.sent.length).toBe(before);
  expect(await kept(page)).toEqual([]);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Help with Zolvery' })).toBeVisible();
  await expect(ask(page)).toHaveCount(0);
  await move(page, '/privacy');
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect.poll(() => ph.sent.length, { timeout: 15_000 }).toBeGreaterThan(before);

  for (const secret of ['hunter2', 'abcdef', 'zzprivate', 'tokensecret'])
    expect(ph.text()).not.toContain(secret);
  expect(blocked).toEqual([]);
  expect(ph.asked.filter((p) => p.endsWith('.js'))).toEqual([]);
});

test('counts games played and leaves the game out of recordings', async ({ page, context }) => {
  test.setTimeout(60_000);
  const ph = await posthog(context);
  await allowed(context);
  await page.goto(`${server.url}/play/four-in-a-row?mode=local`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await reconfigure(page, 'Opponent', 'person');
  const frame = page.frameLocator('iframe');
  for (const [i, col] of [1, 2, 1, 2, 1, 2, 1].entries()) {
    await frame.getByRole('button', { name: new RegExp(`^Column ${col}, row 3,`) }).click();
    if (i < 6)
      await expect(frame.getByRole('status')).toHaveText(`Player ${2 - (i % 2)}, drop a token.`);
  }
  await expect(page.getByText('Player 1 won')).toBeVisible();
  await ph.seen('game finished');
  for (const e of ['game started', 'game finished'])
    expect(ph.named(e)[0].properties).toMatchObject({ game: 'four-in-a-row', mode: 'local' });
  await ph.seen('$snapshot');
  expect(ph.text()).not.toContain('Player 1 won');
  expect(ph.text()).not.toContain('drop a token');
});

test('a refusal is remembered', async ({ page, context }) => {
  const ph = await posthog(context);
  await page.goto(`${server.url}/play/four-in-a-row?mode=local`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await expect(page.locator('.analytics-ask')).toBeAttached();
  await expect(ask(page)).toBeHidden();
  await move(page, '/');
  await ask(page).getByRole('button', { name: 'No thanks' }).click();
  await page.reload();
  await expect(page.locator('a[href^="/play/"]').first()).toBeVisible();
  // Longer than the prompt waits before it appears.
  await page.waitForTimeout(1500);
  await expect(ask(page)).toHaveCount(0);
  expect(ph.asked).toEqual([]);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 800 } });
  test('the prompt leaves the main button clear', async ({ page, context }) => {
    await posthog(context);
    await page.goto(`${server.url}/play/four-in-a-row`);
    const start = page.getByRole('button', { name: 'Start game' });
    await expect(start).toBeVisible();
    await expect(page.locator('.analytics-ask')).toBeAttached();
    const before = (await start.boundingBox())!;
    // Put the button where the prompt rests.
    await page.setViewportSize({ width: 390, height: Math.ceil(before.y + before.height + 20) });
    await expect(async () => {
      const box = (await ask(page).boundingBox({ timeout: 1000 }))!;
      expect(box.y + box.height).toBeLessThanOrEqual(before.y);
    }).toPass();
    expect((await start.boundingBox())!.y).toBe(before.y);
  });
});

test('honors Global Privacy Control', async ({ page, context }) => {
  const ph = await posthog(context);
  await context.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true }),
  );
  await page.goto(`${server.url}/privacy`);
  await expect(page.getByRole('switch', { name: 'Help improve Zolvery' })).not.toBeChecked();
  await move(page, '/');
  await expect(page.locator('a[href^="/play/"]').first()).toBeVisible();
  // Longer than the prompt waits before it appears.
  await page.waitForTimeout(1500);
  await expect(ask(page)).toHaveCount(0);
  expect(ph.asked).toEqual([]);
});

test.describe('with notice', () => {
  test.use({ timezoneId: 'America/Chicago' });
  test('starts at once and can be turned off', async ({ page, context }) => {
    const ph = await posthog(context);
    await context.route('**/api/session', async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      body.analytics.consent = 'notice';
      await route.fulfill({ response: res, json: body });
    });
    await page.goto(server.url);
    await ph.seen('$pageview');
    await ask(page).getByRole('button', { name: 'Turn off' }).click();
    await expect(ask(page)).toHaveCount(0);
    expect(await kept(page)).toEqual([]);
  });
});

test('never loads in apps, from widgets, in embeds, or in automated browsers', async ({
  browser,
  page,
}) => {
  const agent = await page.evaluate(() => navigator.userAgent);
  const cases: {
    name: string;
    path?: string;
    agent?: string;
    script?: string;
    app?: 'app' | 'chat';
    robot?: boolean;
  }[] = [
    { name: 'iOS app', app: 'app', agent: `${agent} ZolveryApp/2` },
    { name: 'iMessage', app: 'chat', path: '/play/four-in-a-row' },
    { name: 'older iOS app', agent: `${agent} ZolveryApp/1` },
    { name: 'older bridge', script: 'window.webkit = { messageHandlers: { zolvery: {} } }' },
    { name: 'Android app', path: '/?shell=android' },
    { name: 'widget', path: '/play/four-in-a-row?from=widget' },
    { name: 'embed', path: '/embed/four-in-a-row' },
    { name: 'robot', robot: true },
  ];
  await Promise.all(
    cases.map(async (c) => {
      const context = await browser.newContext({ userAgent: c.agent ?? agent });
      const ph = await posthog(context, { human: !c.robot });
      await allowed(context);
      if (c.script) await context.addInitScript(c.script);
      const p = await context.newPage();
      if (c.app) await nativeApp(p, server.url, c.app);
      const chunks: string[] = [];
      p.on('request', (r) => /\/assets\/client-/.test(r.url()) && chunks.push(r.url()));
      await p.goto(server.url + (c.path ?? '/'));
      await expect(p.locator('#root > *').first()).toBeAttached();
      // Moving on inside the same tab changes nothing.
      await move(p, '/support');
      await p.waitForTimeout(4000);
      expect([...ph.asked, ...chunks], c.name).toEqual([]);
      await context.close();
    }),
  );
});
