import { type Browser, expect, type Page, test } from '@playwright/test';
import { fits, gameAction, idOf, openPanel, signIn, unique } from './people';

const button = (p: Page, name: string | RegExp) => p.getByRole('button', { name });
const cell = (p: Page, r: number, c: number) =>
  p.frameLocator('iframe').getByRole('button', { name: new RegExp(`Row ${r}, column ${c}`) });
const offer = (p: Page) => p.getByRole('complementary', { name: 'Create an account' });

async function host(browser: Browser, like: Page, baseURL: string, game: string, o = {}) {
  const context = await browser.newContext({ baseURL, viewport: like.viewportSize() });
  const page = await context.newPage();
  const name = unique('ada');
  await signIn(page.request, name);
  const t = await (await page.request.post('/api/tables', { data: { game, ...o } })).json();
  const link = `/table/${t.id}`;
  await page.goto(link);
  return { page, name, link, id: t.id as string, close: () => context.close() };
}

async function join(page: Page, link: string, name: string, label = 'Join table') {
  await page.goto(link);
  await page.getByLabel('Your name').fill(name);
  await button(page, label).click();
}

async function createAccount(page: Page, code: string) {
  await page.getByLabel('Test account').fill(code);
  await button(page, 'Sign in').click();
}

test('joins as a guest, plays, and keeps the result in a new account @phone', async ({
  page,
  browser,
  baseURL,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const ada = await host(browser, page, baseURL!, 'tic-tac-toe');
  const name = unique('gus');

  await page.goto(ada.link);
  await expect(page.getByRole('heading', { name: `${ada.name} invited you` })).toBeVisible();
  await expect(page.getByText(/13 or older/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'terms of use' })).toHaveAttribute('href', '/terms');
  expect(await fits(page)).toBe(true);

  await button(page, 'Join table').click();
  await expect(page.getByRole('alert')).toHaveText('Use at least 2 characters');
  await page.getByLabel('Your name').fill(ada.name);
  await button(page, 'Join table').click();
  await expect(page.getByRole('alert')).toHaveText('Someone at this table has that name');
  await page.getByLabel('Your name').fill(name);
  await button(page, 'Join table').click();

  await expect(cell(page, 1, 1)).toBeVisible();
  await expect(page.locator('.play-top')).toHaveAttribute('data-direct', 'direct', {
    timeout: 20_000,
  });
  const id = await idOf(page.request);

  await button(page, `Guest menu: ${name}`).click();
  const menu = page.getByRole('dialog', { name: 'Guest account' });
  await expect(menu.getByRole('link', { name: 'Create account' })).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  await cell(ada.page, 1, 1).click();
  await cell(page, 2, 1).click();
  await cell(ada.page, 1, 2).click();
  await cell(page, 2, 2).click();
  await cell(ada.page, 3, 3).click();
  await cell(page, 2, 3).click();
  await expect(offer(page)).toContainText('Keep this win');
  await expect(offer(ada.page)).toHaveCount(0);
  // Only accounts are asked for a rating, so each player sees one prompt.
  await expect(ada.page.getByRole('region', { name: 'Rate this game' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Rate this game' })).toHaveCount(0);
  expect(await fits(page)).toBe(true);

  await offer(page).getByRole('link', { name: 'Create account' }).click();
  await createAccount(page, name);
  await expect(page).toHaveURL(ada.link);
  await expect(button(page, 'Rematch')).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  expect(await idOf(page.request)).toBe(id);

  await page.goto('/account');
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByText(`With ${ada.name}`)).toBeVisible();
  await expect(page.getByText('Won', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
  await ada.close();
});

test('creates an account from the menu and dismisses the offer @phone', async ({
  page,
  browser,
  baseURL,
}) => {
  const ada = await host(browser, page, baseURL!, 'tic-tac-toe');
  const name = unique('kit');
  await join(page, ada.link, name);
  const forfeit = async () => {
    const t = await (await ada.page.request.get(`/api/tables/${ada.id}`)).json();
    await ada.page.request.post(`/api/tables/${ada.id}/forfeit`, { data: { match: t.match.id } });
  };
  await expect(cell(page, 1, 1)).toBeVisible();
  await forfeit();
  await offer(page).getByRole('button', { name: 'Not now' }).click();
  await expect(offer(page)).toHaveCount(0);
  await page.reload();
  await expect(button(page, 'Rematch')).toBeVisible();
  await expect(offer(page)).toHaveCount(0);

  await button(page, `Guest menu: ${name}`).click();
  await page.getByRole('link', { name: 'Create account' }).click();
  await createAccount(page, name);
  await expect(page).toHaveURL(ada.link);
  await expect(button(page, `Guest menu: ${name}`)).toHaveCount(0);
  await ada.close();
});

test('deletes guest data @phone', async ({ page, browser, baseURL }) => {
  const ada = await host(browser, page, baseURL!, 'yacht-dice');
  const name = unique('lou');
  await join(page, ada.link, name);
  await expect(ada.page.getByRole('list', { name: 'Players' })).toContainText(`${name}Guest`);
  await expect(ada.page.getByRole('switch', { name: 'Ranked' })).toBeDisabled();

  await page.goto('/play/yacht-dice?mode=online');
  await expect(page.getByRole('link', { name: 'Create an account' })).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(`With ${ada.name}`) })).toBeVisible();
  await expect(button(page, 'Invite a friend')).toBeVisible();
  expect(await fits(page)).toBe(true);

  await page.goto('/');
  await expect(page.getByRole('link', { name: new RegExp(`With ${ada.name}`) })).toBeVisible();
  await button(page, `Guest menu: ${name}`).click();
  await page.getByRole('link', { name: 'Your games and data' }).click();
  await expect(page.getByRole('heading', { name: "You're playing as a guest" })).toBeVisible();
  expect(await fits(page)).toBe(true);
  await button(page, 'Delete guest data').click();
  await button(page, 'Delete permanently').click();
  await expect(page.getByRole('heading', { name: 'Guest data deleted' })).toBeVisible();
  await expect(ada.page.getByText(name)).toHaveCount(0);
  await ada.close();
});

test('lets the host remove a guest', async ({ page, browser, baseURL }) => {
  const ada = await host(browser, page, baseURL!, 'yacht-dice');
  const name = unique('max');
  await join(page, ada.link, name);
  await button(ada.page, `Options for ${name}`).click();
  await button(ada.page, /Remove from table/).click();
  await button(ada.page, 'Remove').last().click();
  await expect(page.getByRole('link', { name: 'Create an account to join' })).toBeVisible();
  await ada.close();
});

test('joins the next game as a guest and keeps ranked tables for accounts', async ({
  page,
  browser,
  baseURL,
}) => {
  const ada = await host(browser, page, baseURL!, 'yacht-dice', { casual: false });
  await page.goto(ada.link);
  await expect(page.getByRole('link', { name: 'Sign in to join' })).toBeVisible();
  await expect(page.getByLabel('Your name')).toHaveCount(0);

  const post = async (path: string, data: object = {}) =>
    (await ada.page.request.post(`/api/tables/${ada.id}/${path}`, { data })).json();
  await post('setup', { casual: true, bots: { strength: 'easy', seats: 2 } });
  const t = await post('start');
  await post('forfeit', { match: t.match.id });
  await page.reload();
  await button(page, 'Join the next game').click();
  await page.getByLabel('Your name').fill(unique('ned'));
  await page.getByRole('dialog').getByRole('button', { name: 'Join' }).click();
  await expect(button(page, /Guest menu/)).toBeVisible();
  await openPanel(page);
  await expect(page.getByRole('list', { name: 'Players' })).toContainText('Guest');
  await ada.close();
});

test('hosts a table as a guest and plays another guest @phone', async ({
  page,
  browser,
  baseURL,
}) => {
  const name = unique('ivy');
  await page.goto('/play/tic-tac-toe?mode=online');
  const pace = page.getByRole('group', { name: 'When to play' });
  await expect(pace).toContainText('Turn-based');
  await expect(pace).toContainText('Up to 3 days a turn');
  await expect(pace.getByRole('button')).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  await button(page, 'Invite a friend').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/By continuing/)).toBeVisible();
  await dialog.getByLabel('Your name').fill(name);
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Make the first move')).toBeVisible();
  await expect(await gameAction(page, 'Cancel invite')).toBeVisible();
  await page.keyboard.press('Escape');
  await cell(page, 1, 1).click();
  await expect(page.getByText('Now invite a friend')).toBeVisible();

  const context = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  const other = await context.newPage();
  await join(other, page.url(), unique('jo'), 'Accept invite');
  await cell(other, 2, 2).click();
  await expect(cell(page, 2, 2)).toHaveAccessibleName(/O$/);

  await page.goto('/play/hearts?mode=online');
  await page.getByRole('button', { name: 'Invite friends', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Players 1 of 4' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Players' })).toContainText('Guest · Host');
  await expect(button(page, 'Cancel invite')).toBeVisible();
  await context.close();
});
