import { type BrowserContext, expect, type Page, request, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { fits, openPanel } from './people';

test.use({ serviceWorkers: 'allow' });

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer();
});
test.afterAll(() => s?.close());

const OFFER = "Tell me when it's my turn";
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
  await page.context().addCookies([await s.cookie(`Ada${n}`)]);
  const c = await s.cookie(`Bo${n}`);
  const bo = await request.newContext({ extraHTTPHeaders: { cookie: `${c.name}=${c.value}` } });
  const t = await post(page.request, '/tables', {
    game: await s.real('tic-tac-toe'),
    pace: 'unhurried',
  });
  const on = await post(bo, `/tables/${t.id}/join`);
  const reply = (at: number, seq: number) =>
    post(bo, `/matches/${on.match.id}/moves`, { move: ['mark', at], seq });
  return { endpoint, path: `/table/${t.id}`, bo, reply, match: on.match.id as string };
}

test('turns on notifications after a move @phone', async ({ page, context }) => {
  const t = await seat(page);
  await fakePush(context, t.endpoint);
  await page.goto(s.url + t.path);
  const frame = page.locator('.game-frame[data-ready][data-fill]');
  await expect(frame).toBeVisible();
  await expect(cell(page, 1, 1)).toBeVisible();
  await expect(button(page, OFFER)).toHaveCount(0);
  // The offer's row is kept free, so the board holds still when it appears.
  await expect(page.locator('.play-below [data-keep]')).toBeAttached();
  const row = page.locator('.play-below');
  const before = (await row.boundingBox())!.height;
  await cell(page, 1, 1).click();
  await expect(button(page, OFFER)).toBeInViewport({ ratio: 1 });
  expect(await fits(page)).toBe(true);
  expect((await row.boundingBox())!.height).toBe(before);
  await button(page, OFFER).click();
  await expect(page.getByText("We'll tell you when it's your turn.")).toBeVisible();
  expect(await subscribed(page)).toBe(true);

  // Nothing arrives while the table is in sight.
  await t.reply(3, 1);
  await expect(button(page, 'Send your move')).toHaveCount(0);
  await cell(page, 1, 2).click();
  await expect(button(page, 'Send your move')).toBeVisible();
  await expect(button(page, OFFER)).toHaveCount(0);

  await page.goto(`${s.url}/account`);
  const toggle = page.getByRole('switch', { name: 'Turn notifications' });
  await expect(toggle).toBeChecked();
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
  await openPanel(page);
  await toggle.click();
  await expect(toggle).toBeChecked();
  expect(await subscribed(page)).toBe(true);
});

test('remembers a refusal and explains blocked notifications', async ({ page, context }) => {
  const t = await seat(page);
  await fakePush(context, t.endpoint, 'denied');
  await page.goto(s.url + t.path);
  await cell(page, 1, 1).click();
  await button(page, 'Not now').click();
  await expect(button(page, OFFER)).toHaveCount(0);
  await page.reload();
  await expect(button(page, 'Send your move')).toBeVisible();
  await expect(button(page, OFFER)).toHaveCount(0);

  await page.goto(`${s.url}/account`);
  const toggle = page.getByRole('switch', { name: 'Turn notifications' });
  await toggle.click();
  await expect(page.getByText('Notifications are blocked.')).toBeVisible();
  await expect(toggle).toBeDisabled();
  expect(await subscribed(page)).toBe(false);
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
  await cell(page, 1, 1).click();
  await button(page, OFFER).click();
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
