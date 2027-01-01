import { type BrowserContext, expect, type Page, request, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { fits, listen, openPanel } from './people';

test.use({ serviceWorkers: 'allow' });

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer();
});
test.afterAll(() => s?.close());

const OFFER = 'Get notified about invites and your turn';
const offer = (p: Page) => p.getByRole('complementary', { name: 'Notifications' });
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const cell = (p: Page, r: number, c: number) =>
  p.frameLocator('iframe').getByRole('button', { name: new RegExp(`Row ${r}, column ${c}`) });
const post = async (api: Page['request'], path: string, data: object = {}) =>
  (await api.post(`${s.url}/api${path}`, { data })).json();

/** Stands in for the browser's push service and permission prompt. */
async function fakePush(ctx: BrowserContext, endpoint: string, answer = 'granted') {
  await ctx.addInitScript(
    ({ endpoint, answer }) => {
      const get = (k: string) => localStorage.getItem(`fake.${k}`);
      const put = (k: string, v: string | null) =>
        v === null ? localStorage.removeItem(`fake.${k}`) : localStorage.setItem(`fake.${k}`, v);
      Object.defineProperty(Notification, 'permission', { get: () => get('p') ?? 'default' });
      Notification.requestPermission = async () => {
        // Chrome's answer when it can't find the app that should ask.
        if (answer === 'unasked') return 'denied';
        if (answer !== 'granted') await new Promise((r) => setTimeout(r, 700));
        put('p', answer);
        return answer as NotificationPermission;
      };
      const sub = {
        endpoint,
        options: {},
        toJSON: () => ({ endpoint, keys: { p256dh: 'k', auth: 'a' } }),
        unsubscribe: async () => {
          put('s', null);
          return true;
        },
      };
      PushManager.prototype.getSubscription = async () => (get('s') ? sub : null) as any;
      PushManager.prototype.subscribe = async () => {
        put('s', '1');
        return sub as any;
      };
      Object.assign(navigator, {
        setAppBadge: async (n: number) => put('badge', String(n)),
        clearAppBadge: async () => put('badge', '0'),
      });
    },
    { endpoint, answer },
  );
}
const fake = (p: Page, k: string) => p.evaluate((k) => localStorage.getItem(`fake.${k}`), k);
const subscribed = async (p: Page) =>
  (await (await p.request.get(`${s.url}/api/notifications`)).json()).on;

let n = 0;
async function seat(page: Page) {
  n++;
  const endpoint = `https://push.test/${n}`;
  const cookie = await s.cookie(`Ada${n}`);
  await page.context().addCookies([cookie]);
  const c = await s.cookie(`Bo${n}`);
  const bo = await request.newContext({ extraHTTPHeaders: { cookie: `${c.name}=${c.value}` } });
  const game = await s.real('tic-tac-toe');
  const t = await post(page.request, '/tables', { game, pace: 'unhurried' });
  const on = await post(bo, `/tables/${t.id}/join`);
  const reply = (at: number, seq: number) =>
    post(bo, `/matches/${on.match.id}/moves`, { move: ['mark', at], seq });
  return {
    endpoint,
    id: t.id as string,
    path: `/table/${t.id}`,
    game,
    cookie,
    me: await s.id(`Ada${n}`),
    bo,
    reply,
    match: on.match.id as string,
  };
}

test('offers notifications at a table and turns them on @phone', async ({ page, context }) => {
  const t = await seat(page);
  await fakePush(context, t.endpoint);
  await page.goto(s.url + t.path);
  const frame = page.locator('.game-frame[data-ready][data-fill]');
  await expect(frame).toBeVisible();
  await expect(cell(page, 1, 1)).toBeVisible();
  await expect(offer(page).getByText(OFFER)).toBeVisible();
  await expect(button(page, 'Turn on')).toBeInViewport({ ratio: 1 });
  expect(await fits(page)).toBe(true);
  // The offer stays whoever's turn it is, and the board holds still.
  const row = page.locator('.play-below');
  const before = (await row.boundingBox())!.height;
  const at = (await offer(page).boundingBox())!.y;
  await cell(page, 1, 1).click();
  await expect(button(page, 'Send your move')).toBeVisible();
  await expect(button(page, 'Turn on')).toBeInViewport({ ratio: 1 });
  expect((await row.boundingBox())!.height).toBe(before);
  expect((await offer(page).boundingBox())!.y).toBe(at);
  await t.reply(3, 1);
  await expect(button(page, 'Send your move')).toHaveCount(0);
  await expect(button(page, 'Turn on')).toBeVisible();
  expect((await row.boundingBox())!.height).toBe(before);
  await button(page, 'Turn on').click();
  await expect(page.getByText('Notifications are on.')).toBeVisible();
  expect((await row.boundingBox())!.height).toBe(before);
  expect(await subscribed(page)).toBe(true);

  // Nothing arrives while the table is in sight.
  await cell(page, 1, 2).click();
  await expect(button(page, 'Send your move')).toBeVisible();
  await expect(button(page, 'Turn on')).toHaveCount(0);

  await page.goto(`${s.url}/account`);
  const toggle = page.getByRole('switch', { name: 'Notifications' });
  await expect(toggle).toBeChecked();
  await expect(page.getByText('Invites, and your turn in turn-based games')).toBeVisible();
  const links = await page.getByRole('link', { name: 'View public profile' }).boundingBox();
  expect((await toggle.boundingBox())!.y).toBeLessThan(links!.y);
  await expect.poll(() => fake(page, 'badge')).toBe('0');
  await t.reply(4, 3);
  await expect.poll(() => s.alerts(t.endpoint).length, { timeout: 10_000 }).toBe(1);
  expect(s.alerts(t.endpoint)[0].notification.title).toBe('Your turn in Tic Tac Toe');
  await page.reload();
  await expect.poll(() => fake(page, 'badge')).toBe('1');

  await toggle.click();
  await expect(toggle).not.toBeChecked();
  expect(await subscribed(page)).toBe(false);
  expect(await fake(page, 's')).toBeNull();

  await page.goto(s.url + t.path);
  await expect(cell(page, 1, 1)).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  await openPanel(page);
  await toggle.click();
  await expect(toggle).toBeChecked();
  expect(await subscribed(page)).toBe(true);
});

test('turns notifications back on after signing in again', async ({ page, context }) => {
  const t = await seat(page);
  await fakePush(context, t.endpoint);
  await page.goto(`${s.url}/account`);
  const toggle = page.getByRole('switch', { name: 'Notifications' });
  await toggle.click();
  await expect(toggle).toBeChecked();
  // As when the session ends.
  await post(page.request, '/notifications/off');
  await context.clearCookies();
  await page.goto(`${s.url}/`);
  await expect.poll(() => fake(page, 's')).toBeNull();
  await context.addCookies([t.cookie]);
  await page.goto(`${s.url}/account`);
  await expect(toggle).toBeChecked();
  await expect.poll(() => subscribed(page)).toBe(true);
});

test('offers notifications after sending an invite, in room kept for it @phone', async ({
  page,
  context,
}) => {
  const t = await seat(page);
  await fakePush(context, t.endpoint);
  await listen(page, false);
  const ahead = await post(page.request, '/tables', {
    game: t.game,
    pace: 'unhurried',
    players: 2,
  });
  await page.goto(`${s.url}/table/${ahead.id}`);
  await expect(page.locator('.game-frame[data-ready][data-fill]')).toBeVisible();
  await expect(page.locator('.play-below .alerts-offer[data-held]')).toBeAttached();
  await expect(button(page, 'Turn on')).toHaveCount(0);
  const row = page.locator('.play-below');
  const before = (await row.boundingBox())!.height;
  await button(page, 'Copy invite').click();
  await expect(button(page, 'Turn on')).toBeInViewport({ ratio: 1 });
  expect((await row.boundingBox())!.height).toBe(before);
  expect(await fits(page)).toBe(true);
});

test('offers notifications in a live lobby and after a live game', async ({ page, context }) => {
  const t = await seat(page);
  await fakePush(context, t.endpoint);
  await listen(page, false);
  const live = await post(page.request, '/tables', { game: t.game, direct: false });
  await page.goto(`${s.url}/table/${live.id}`);
  const settings = page.getByRole('heading', { name: 'Settings' });
  await expect(settings).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  await page.waitForFunction(() => localStorage.getItem('zolvery.alerts.last'));
  const before = (await settings.boundingBox())!.y;
  await page.getByRole('button', { name: /Copy/ }).click();
  await expect(button(page, 'Turn on')).toBeInViewport({ ratio: 1 });
  expect((await settings.boundingBox())!.y).toBe(before);

  const on = await post(t.bo, `/tables/${live.id}/join`);
  await expect(cell(page, 1, 1)).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  await post(t.bo, `/tables/${live.id}/forfeit`, { match: on.match.id });
  await expect(page.locator('.table-after').getByText(OFFER)).toBeVisible();
  await button(page, 'Turn on').click();
  await expect(page.getByText('Notifications are on.')).toBeVisible();
});

test("a late offer joins the lobby's bar, and an early one stands in for the switch @phone", async ({
  page,
  context,
}) => {
  const t = await seat(page);
  await fakePush(context, t.endpoint);
  await listen(page, false);
  const game = await s.real('yacht-dice');
  const mine = await post(page.request, '/tables', { game, casual: true, pace: 'unhurried' });
  await page.goto(`${s.url}/table/${mine.id}`);
  const start = page.locator('.table-dock > .btn');
  await expect(start).toBeVisible();
  await page.getByRole('button', { name: /Copy/ }).first().click();
  const bar = page.locator('.table-dock').getByRole('complementary');
  await expect(bar).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect
    .poll(async () => {
      const [o, b] = [(await bar.boundingBox())!, (await start.boundingBox())!];
      return o.y + o.height <= b.y;
    })
    .toBe(true);
  expect(await fits(page)).toBe(true);

  const theirs = await post(t.bo, '/tables', { game, casual: true, pace: 'unhurried' });
  await post(page.request, `/tables/${theirs.id}/join`);
  await page.goto(`${s.url}/table/${theirs.id}`);
  const toggle = page.getByRole('switch', { name: 'Notifications' });
  await expect(offer(page)).toBeVisible();
  await expect(toggle).toHaveCount(0);
  await button(page, 'Not now').click();
  await expect(offer(page)).toHaveCount(0);
  await expect(toggle).toBeVisible();
});

test('offers notifications beside invitations and tables @phone', async ({ page, context }) => {
  const t = await seat(page);
  await fakePush(context, t.endpoint);
  await post(t.bo, `/tables/${t.id}/forfeit`, { match: t.match });
  await post(page.request, `/tables/${t.id}/leave`);
  await page.goto(`${s.url}/tables`);
  await expect(page.getByRole('heading', { name: 'No games waiting' })).toBeVisible();
  await expect(offer(page)).toHaveCount(0);

  const theirs = await post(t.bo, '/tables', { game: t.game, pace: 'unhurried' });
  await post(t.bo, `/tables/${theirs.id}/invite`, { player: t.me });
  await page.goto(`${s.url}/`);
  await expect(page.getByRole('button', { name: /Decline/ })).toBeVisible();
  await expect(offer(page)).toHaveCount(1);
  await expect(offer(page)).toBeVisible();
  expect(await fits(page)).toBe(true);

  await post(page.request, `/tables/${theirs.id}/join`);
  await page.goto(`${s.url}/tables`);
  await expect(page.locator(`a[href="/table/${theirs.id}"]`)).toBeVisible();
  await button(page, 'Not now').click();
  await expect(offer(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator(`a[href="/table/${theirs.id}"]`)).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
});

test('remembers a refusal and explains blocked notifications', async ({ page, context }) => {
  const t = await seat(page);
  await fakePush(context, t.endpoint, 'denied');
  await page.goto(s.url + t.path);
  await button(page, 'Not now').click();
  await expect(offer(page)).toHaveCount(0);
  await page.reload();
  await cell(page, 1, 1).click();
  await expect(button(page, 'Send your move')).toBeVisible();
  await expect(offer(page)).toHaveCount(0);

  await page.goto(`${s.url}/account`);
  const toggle = page.getByRole('switch', { name: 'Notifications' });
  await toggle.click();
  await expect(page.getByText('Notifications are blocked.')).toBeVisible();
  await expect(toggle).toBeDisabled();
  expect(await subscribed(page)).toBe(false);
});

test('explains a refusal that came without a question @phone', async ({ page, context }) => {
  const t = await seat(page);
  await fakePush(context, t.endpoint, 'unasked');
  await page.goto(s.url + t.path);
  await expect(button(page, 'Turn on')).toBeVisible();
  const before = (await offer(page).boundingBox())!.height;
  const told = page.waitForResponse((r) => r.url().endsWith('/api/notifications/failed'));
  await button(page, 'Turn on').click();
  await expect(offer(page).getByRole('alert')).toHaveText("Couldn't ask for permission.");
  expect((await offer(page).boundingBox())!.height).toBe(before);
  const r = await told;
  expect(r.status()).toBe(200);
  expect(r.request().postDataJSON()).toEqual({
    reason: 'unasked',
    page: 'table',
    browser: 'chrome',
    window: 'tab',
  });

  await page.goto(`${s.url}/account`);
  const toggle = page.getByRole('switch', { name: 'Notifications' });
  await toggle.click();
  await expect(page.getByText("Couldn't ask for permission.")).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toBeEnabled();
});

test('explains the Home Screen on iPhone', async ({ browser }) => {
  const ctx = await browser.newContext({
    serviceWorkers: 'allow',
    viewport: { width: 390, height: 800 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });
  await ctx.addInitScript(() => {
    delete (window as any).PushManager;
  });
  const page = await ctx.newPage();
  const t = await seat(page);
  await page.goto(s.url + t.path);
  await button(page, 'Turn on').click();
  const help = page.getByRole('dialog', { name: 'Add Zolvery to your Home Screen' });
  await expect(help.getByText('Choose Add to Home Screen.')).toBeVisible();
  await help.getByRole('button', { name: 'Close' }).click();
  await expect(help).toHaveCount(0);
  await page.goto(`${s.url}/account`);
  await button(page, 'Show me how').click();
  await expect(help).toBeVisible();
  await ctx.close();
});

test('the worker shows a push and opens its table', async ({ page, context }) => {
  const t = await seat(page);
  await page.goto(`${s.url}/`);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await expect.poll(() => context.serviceWorkers().length).toBe(1);
  const worker = context.serviceWorkers()[0];
  const message = {
    web_push: 8030,
    app_badge: 2,

    notification: {
      title: 'Your turn in Tic Tac Toe',
      body: 'Bo moved',
      navigate: `${s.url}${t.path}?turn=x.1&shell=alert`,
      tag: 'table-x',
    },
  };
  // Browsers in tests have no push service, so the events are made up.
  const shown = await worker.evaluate(async (message) => {
    const w = self as any;
    const fire = (type: string, o: object) => {
      let done: unknown;
      const e = Object.assign(new Event(type), { waitUntil: (p: unknown) => (done = p), ...o });
      w.dispatchEvent(e);
      return done;
    };
    w.registration.showNotification = async (title: string, o: object) => {
      w.shown = { title, ...o, close() {} };
    };
    let badge = 0;
    // The headless shell can't show badges.
    w.navigator.setAppBadge = async (n: number) => {
      badge = n;
    };
    await fire('push', { data: { json: () => message } });
    w.clients.matchAll = async () => {
      const all = await w.Clients.prototype.matchAll.call(w.clients, { type: 'window' });
      return all.map((c: any) => ({
        url: c.url,
        focus: async () => {},
        postMessage: (m: unknown) => c.postMessage(m),
      }));
    };
    await fire('notificationclick', { notification: w.shown });
    return [w.shown.title, w.shown.tag, badge];
  }, message);
  expect(shown).toEqual(['Your turn in Tic Tac Toe', 'table-x', 2]);
  await expect(page).toHaveURL(`${s.url}${t.path}?turn=x.1`);
  await expect(cell(page, 1, 1)).toBeVisible();
});
