import {
  type APIRequestContext,
  type Browser,
  expect,
  type Page,
  request,
  test,
} from '@playwright/test';
import { ALERT_SHELL, ANDROID_SHELL, CLIENT_HEADER, SHELL_PARAM } from 'zolvery/platform';
import { billingServer } from './billing-server';
import { nativeApp } from './native-app';
import { idOf, ON_WEB, signIn, unique } from './people';

let s: Awaited<ReturnType<typeof billingServer>>;
const cleanup: (() => unknown)[] = [];
test.beforeAll(async () => {
  s = await billingServer({ ZOLVERY_FLAGS: 'zolvery-friends,zolvery-matchmaking' });
});
test.afterAll(() => s?.close());
test.afterEach(async () => {
  for (const f of cleanup.splice(0)) await f();
});

async function post(api: APIRequestContext, path: string, data: object = {}) {
  const r = await api.post(`/api${path}`, { data, headers: ON_WEB });
  expect(r.ok(), await r.text()).toBe(true);
  return r.json();
}

/** A signed-in player with one friend. */
async function player(browser: Browser) {
  const context = await browser.newContext({ baseURL: s.url, serviceWorkers: 'block' });
  const other = await request.newContext({ baseURL: s.url });
  cleanup.push(
    () => context.close(),
    () => other.dispose(),
  );
  await signIn(context.request, unique('ada'));
  const friend = unique('bo');
  await signIn(other, friend);
  const id = await idOf(other);
  await post(context.request, `/friends/${id}/ask`);
  await post(other, `/friends/${await idOf(context.request)}/accept`);
  return { page: await context.newPage(), api: context.request, friend, id };
}

const find = (p: Page) => p.getByRole('link', { name: 'Find players' });
const friends = (p: Page) => p.getByRole('link', { name: /^Friends/ });
const missing = (p: Page) => p.getByRole('heading', { name: 'Nothing here' });

/** Opens `path` and checks that the session it got leaves both features out. */
async function visit(p: Page, path: string, client: string) {
  const asked = p.waitForResponse((r) => new URL(r.url()).pathname === '/api/session');
  await p.goto(path);
  const res = await asked;
  expect(res.request().headers()[CLIENT_HEADER]).toBe(client);
  expect((await res.json()).flags ?? []).toEqual([]);
}

async function withheld(p: Page, id: string, client: string) {
  await expect(p.locator('main a').first()).toBeVisible();
  await expect(find(p)).toHaveCount(0);
  await expect(friends(p)).toHaveCount(0);
  for (const path of ['/find-players', '/friends', `/friends/add/${id}`]) {
    await visit(p, path, client);
    await expect(missing(p)).toBeVisible();
  }
  await visit(p, '/play/mancala?mode=online', client);
  await expect(p.getByRole('button', { name: 'Open a table' })).toBeVisible();
  await expect(find(p)).toHaveCount(0);
  await visit(p, '/account', client);
  await expect(p.getByRole('link', { name: 'View public profile' })).toBeVisible();
  await expect(friends(p)).toHaveCount(0);
  // The privacy policy still describes both.
  await visit(p, '/privacy', client);
  await expect(p.getByText('Friends lists are available only on the website')).toBeVisible();
  await expect(p.getByText('Finding players is available only on the website')).toBeVisible();
  await expect(p.getByText('any search for players')).toBeVisible();
}

test('the website offers both, also from a notification', async ({ browser }) => {
  const { page, friend } = await player(browser);
  await page.goto(`/?${SHELL_PARAM}=${ALERT_SHELL}`);
  await expect(friends(page).first()).toBeVisible();
  await find(page).click();
  await expect(page.getByRole('heading', { name: 'Find someone to play with' })).toBeVisible();
  await page.goto('/friends');
  await expect(page.getByText(friend).first()).toBeVisible();
});

test('the Android app leaves both out', async ({ browser }) => {
  const { page, api, friend, id } = await player(browser);
  await visit(page, `/?${SHELL_PARAM}=${ANDROID_SHELL}`, 'android');
  await withheld(page, id, 'android');
  const table = await post(api, '/tables', { game: 'mancala', pace: 'unhurried' });
  const partners = page.waitForResponse((r) => r.url().endsWith('/partners'));
  await visit(page, `/table/${table.id}`, 'android');
  expect(await (await partners).json()).toEqual([]);
  await expect(page.getByText(friend)).toHaveCount(0);
});

test('the iOS app leaves both out', async ({ browser }) => {
  const { page, id } = await player(browser);
  await nativeApp(page, s.url, 'app');
  await visit(page, '/', 'ios');
  await withheld(page, id, 'ios');
});
