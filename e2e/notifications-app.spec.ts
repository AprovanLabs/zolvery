import { createECDH, createHash, randomBytes } from 'node:crypto';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';

test.use({ serviceWorkers: 'allow' });

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer({ fcm: true });
});
test.afterAll(() => s?.close());

const b64 = (b: Buffer) => b.toString('base64url');
const toggle = (p: Page) => p.getByRole('switch', { name: 'Notifications' });
const via = async (p: Page) =>
  (await (await p.request.get(`${s.url}/api/notifications`)).json()).transport ?? null;

/** Stands in for the Android app around the page. */
async function phone(page: Page) {
  const verifier = b64(randomBytes(32));
  const ecdh = createECDH('prime256v1');
  const device = {
    endpoint: b64(randomBytes(16)).slice(0, 22),
    keys: { p256dh: b64(ecdh.generateKeys()), auth: b64(randomBytes(16)) },
  };
  const codes: string[] = [];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.enable');
  cdp.on('Page.frameRequestedNavigation', ({ url }) => {
    const m =
      /^intent:\/\/push\/on\?code=([\w-]+)#Intent;scheme=app\.aprovan\.zolvery;package=app\.aprovan\.zolvery;end$/.exec(
        url,
      );
    if (m) codes.push(m[1]!);
  });
  const claim = async (o: object = {}) =>
    (
      await fetch(`${s.url}/api/notifications/claim`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ verifier, ...o }),
      })
    ).json();
  const challenge = b64(createHash('sha256').update(verifier).digest());
  return {
    device,
    claim,
    open: (path: string) => page.goto(`${s.url}${path}?shell=android&pair=1&push=${challenge}`),
    async code() {
      await expect.poll(() => codes.length).toBeGreaterThan(0);
      return codes.shift()!;
    },
  };
}

/** A browser that already allowed notifications and holds a subscription. */
const subscribed = (ctx: BrowserContext, endpoint: string) =>
  ctx.addInitScript((endpoint) => {
    if (!localStorage.getItem('fake.made')) {
      localStorage.setItem('fake.made', '1');
      localStorage.setItem('fake.s', '1');
    }
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    const sub = {
      endpoint,
      options: {},
      toJSON: () => ({ endpoint, keys: { p256dh: 'k', auth: 'a' } }),
      unsubscribe: async () => {
        localStorage.removeItem('fake.s');
        return true;
      },
    };
    PushManager.prototype.getSubscription = async () =>
      (localStorage.getItem('fake.s') ? sub : null) as any;
  }, endpoint);

test('turns notifications on through the Android app @phone', async ({ page, context }) => {
  await context.addCookies([await s.cookie('Ada')]);
  const app = await phone(page);
  await app.open('/account');
  await expect(toggle(page)).not.toBeChecked();
  expect(page.url()).not.toContain('push=');
  // The challenge outlives the tab, which the browser may bring back without its storage.
  await page.evaluate(() => {
    sessionStorage.clear();
    sessionStorage.setItem('zolvery.shell', '1');
  });
  await page.reload();

  await toggle(page).click();
  await app.claim({ code: await app.code(), refused: 'declined' });
  await expect(toggle(page)).toBeEnabled();
  await expect(toggle(page)).not.toBeChecked();

  await toggle(page).click();
  const code = await app.code();
  expect((await app.claim({ code })).client.project).toBe('zolvery-test');
  expect((await app.claim({ code, ...app.device })).on).toBe(true);
  await expect(toggle(page)).toBeChecked();
  expect(await via(page)).toBe('fcm');

  // An ordinary tab of the same browser leaves it on.
  const tab = await context.newPage();
  await tab.goto(`${s.url}/account`);
  await expect(toggle(tab)).toBeChecked();
  expect(await via(tab)).toBe('fcm');
  await tab.close();

  await toggle(page).click();
  await expect(toggle(page)).not.toBeChecked();
  expect(await app.claim(app.device)).toMatchObject({ on: false, ended: true });
});

test('moves web push over to the Android app', async ({ page, context }) => {
  await context.addCookies([await s.cookie('Bo')]);
  const endpoint = 'https://push.test/bo';
  await page.request.post(`${s.url}/api/notifications`, { data: { endpoint } });
  await subscribed(context, endpoint);
  const app = await phone(page);
  await app.open('/account');
  await expect(toggle(page)).toBeChecked();
  await expect.poll(async () => (await app.claim()).wanted).toBe(true);
  expect(await via(page)).toBe('web');
  expect((await app.claim(app.device)).on).toBe(true);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('fake.s'))).toBeNull();
  await expect(toggle(page)).toBeChecked();
  expect(await via(page)).toBe('fcm');
});

test('falls back to the browser when the app fails', async ({ page, context }) => {
  await context.addCookies([await s.cookie('Cy')]);
  const app = await phone(page);
  await app.open('/account');
  await toggle(page).click();
  await app.claim({ code: await app.code(), refused: 'failed' });
  await expect(page.getByText("Couldn't turn on notifications")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('zolvery.alerts.shunned')))
    .not.toBeNull();
});

test('the privacy page covers Firebase', async ({ page }) => {
  await page.goto(`${s.url}/privacy`);
  await expect(page.locator('main')).toContainText('Firebase Cloud Messaging');
  await expect(page.locator('body')).not.toContainText(/Android|Google Play|Play Store/i);
});
