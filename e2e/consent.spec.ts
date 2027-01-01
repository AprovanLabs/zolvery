import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { IOS_BUNDLE } from 'zolvery/platform';
import { CALLS, nativeApp } from './native-app';
import { fits, idOf, signIn, unique } from './people';

const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
// Development servers accept data nobody signed.
const jws = (v: object) => `${b64({ alg: 'ES256' })}.${b64(v)}.dev`;
const transaction = (id: string) =>
  jws({ bundleId: IOS_BUNDLE, appTransactionId: id, receiptType: 'LocalTesting' });

async function withdraw(api: APIRequestContext, id: string) {
  const signedPayload = jws({
    notificationType: 'RESCIND_CONSENT',
    notificationUUID: unique('n'),
    version: '2.0',
    appData: {
      bundleId: IOS_BUNDLE,
      environment: 'LocalTesting',
      signedAppTransactionInfo: transaction(id),
    },
  });
  expect((await api.post('/api/app-store/notifications', { data: { signedPayload } })).ok()).toBe(
    true,
  );
}

/** Stands in for the iPhone app around the page. */
async function host(page: Page, origin: string, id: string, surface: 'app' | 'chat' = 'app') {
  const app = await nativeApp(page, origin, surface, [...CALLS, 'appTransaction']);
  app.says.transaction = transaction(id);
  return app;
}

const linked = async (page: Page, go: () => Promise<unknown>) => {
  const answer = page.waitForResponse('**/api/app/transaction');
  await go();
  const res = await answer;
  expect(Object.keys(res.request().postDataJSON())).toEqual(['jws']);
  expect(await res.json()).toEqual({ linked: true });
};

async function trySignIn(page: Page, code: string) {
  await page.getByLabel('Test account').fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('suspends a player whose consent was withdrawn @phone', async ({ page, baseURL }) => {
  const who = unique('kid');
  await host(page, baseURL!, who);
  await signIn(page.request, who);
  await linked(page, () => page.goto('/'));
  await withdraw(page.request, who);
  expect(await idOf(page.request)).toBeNull();

  await page.goto('/signin');
  await page.getByRole('link', { name: /Continue with email/ }).click();
  await trySignIn(page, who);
  await expect(page.getByRole('heading', { name: 'This account is suspended' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'privacy@example.test' })).toBeVisible();
  expect(await fits(page)).toBe(true);

  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await trySignIn(page, who);
  await expect(page.getByRole('heading', { name: 'Account deleted' })).toBeVisible();
});

test('links a guest and a visitor in a daily game', async ({ page, browser, baseURL }) => {
  const visitor = unique('v');
  await host(page, baseURL!, visitor);
  await linked(page, () => page.goto('/play/lettered?mode=daily'));
  await withdraw(page.request, visitor);
  const again = await page.request.post('/api/app/transaction', {
    data: { jws: transaction(visitor) },
  });
  expect(again.status()).toBe(401);

  const context = await browser.newContext({ baseURL });
  const other = await context.newPage();
  const guest = unique('gus');
  await host(other, baseURL!, guest, 'chat');
  await other.goto('/chat/four-in-a-row');
  await other.getByRole('textbox').first().fill(guest);
  await linked(other, () => other.getByRole('button', { name: 'Start game' }).click());
  await withdraw(other.request, guest);
  expect(await idOf(other.request)).toBeNull();
  await context.close();
});

test('tries again when the app comes back', async ({ page, baseURL }) => {
  const who = unique('ada');
  const app = await host(page, baseURL!, who);
  await signIn(page.request, who);
  await page.route('**/api/app/transaction', (r) =>
    r.fulfill({ status: 503, json: { error: 'Busy' } }),
  );
  const failed = page.waitForResponse('**/api/app/transaction');
  await page.goto('/');
  await failed;
  await page.unroute('**/api/app/transaction');
  await linked(page, () => app.tell('resume'));
  expect(app.all('appTransaction')).toHaveLength(1);
});

test('lets a moderator restore access', async ({ page, browser, baseURL }) => {
  const who = unique('kid');
  const kid = await browser.newContext({ baseURL });
  await signIn(kid.request, who);
  await kid.request.post('/api/app/transaction', { data: { jws: transaction(who) } });
  await withdraw(kid.request, who);

  await signIn(page.request, 'e2e-mod');
  await page.goto('/moderation');
  const row = page.getByRole('listitem', { name: who });
  await row.getByRole('button', { name: 'Restore access' }).click();
  await row.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(row).toHaveCount(0);
  await signIn(kid.request, who, false);
  expect(await idOf(kid.request)).toBeTruthy();
  await kid.close();
});

test('explains age checks on the privacy page', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Age checks in the app' })).toBeVisible();
});
