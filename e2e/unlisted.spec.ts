import { expect, type Page, test } from '@playwright/test';
import {
  cleanUp,
  fits,
  idOf,
  list,
  maker,
  openPanel,
  publish,
  release,
  signIn,
  source,
  unique,
} from './people';

test.afterEach(({ page }) => cleanUp(page));

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });

test('a moderator unlists and relists a game @phone', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const author = await maker(page, baseURL!);
  const name = unique('Shelved');
  const { slug } = await publish(page, { 'game.tsx': source(name) });
  const open = async (code?: string) => {
    const context = await browser.newContext({ baseURL, viewport: page.viewportSize() });
    const p = await context.newPage();
    if (code) await signIn(p.request, code);
    return p;
  };
  const mod = await open('e2e-mod');
  const player = await open(unique('pl'));
  const row = (p: Page) => p.locator(`a[href="/play/${slug}"]`);
  const notice = (p: Page) => p.locator('.play-notice');

  await player.goto(`/?q=${name}`);
  await row(player).first().click();
  await openPanel(player);
  await expect(player.locator('.game-details').getByText('Made by')).toBeVisible();
  await expect(button(player, 'Unlist')).toHaveCount(0);

  await mod.goto(`/play/${slug}`);
  await openPanel(mod);
  await button(mod, 'Unlist').click();
  const ask = mod.getByRole('dialog', { name: 'Unlist this game?' });
  await expect(ask).toBeVisible();
  // Escape closes only the question on top.
  await mod.keyboard.press('Escape');
  await expect(ask).toHaveCount(0);
  await button(mod, 'Unlist').click();
  expect(await fits(mod)).toBe(true);
  await button(mod, 'Unlist game').click();
  await expect(notice(mod)).toContainText(`Unlisted · Only moderators and ${author} can see this`);
  expect(await fits(mod)).toBe(true);

  await player.goto(`/?q=${name}`);
  await expect(player.getByText('No games found')).toBeVisible();
  await player.goto(`/play/${slug}`);
  await expect(player.getByText('Game not found')).toBeVisible();
  const visitor = await open();
  for (const path of [`/play/${slug}`, `/embed/${slug}`]) {
    await visitor.goto(path);
    await expect(visitor.getByText('Game not found')).toBeVisible();
  }

  await page.goto(`/play/${slug}`);
  await expect(notice(page)).toContainText('A moderator hid this from players');
  await expect(button(page, 'Relist')).toHaveCount(0);
  await page.goto('/make');
  await expect(page.getByText('Unlisted by a moderator')).toBeVisible();

  // A private game beside it shows that the home page has loaded its private games.
  const kept = await release(page, { 'game.tsx': source(unique('Kept')) });
  const beside = (p: Page) => p.locator(`a[href="/play/${kept.slug}"]`);
  await page.goto('/');
  await expect(beside(page)).toBeVisible();
  const shared = mod.waitForResponse('**/api/shared');
  await mod.goto('/');
  await (await shared).finished();
  await expect(mod.locator('a[href^="/play/"]').first()).toBeVisible();
  for (const p of [page, mod]) {
    await expect(p.getByText('Unlisted games')).toHaveCount(0);
    await expect(row(p)).toHaveCount(0);
  }
  await mod.goto(`/?q=${name}`);
  await expect(mod.getByText('No games found')).toBeVisible();

  await mod.goto('/moderation/catalog');
  const shelf = mod.locator('section.section', { hasText: 'Unlisted games' });
  await expect(row(mod)).toContainText(name);
  expect(await fits(mod)).toBe(true);
  await shelf.locator(`a[href="/play/${slug}"]`).click();
  const board = mod.frameLocator('.game-frame iframe');
  await board.getByRole('button', { name: 'Tap' }).click();
  await expect(board.getByText('Taps: 1')).toBeVisible();

  await notice(mod).getByRole('button', { name: 'Relist' }).click();
  await button(mod, 'Relist game').click();
  await expect(mod.locator('.game-frame[data-ready]')).toBeVisible();
  await expect(notice(mod)).not.toContainText('Unlisted');
  await player.goto(`/?q=${name}`);
  await expect(row(player).first()).toBeVisible();

  await mod.request.post(`/api/games/${slug}/unlisted`, { data: { on: true } });
  await mod.goto('/moderation/catalog');
  expect(await fits(mod)).toBe(true);
  await button(mod, `Relist ${name}`).click();
  await expect(button(mod, `Relist ${name}`)).toHaveCount(0);
  expect((await player.request.get(`/api/games/${slug}`)).ok()).toBe(true);

  // A game hidden through moderation leaves its maker's profile too.
  const profile = `/players/${await idOf(page.request)}`;
  await mod.goto(profile);
  await expect(row(mod)).toBeVisible();
  await list(page.request, kept.slug);
  const target = { kind: 'game', game: slug };
  await mod.request.post('/api/moderation/act', { data: { target, hidden: true } });
  await mod.reload();
  await expect(beside(mod)).toBeVisible();
  await expect(row(mod)).toHaveCount(0);
  await mod.request.post('/api/moderation/act', { data: { target, hidden: false } });

  for (const p of [mod, player, visitor]) await p.context().close();
});
