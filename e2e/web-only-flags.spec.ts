import {
  type APIRequestContext,
  type Browser,
  expect,
  type Page,
  request,
  test,
} from '@playwright/test';
import {
  ALERT_SHELL,
  ANDROID_SHELL,
  ANY_MATCH,
  BUILD_MARK,
  CLIENT_HEADER,
  INTERNAL_AGENT,
  INTERNAL_CHANNEL,
  type MatchSearch,
  SHELL_PARAM,
} from 'zolvery/platform';
import { billingServer } from './billing-server';
import { CALLS, nativeApp } from './native-app';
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
async function player(browser: Browser, url = s.url, userAgent?: string) {
  const context = await browser.newContext({
    baseURL: url,
    serviceWorkers: 'block',
    ...(userAgent ? { userAgent, viewport: { width: 390, height: 844 } } : {}),
  });
  const other = await request.newContext({ baseURL: url });
  cleanup.push(
    () => context.close(),
    () => other.dispose(),
  );
  await signIn(context.request, unique('ada'));
  // Setup speaks as the website, whatever app the browser stands in for.
  const api = await request.newContext({
    baseURL: url,
    storageState: await context.storageState(),
  });
  cleanup.push(() => api.dispose());
  const friend = unique('bo');
  await signIn(other, friend);
  const id = await idOf(other);
  await post(api, `/friends/${id}/ask`);
  await post(other, `/friends/${await idOf(api)}/accept`);
  return { page: await context.newPage(), api, other, friend, id };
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

test.describe
  .serial('with internal builds added', () => {
    let t: typeof s;
    const where = 'web+ios-internal+android-internal';
    const ios = 'Mozilla/5.0 (iPhone) Mobile/15E148 ZolveryApp/2';
    const android = 'Mozilla/5.0 (Linux; Android 14) Chrome/140.0 Mobile Safari/537.36';
    const launched = `/?${SHELL_PARAM}=${ANDROID_SHELL}`;
    const room = (p: Page) => p.getByRole('heading', { name: 'Find someone to play with' });
    const soon = { timeout: 15_000 };
    test.beforeAll(async () => {
      t = await billingServer({
        ZOLVERY_FLAGS: `zolvery-friends:${where},zolvery-matchmaking:${where}`,
      });
    });
    test.afterAll(() => t?.close());

    /** The ways in from pages both apps show, and a match found through them. */
    async function offered({ page, api, other, friend, id }: Awaited<ReturnType<typeof player>>) {
      await page.goto('/friends');
      await expect(page.getByText(friend).first()).toBeVisible();
      await page.getByRole('link', { name: `Invite ${friend} to a game` }).click();
      await expect(page.getByRole('heading', { name: `Play with ${friend}` })).toBeVisible();
      await page.goto(`/players/${id}`);
      await expect(page.getByRole('link', { name: 'Invite to play' })).toBeVisible();
      await page.goto('/account');
      await friends(page).last().click();
      await expect(page).toHaveURL(/\/friends$/);

      await page.goto('/privacy');
      await expect(page.getByText('any search for players')).toBeVisible();
      await expect(page.getByText('available only on the website for now')).toHaveCount(0);

      cleanup.unshift(() => api.post('/api/matchmaking/leave', { data: {}, headers: ON_WEB }));
      await page.goto('/play/mancala?mode=online');
      await find(page).click();
      await expect(page.getByRole('list', { name: 'Chosen games' })).toContainText('Mancala');
      await page.getByRole('button', { name: 'Find players' }).click();
      await expect(page.getByRole('heading', { name: 'Looking for players' })).toBeVisible();
      const mine: MatchSearch = await (
        await api.get('/api/matchmaking', { headers: ON_WEB })
      ).json();
      await post(other, '/matchmaking', { ...ANY_MATCH, ...mine.wishes });
      const accept = page.getByRole('button', { name: 'Accept' });
      await expect(accept).toBeVisible(soon);
      const theirs: MatchSearch = await (
        await other.get('/api/matchmaking', { headers: ON_WEB })
      ).json();
      if (theirs.state.kind !== 'offer') throw new Error('No offer');
      await post(other, '/matchmaking/answer', { offer: theirs.state.offer.id, accept: true });
      await accept.click();
      await expect(page).toHaveURL(/\/table\//, soon);
      await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
    }

    test('the website keeps its wording', async ({ browser }) => {
      const { page } = await player(browser, t.url);
      await page.goto('/privacy');
      await expect(page.getByText('Friends lists are available only on the website')).toBeVisible();
      await expect(
        page.getByText('Finding players is available only on the website'),
      ).toBeVisible();
    });

    test('store builds still leave both out', async ({ browser }) => {
      const a = await player(browser, t.url, android);
      await visit(a.page, launched, 'android');
      await withheld(a.page, a.id, 'android');
      const i = await player(browser, t.url, ios);
      await nativeApp(i.page, t.url, 'app');
      await visit(i.page, '/', 'ios');
      await withheld(i.page, i.id, 'ios');
    });

    test('an internal Android build offers both', async ({ browser }) => {
      const p = await player(browser, t.url, android);
      const asked = p.page.waitForRequest((r) => new URL(r.url()).pathname === '/api/session');
      await p.page.goto(`${launched}&${BUILD_MARK}=${INTERNAL_CHANNEL}`);
      expect((await asked).headers()[CLIENT_HEADER]).toBe('android-internal');
      await expect(p.page).not.toHaveURL(/channel/);
      await friends(p.page).first().click();
      await expect(p.page.getByText(p.friend).first()).toBeVisible();
      await p.page.goto('/');
      await find(p.page).click();
      await expect(room(p.page)).toBeVisible();
      await p.page.goto('/tables');
      await expect(find(p.page)).toBeVisible();
      await offered(p);
      // The next launch of a store build leaves both out again.
      await visit(p.page, launched, 'android');
      await expect(p.page.locator('main a').first()).toBeVisible();
      await expect(find(p.page)).toHaveCount(0);
    });

    test('an internal iOS build offers both', async ({ browser }) => {
      const p = await player(browser, t.url, `${ios} ${INTERNAL_AGENT} ZolveryHandoff/1`);
      const home = await p.page.context().newPage();
      const app = await nativeApp(home, t.url, 'app', [...CALLS, 'refreshed'], true);
      await home.goto('/');
      await home.getByRole('link', { name: /Your friends/ }).click();
      await app.find('openApp', (a) => a.path === '/friends');
      await find(home).click();
      await app.find('openApp', (a) => a.path === '/find-players');
      await home.close();

      await nativeApp(p.page, t.url, 'app');
      await p.page.goto('/find-players');
      await expect(room(p.page)).toBeVisible();
      await offered(p);
    });

    test('an offer accepted on the iOS home screen opens the table', async ({ browser }) => {
      const { page, api, other } = await player(browser, t.url, `${ios} ${INTERNAL_AGENT}`);
      const app = await nativeApp(page, t.url, 'app', [...CALLS, 'refreshed'], true);
      const wishes = { ...ANY_MATCH, games: ['chess'] };
      await post(api, '/matchmaking', wishes);
      await page.goto('/');
      await expect(page.getByRole('link', { name: /Looking for players/ })).toBeVisible();
      await post(other, '/matchmaking', wishes);
      const offer = page.getByRole('dialog', { name: 'Players found' });
      await expect(offer).toBeVisible(soon);
      const theirs: MatchSearch = await (
        await other.get('/api/matchmaking', { headers: ON_WEB })
      ).json();
      if (theirs.state.kind !== 'offer') throw new Error('No offer');
      await offer.getByRole('button', { name: 'Accept' }).click();
      await expect(page.getByText('Waiting for 1 more player')).toBeVisible();
      await post(other, '/matchmaking/answer', { offer: theirs.state.offer.id, accept: true });
      await expect
        .poll(() => app.all('openApp').some((a) => a.path.startsWith('/table/')), soon)
        .toBe(true);
    });
  });
