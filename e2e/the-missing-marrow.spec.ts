import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { choose, reconfigure, signIn, unique } from './people';

const stalls = (game: FrameLocator) => game.getByRole('group', { name: 'Stalls around the green' });
const crowd = (game: FrameLocator) => game.getByRole('group', { name: 'Villagers' });
const can = '[data-can]';
const solve = (game: FrameLocator) => game.getByRole('button', { name: 'Solve', exact: true });
const rivals = (game: FrameLocator) =>
  game.getByRole('group', { name: 'Ask a player' }).getByRole('button');
const status = (game: FrameLocator) => game.getByRole('status');

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/the-missing-marrow?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(stalls(game).getByRole('button')).toHaveCount(8);
  return { game, errors };
}

const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);

async function ask(game: FrameLocator, rival = 0) {
  await stalls(game).locator(can).first().click();
  await crowd(game).locator(`${can}[data-state="open"]`).first().click();
  await expect(status(game)).toContainText('Who will you ask');
  await rivals(game).nth(rival).click();
}

test('asks around and solves the mystery @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors } = await open(page);
  await expect(crowd(game).getByRole('button')).toHaveCount(9);
  await expect(game.getByRole('button', { name: /in your hand/ })).toHaveCount(5);
  await expect(stalls(game).locator(can)).toHaveCount(5);
  await expect(rivals(game).first()).toBeDisabled();

  await ask(game);
  await expect(game.locator('.mm-mid')).toHaveAttribute('aria-label', /You ask/);
  await expect(solve(game)).toBeVisible();

  await game.getByText('All notes').click();
  await expect(game.getByRole('table').getByRole('row')).toHaveCount(13);
  await game.getByText('All notes').click();

  const guess = game.getByRole('button', { name: /^Guess/ });
  await solve(game).click();
  await expect(guess).toBeVisible();
  await game.getByRole('button', { name: 'Back' }).click();
  await expect(solve(game)).toBeVisible();

  const again = page.getByRole('button', { name: 'Play again' });
  for (let i = 0; i < 12; i++) {
    await expect
      .poll(
        async () => (await again.count()) + (await solve(game).count()) + (await guess.count()),
        { timeout: 20_000 },
      )
      .toBeGreaterThan(0);
    if (await again.count()) break;
    if (await solve(game).count()) await solve(game).click();
    const where = stalls(game).locator(can);
    const who = crowd(game).locator(can);
    search: for (let a = 0; a < (await where.count()); a++)
      for (let b = 0; b < (await who.count()); b++) {
        await where.nth(a).click();
        await who.nth(b).click();
        if (await guess.isEnabled()) break search;
      }
    await guess.click();
    await expect(guess).toBeHidden();
  }
  await expect(again).toBeVisible();
  await expect(status(game)).toContainText('took the marrow');
  await expect(game.locator('.mm-card[data-state="found"]')).toHaveCount(2);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('seats six and plays by keyboard @phone', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Players', '6');
  await expect(game.locator('.z-seat')).toHaveCount(6);
  await expect(crowd(game).getByRole('button')).toHaveCount(6);
  await expect(rivals(game)).toHaveCount(5);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  const who = crowd(game).locator(can).first();
  await who.focus();
  await page.keyboard.press('Enter');
  await expect(who).toHaveAttribute('aria-pressed', 'true');
  await expect(status(game)).toContainText('Now pick a stall');
  await solve(game).focus();
  await page.keyboard.press('Enter');
  await expect(game.getByRole('button', { name: 'Back' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(solve(game)).toBeVisible();
  expect(errors).toEqual([]);
});

test('two people play with a computer player at an online table', async ({
  page,
  browser,
  baseURL,
}) => {
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  const bo = unique('bo');
  await signIn(page.request, unique('ada'));
  await signIn(guest.request, bo);
  await page.goto('/play/the-missing-marrow?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await choose(page, 'Computer players', 'medium');
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();
  await expect(page.getByText(bo).first()).toBeVisible();
  await page.getByRole('button', { name: 'Start with 1 computer player' }).click();

  const views = [page.frameLocator('iframe'), guest.frameLocator('iframe')];
  for (const v of views)
    await expect(v.getByRole('button', { name: /in your hand/ })).toHaveCount(5);
  await expect
    .poll(async () => (await solve(views[0]).count()) + (await solve(views[1]).count()), {
      timeout: 20_000,
    })
    .toBe(1);
  const [asker, watcher] = (await solve(views[0]).count()) ? views : [views[1], views[0]];
  await stalls(asker).locator(can).first().click();
  await crowd(asker).locator(can).first().click();
  await rivals(asker).and(asker.locator('button:not([title^="Bot"])')).click();
  await expect(asker.locator('.mm-mid')).toHaveAttribute('aria-label', /^You ask/);
  await expect(watcher.locator('.mm-mid')).toHaveAttribute('aria-label', /asks/);
  await other.close();
});
