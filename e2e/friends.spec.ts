import {
  type APIRequestContext,
  type Browser,
  expect,
  type Page,
  type TestInfo,
  test,
} from '@playwright/test';
import { FRIENDS_FLAG, type Table } from 'zolvery/platform';
import { billingServer } from './billing-server';
import { fits, idOf, ON_WEB, signIn, signInOnPage, unique } from './people';

let s: Awaited<ReturnType<typeof billingServer>>;
const cleanup: (() => unknown)[] = [];
test.beforeAll(async () => {
  s = await billingServer({ ZOLVERY_FLAGS: FRIENDS_FLAG });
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

async function visitor(browser: Browser, info: TestInfo) {
  const { viewport, isMobile, hasTouch, userAgent } = info.project.use;
  const context = await browser.newContext({
    baseURL: s.url,
    viewport,
    isMobile,
    hasTouch,
    userAgent,
    serviceWorkers: 'block',
  });
  cleanup.push(() => context.close());
  return { page: await context.newPage(), api: context.request };
}

async function player(browser: Browser, info: TestInfo, name: string) {
  const v = await visitor(browser, info);
  const who = unique(name);
  await signIn(v.api, who);
  return { ...v, who, id: await idOf(v.api) };
}
type Player = Awaited<ReturnType<typeof player>>;

async function befriend(a: Player, b: Player) {
  await post(a.api, `/friends/${b.id}/ask`);
  await post(b.api, `/friends/${a.id}/accept`);
}

const button = (p: Page, name: string | RegExp) => p.getByRole('button', { name });
const entry = (p: Page) => p.locator('.topbar').getByRole('link', { name: /^Friends/ });

async function choose(p: Page, who: string, what: RegExp) {
  await button(p, `Options for ${who}`).click();
  await p.getByRole('dialog').getByRole('button', { name: what }).click();
}

test('stays hidden while the flag is off', async ({ page }) => {
  await signIn(page.request, unique('ada'));
  await page.goto('/account');
  await expect(page.getByRole('link', { name: 'View public profile' })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Friends/ })).toHaveCount(0);
  await page.goto('/friends');
  await expect(page.getByRole('heading', { name: 'Nothing here' })).toBeVisible();
  expect((await page.request.get('/api/friends', { headers: ON_WEB })).status()).toBe(404);
});

test('adds a friend by name, invites them, and removes them @phone', async ({ browser }, info) => {
  test.setTimeout(60_000);
  const ada = await player(browser, info, 'ada');
  const bo = await player(browser, info, 'bo');

  await ada.page.goto('/');
  await entry(ada.page).click();
  await expect(ada.page.getByRole('heading', { name: 'Add your friends' })).toBeVisible();
  expect(await fits(ada.page)).toBe(true);
  const field = ada.page.getByRole('searchbox', { name: 'Name or friend link' });
  await field.fill('nobody-here');
  await button(ada.page, 'Find').click();
  await expect(ada.page.getByRole('alert')).toContainText('No player found');
  await field.fill(bo.who);
  await field.press('Enter');
  await button(ada.page, `Add ${bo.who} as a friend`).click();
  await expect(ada.page.getByRole('heading', { name: 'Sent requests' })).toBeVisible();

  await bo.page.goto('/');
  await expect(entry(bo.page)).toHaveAccessibleName('Friends, 1 friend request');
  await expect(bo.page.getByRole('heading', { name: 'Friend request' })).toBeVisible();
  expect(await fits(bo.page)).toBe(true);
  await button(bo.page, `Accept ${ada.who}`).click();
  await expect(bo.page.getByRole('heading', { name: 'Friend request' })).toHaveCount(0);

  await ada.page.reload();
  await expect(ada.page.getByRole('heading', { name: /Your friends/ })).toBeVisible();
  expect(await fits(ada.page)).toBe(true);
  await button(ada.page, 'Add friend').click();
  await expect(ada.page.getByRole('dialog', { name: 'Add a friend' })).toBeVisible();
  expect(await fits(ada.page)).toBe(true);
  await ada.page.keyboard.press('Escape');

  await ada.page.getByRole('link', { name: `Invite ${bo.who} to a game` }).click();
  await expect(ada.page.getByRole('heading', { name: `Play with ${bo.who}` })).toBeVisible();
  await ada.page.getByRole('searchbox', { name: 'Search games' }).fill('tic tac toe');
  expect(await fits(ada.page)).toBe(true);
  await ada.page.locator('a[href^="/play/tic-tac-toe?"]').first().click();
  await expect(ada.page.getByText(`Playing with ${bo.who}`)).toBeVisible();
  await button(ada.page, /^Turn-based/).click();
  expect(await fits(ada.page)).toBe(true);
  await button(ada.page, `Invite ${bo.who}`).click();
  await ada.page.waitForURL(/\/table\//);
  await expect(ada.page.getByText(/^(Invited|Invite sent\.?)$/).first()).toBeVisible();

  await bo.page.reload();
  await bo.page.getByRole('link', { name: new RegExp(`${ada.who} invited you`) }).click();
  await button(bo.page, 'Accept invite').click();
  await expect(bo.page.locator('.game-frame[data-ready]')).toBeVisible();

  await ada.page.goto(`/players/${bo.id}`);
  await expect(ada.page.getByRole('link', { name: 'Invite to play' })).toBeVisible();
  expect(await fits(ada.page)).toBe(true);
  await ada.page.goto('/account');
  await ada.page.locator('.friend-account').click();
  await choose(ada.page, bo.who, /^Remove friend/);
  await ada.page.getByRole('dialog').getByRole('button', { name: 'Remove friend' }).click();
  await expect(ada.page.getByRole('heading', { name: 'Add your friends' })).toBeVisible();
  // Having played together, Bo is suggested again.
  await expect(ada.page.getByRole('heading', { name: "People you've played with" })).toBeVisible();
  await bo.page.goto('/friends');
  await expect(bo.page.getByRole('heading', { name: 'Add your friends' })).toBeVisible();
});

test('follows a friend link through sign-in @phone', async ({ browser }, info) => {
  const ada = await player(browser, info, 'ada');
  await ada.page.goto('/friends');
  const link = await ada.page.getByLabel('Your friend link').inputValue();
  const bo = await visitor(browser, info);
  await bo.page.goto(link);
  await bo.page.locator('.notice').getByRole('link', { name: 'Sign in' }).click();
  const who = unique('bo');
  await signInOnPage(bo.page, who);
  await expect(bo.page.getByRole('heading', { name: ada.who })).toBeVisible();
  expect(await fits(bo.page)).toBe(true);
  await button(bo.page, `Add ${ada.who} as a friend`).click();
  await expect(bo.page.getByText(/Request sent/)).toBeVisible();

  await ada.page.reload();
  await button(ada.page, `Decline ${who}`).click();
  await expect(ada.page.getByRole('heading', { name: 'Requests' })).toHaveCount(0);
  await bo.page.getByRole('link', { name: 'See your friends' }).click();
  await button(bo.page, `Cancel request to ${ada.who}`).click();
  await expect(bo.page.getByRole('heading', { name: 'Sent requests' })).toHaveCount(0);

  await bo.page.goto('/friends/add/nobody');
  await expect(bo.page.getByRole('heading', { name: "This link doesn't work" })).toBeVisible();
});

test('adds someone from a table and ends it by blocking', async ({ browser }, info) => {
  const ada = await player(browser, info, 'ada');
  const bo = await player(browser, info, 'bo');
  const cy = await player(browser, info, 'cy');
  const t: Table = await post(ada.api, '/tables', { game: 'yacht-dice' });
  await post(bo.api, `/tables/${t.id}/join`);
  await ada.page.goto(`/table/${t.id}`);
  await choose(ada.page, bo.who, /^Add friend/);
  await expect(ada.page.getByRole('dialog')).toHaveCount(0);
  await bo.page.goto(`/players/${ada.id}`);
  await button(bo.page, `Accept ${ada.who}`).click();
  await expect(bo.page.getByRole('link', { name: 'Invite to play' })).toBeVisible();

  await befriend(ada, cy);
  await ada.page.goto('/friends');
  await choose(ada.page, cy.who, /^Block/);
  const d = ada.page.getByRole('dialog');
  await expect(d).toContainText('This also ends your friendship');
  await d.getByRole('button', { name: 'Block', exact: true }).click();
  await expect(ada.page.getByRole('link', { name: `Invite ${cy.who} to a game` })).toHaveCount(0);
  expect(await (await cy.api.get('/api/friends', { headers: ON_WEB })).json()).toEqual([]);
});

test('invites a friend again after they declined', async ({ browser }, info) => {
  const ada = await player(browser, info, 'ada');
  const bo = await player(browser, info, 'bo');
  await befriend(ada, bo);
  const invite = async () => {
    await ada.page.goto(`/play/tic-tac-toe?mode=online&invite=${bo.id}`);
    await button(ada.page, `Invite ${bo.who}`).click();
    await ada.page.waitForURL(/\/table\//);
    await expect(ada.page.getByText('Invited', { exact: true })).toBeVisible();
  };
  const decline = button(bo.page, `Decline ${ada.who}'s invitation`);
  await invite();
  await bo.page.goto('/');
  await decline.click();
  await expect(decline).toHaveCount(0);
  await expect.poll(async () => (await bo.api.get('/api/table-invites')).json()).toEqual([]);
  await invite();
  await bo.page.reload();
  await expect(decline).toBeVisible();
});

test('turns friend requests off and on again @phone', async ({ browser }, info) => {
  const ada = await player(browser, info, 'ada');
  const bo = await player(browser, info, 'bo');
  await post(bo.api, `/friends/${ada.id}/ask`);
  await ada.page.goto('/friends');
  const toggle = ada.page.getByRole('switch', { name: 'Allow friend requests' });
  await expect(toggle).toBeChecked();
  await expect(ada.page.getByRole('heading', { name: 'Requests' })).toBeVisible();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(ada.page.getByRole('heading', { name: 'Requests' })).toHaveCount(0);
  await expect(ada.page.getByLabel('Your friend link')).toHaveCount(0);
  expect(await fits(ada.page)).toBe(true);
  await ada.page.reload();
  await expect(toggle).not.toBeChecked();

  await post(bo.api, `/friends/${ada.id}/remove`);
  await bo.page.goto(`/friends/add/${ada.id}`);
  await expect(bo.page.getByText(`${ada.who} isn't accepting friend requests.`)).toBeVisible();
  await expect(button(bo.page, `Add ${ada.who} as a friend`)).toHaveCount(0);
  expect(await fits(bo.page)).toBe(true);
  await bo.page.goto('/friends');
  const field = bo.page.getByRole('searchbox', { name: 'Name or friend link' });
  await field.fill(ada.who);
  await field.press('Enter');
  await expect(bo.page.getByText("Isn't accepting friend requests")).toBeVisible();
  const asked = bo.page.waitForResponse((r) => r.url().endsWith(`/api/friends/${ada.id}`));
  await bo.page.goto(`/players/${ada.id}`);
  await asked;
  await expect(button(bo.page, `Add ${ada.who} as a friend`)).toHaveCount(0);

  await toggle.click();
  await expect(ada.page.getByLabel('Your friend link')).toBeVisible();
  await bo.page.reload();
  await button(bo.page, `Add ${ada.who} as a friend`).click();
  await expect(bo.page.getByText('Requested')).toBeVisible();
});
