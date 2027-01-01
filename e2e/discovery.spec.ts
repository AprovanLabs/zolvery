import { expect, type Page, test } from '@playwright/test';
import {
  cleanUp,
  finish,
  fits,
  invite,
  listable,
  maker,
  moderator,
  openPanel,
  publish,
  release,
  signIn,
  source,
  unique,
} from './people';

const shelf = (page: Page, name: string) =>
  page.locator('section.section', { has: page.getByRole('heading', { name, exact: true }) });

test('browses by category, filters, sorts, and keeps it in the address @phone', async ({
  page,
}) => {
  await page.goto('/');
  const tabs = page.getByRole('group', { name: 'Filter games' });
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await tabs.getByRole('button', { name: 'Cards' }).click();
  await expect(page).toHaveURL(/category=cards/);
  const rows = page.locator('.rows .row');
  await expect(page.locator('.rows a[href="/play/hearts"]')).toBeVisible();
  await expect(page.locator('.rows a[href="/play/chess"]')).toHaveCount(0);
  expect(await fits(page)).toBe(true);

  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Over 20 min' }).click();
  await dialog.getByRole('button', { name: 'A–Z' }).click();
  await dialog.getByRole('button', { name: /^Show \d+ games?$/ }).click();
  await expect(page.locator('.rows a[href="/play/blackjack"]')).toHaveCount(0);
  await page.reload();
  await expect(rows.first()).toContainText('Over 20 min');
  await expect(tabs.getByRole('button', { name: 'Cards' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Remove Over 20 min' }).click();
  await expect(page.locator('.rows a[href="/play/blackjack"]')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.featured')).toBeVisible();

  // No game belongs to this collection, whatever the catalog holds.
  await page.goto('/?category=dice&players=5&collection=nothing-here');
  await expect(page.getByText('No games found')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/all=1/);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('.featured')).toBeVisible();
});

test('finds a game by another name and suggests similar ones @phone', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByLabel('Search games').fill('noughts and crosses');
  await page.locator('.rows a[href="/play/tic-tac-toe"]').click();
  const like = page.locator('section.section', {
    has: page.getByRole('heading', { name: /^Similar games/ }),
  });
  await expect(like.locator('.row').first()).toBeVisible();
  expect(await fits(page)).toBe(true);
  const next = await like.locator('a.row').first().getAttribute('href');
  await like.locator('a.row').first().click();
  await expect(page).toHaveURL(new RegExp(`${next}$`));
  await openPanel(page);
  await page.locator('.game-details').getByRole('link', { name: 'Board', exact: true }).click();
  await expect(page).toHaveURL(/\/browse\/board$/);
});

test('jumps from a game to others with the same tag and back @phone', async ({ page }) => {
  await page.goto('/play/even-keel');
  const tags = page.getByRole('navigation', { name: 'More like this' });
  await expect(tags.getByRole('link')).toHaveText(['Social deduction', 'Trick-taking', 'Cards']);
  expect(await fits(page)).toBe(true);

  await tags.getByRole('link', { name: 'Social deduction', exact: true }).click();
  await expect(page).toHaveURL(/\/browse\/social-deduction$/);
  await expect(page.getByRole('heading', { name: 'Social deduction', level: 2 })).toBeVisible();
  await expect(page.locator('.rows a[href="/play/mafia"] .row-about')).toBeVisible();
  expect(await fits(page)).toBe(true);
  const narrow = page.getByRole('group', { name: 'Narrow the list' });
  await narrow.getByRole('button', { name: '3 players' }).click();
  await expect(page).toHaveURL(/social-deduction\?players=3$/);
  await expect(page.locator('.rows a[href="/play/mafia"]')).toHaveCount(0);
  await narrow.getByRole('button', { name: 'All' }).click();

  await page.locator('.rows a[href="/play/mafia"]').click();
  await expect(tags.getByRole('link', { name: 'Party' })).toBeVisible();
  await page.locator('.topbar a.back').click();
  await expect(page).toHaveURL(/\/browse\/social-deduction$/);
  await page.locator('.topbar a.back').click();
  await expect(page).toHaveURL(/\/play\/even-keel$/);

  await page.getByRole('link', { name: 'See all similar games' }).click();
  await expect(page.getByRole('heading', { name: /Games like Even Keel/ })).toBeVisible();
  await expect(page.locator('.rows a[href="/play/mafia"]')).toBeVisible();

  await page.goto('/?tag=social-deduction');
  await expect(page.getByRole('button', { name: 'Remove Social deduction' })).toBeVisible();
  await page.goto('/browse/nothing-here');
  await expect(page.getByText('Nothing here')).toBeVisible();
});

test('returns to the same place in a long list @phone', async ({ page }) => {
  await page.goto('/browse/logic');
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'A–Z' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Show/ }).click();
  const row = page.locator('.rows a.row').nth(20);
  await row.scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(300);
  await row.click();
  await expect(page).toHaveURL(/\/play\//);
  await page.locator('.topbar a.back').click();
  await expect(page).toHaveURL(/\/browse\/logic\?sort=az$/);
  await expect
    .poll(() => page.evaluate((was) => Math.abs(window.scrollY - was), y))
    .toBeLessThan(80);
});

test('understands everyday searches and offers matching tags @phone', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Popular tags' })).toBeVisible();
  const box = page.getByLabel('Search games');
  await box.fill('sudko');
  await expect(page.locator('.rows a[href="/play/sudoku"]')).toBeVisible();
  await box.fill('qqqqxxxx');
  await expect(page.getByRole('navigation', { name: 'Categories' })).toBeVisible();
  await box.fill('games for 6 players');
  await expect(page.locator('.rows a[href="/play/above-your-eyes"]')).toContainText('2–8 players');
  await box.fill('hidden roles');
  await page
    .getByRole('navigation', { name: 'Matching groups' })
    .getByRole('link', { name: /Social deduction/ })
    .click();
  await expect(page).toHaveURL(/\/browse\/social-deduction$/);
});

test('picks games on this device and remembers dismissals @phone', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('zolvery.recent', JSON.stringify(['hearts']));
  });
  await page.goto('/');
  const picks = shelf(page, 'For you');
  await expect(picks).toContainText('Because you played Hearts');
  expect(await fits(page)).toBe(true);
  const drop = picks.getByRole('button', { name: /^Not interested in/ }).first();
  const label = (await drop.getAttribute('aria-label'))!;
  const same = picks.getByRole('button', { name: label, exact: true });
  await drop.click();
  await expect(same).toHaveCount(0);
  await picks.getByRole('button', { name: 'Undo' }).click();
  await expect(same).toBeVisible();
  await same.click();
  await page.reload();
  await expect(picks).toContainText('Because you played Hearts');
  await expect(same).toHaveCount(0);
});

test('lists a game without details and confirms what its maker proposes @phone', async ({
  page,
  baseURL,
  browser,
}) => {
  await maker(page, baseURL!);
  const name = unique('Plain');
  const { id, slug } = await publish(page, { 'game.tsx': source(name) });
  await page.goto('/?sort=newest');
  await expect(page.locator(`.rows a[href="/play/${slug}"]`)).toContainText('1 player');

  await page.goto(`/make/${id}`);
  await page.getByRole('button', { name: 'Versions' }).click();
  await page.getByRole('button', { name: 'Describe this game' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Logic', exact: true }).click();
  await dialog.getByRole('button', { name: 'Under 5 min' }).click();
  await dialog.getByRole('button', { name: 'Relaxing' }).click();
  await dialog.getByRole('button', { name: 'Paths', exact: true }).click();
  await dialog.getByRole('button', { name: 'More tags' }).click();
  await dialog.getByLabel('Find a tag').fill('traitor');
  await dialog.getByRole('button', { name: 'Social deduction' }).click();
  await dialog.getByRole('switch', { name: /A group shares one device/ }).check();
  await dialog.getByLabel('Most players').fill('6');
  await dialog.getByLabel('Other names').fill('see www.example.com');
  await dialog.getByRole('button', { name: 'Send for review' }).click();
  await expect(dialog.getByRole('alert')).toContainText("can't hold links");
  await dialog.getByLabel('Other names').fill(`alias${slug}`);
  await dialog.getByRole('button', { name: 'Send for review' }).click();
  await expect(page.getByText('Waiting for a reviewer.')).toBeVisible();
  expect((await (await page.request.get(`/api/games/${slug}`)).json()).meta).toBeUndefined();

  const mod = await moderator(baseURL!);
  const other = await (await browser.newContext({ baseURL })).newPage();
  await other.context().addCookies((await mod.storageState()).cookies);
  await mod.dispose();
  await other.goto('/moderation/reviews');
  const card = other.getByRole('article', { name: `Listing: ${name}` });
  await expect(card).toContainText('Paths, Social deduction, Relaxing');
  await expect(card).toContainText('2–6 players');
  await card.getByRole('button', { name: 'Confirm details' }).click();
  await expect(card).toHaveCount(0);

  await other.goto(`/play/${slug}`);
  await openPanel(other);
  await other.getByRole('button', { name: 'Catalog listing' }).click();
  await other.getByLabel('Collections').fill(`Shelf ${name}`);
  await other.getByRole('button', { name: 'Save listing' }).click();
  await expect(other.getByRole('dialog', { name: 'Catalog listing' })).toHaveCount(0);
  await other.context().close();

  await page.goto(`/?q=alias${slug}`);
  await expect(page.locator(`.rows a[href="/play/${slug}"]`)).toContainText(
    '2–6 players · Under 5 min',
  );
  await page.goto(`/?collection=${encodeURIComponent(`Shelf ${name}`)}`);
  await expect(page.locator('.rows .row')).toHaveCount(1);
  await cleanUp(page);
});

test('keeps a private game out of the catalog until a reviewer approves its listing @phone', async ({
  page,
  baseURL,
  browser,
}) => {
  test.setTimeout(60_000);
  await maker(page, baseURL!);
  const name = unique('Hushed');
  const code = source(name).replace('setup:', "bot: () => ['tap'],\n  setup:");
  const { id, slug } = await release(page, listable(code));
  const row = `.rows a[href="/play/${slug}"]`;

  await page.goto('/?sort=newest');
  await expect(
    page.locator('section.section', { hasText: 'Shared with you' }).locator(row),
  ).toBeVisible();
  await expect(page.locator(row)).toHaveCount(1);
  await page.goto(`/?q=${name}`);
  await expect(page.getByText('No games found')).toBeVisible();
  await page.goto(`/play/${slug}`);
  await expect(page.locator('.play-notice')).toBeVisible();
  await expect(shelf(page, 'Similar games')).toHaveCount(0);

  const context = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  const mod = await context.newPage();
  await signIn(mod.request, unique('fan'));
  await invite(page, slug, mod.request);
  await finish(mod.request, slug);
  expect((await mod.request.post(`/api/games/${slug}/rating`, { data: { up: true } })).ok()).toBe(
    true,
  );

  await page.goto(`/review/submit/${id}`);
  const mine = shelf(page, 'Catalog listing');
  await mine.getByRole('button', { name: 'Describe this game' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Logic', exact: true }).click();
  await dialog.getByRole('button', { name: 'Under 5 min' }).click();
  await dialog.getByRole('button', { name: 'Save details' }).click();
  await expect(mine).toContainText('A reviewer confirms these with the game.');
  expect(await fits(page)).toBe(true);
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await expect(page.getByText('Submitted for review')).toBeVisible({ timeout: 20_000 });
  await expect(mine).toContainText('Under 5 min');

  await context.clearCookies();
  await signIn(mod.request, 'e2e-mod');
  const sub = (await (await page.request.get(`/api/maker/games/${id}/review`)).json()).latest;
  await mod.goto(`/review/${sub.id}`);
  const theirs = shelf(mod, 'Catalog listing');
  await expect(theirs).toContainText('Approving the game confirms these details.');
  await expect(shelf(mod, 'Ratings from testing')).toContainText('100% of 1 rating');
  expect(await fits(mod)).toBe(true);
  for (const box of await mod.getByRole('checkbox').all()) await box.check();
  // A change the reviewer hasn't seen is shown before it can be approved.
  await page.request.post(`/api/discovery/games/${id}`, {
    data: { meta: { category: 'logic', length: 'quick', tags: ['relaxing'] } },
  });
  await mod.getByRole('button', { name: 'Approve and list' }).click();
  await expect(theirs).toContainText('Relaxing');
  await mod.getByRole('button', { name: 'Approve and list' }).click();
  await expect(mod.locator('.rv-standing')).toContainText('Approved');
  await expect(theirs).toContainText('Relaxing');
  await expect(theirs).not.toContainText('Approving');
  await context.close();

  await page.goto(`/?q=${name}`);
  await expect(page.locator(row)).toContainText('Under 5 min');
  await cleanUp(page);
});
