import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { fits, reconfigure, seatTwo } from './people';

const hand = (game: FrameLocator) => game.getByRole('group', { name: 'Your hand' });
const ready = (game: FrameLocator) => hand(game).locator('button:enabled');
const next = (game: FrameLocator) => game.getByRole('button', { name: /^Start round/ });
const choice = (game: FrameLocator) => game.getByRole('group', { name: 'Count it as' });

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/ninety-nine?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(hand(game).locator('.z-card')).toHaveCount(3);
  expect(await fits(page)).toBe(true);
  return { game, errors };
}

/** Plays the highest card it can, counting as much as it may. */
async function act(game: FrameLocator) {
  const card = ready(game).last();
  await expect(card).toBeVisible({ timeout: 15_000 });
  const name = (await card.getAttribute('aria-label'))!;
  const two = (await game.locator('.nn-effects > span').allTextContents()).filter(
    (t) => t !== 'Over 99',
  );
  await card.click();
  if (two[two.length - 1].includes('/')) await choice(game).getByRole('button').last().click();
  await expect(hand(game).getByLabel(name, { exact: true })).toHaveCount(0);
}

test('plays Ninety-Nine against the bot @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors } = await open(page);
  await expect(game.getByText('Round 1 of 5')).toBeVisible();
  await expect(game.locator('.nn-effects > span')).toHaveCount(3);
  await act(game);
  await expect(ready(game).first().or(next(game))).toBeVisible({ timeout: 15_000 });
  if (!(await next(game).count())) await act(game);
  expect(errors).toEqual([]);
});

test('finishes a round and starts the next', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors } = await open(page);
  await reconfigure(page, 'Rounds', '8');
  await expect(game.getByText('Round 1 of 8')).toBeVisible();
  for (let i = 0; i < 80; i++) {
    await expect(ready(game).first().or(next(game))).toBeVisible({ timeout: 15_000 });
    if (await next(game).count()) break;
    await act(game);
  }
  await expect(game.getByRole('status')).toContainText(/nothing to play|out of cards/);
  await next(game).click();
  await expect(game.getByText('Round 2 of 8')).toBeVisible();
  await expect(hand(game).locator('.z-card')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('plays Ninety-Nine at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'ninety-nine', false, true);
  await expect(away.getByRole('status')).toHaveText('Waiting…');
  await act(host);
  await act(away);
  await expect(ready(host).first()).toBeVisible();
  expect(await host.locator('.nn-total b').textContent()).toBe(
    await away.locator('.nn-total b').textContent(),
  );
  await close();
});
