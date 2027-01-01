import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { fits, reconfigure, seatTwo } from './people';

const hand = (game: FrameLocator) => game.getByRole('group', { name: 'Your hand' });
const mine = (game: FrameLocator) => game.locator('.z-status[data-turn]');
const next = (game: FrameLocator) => game.getByRole('button', { name: /^Start round/ });
const show = (game: FrameLocator) => game.getByRole('button', { name: 'Show', exact: true });

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/dhumbal?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(hand(game).locator('.z-card')).toHaveCount(5);
  expect(await fits(page)).toBe(true);
  return { game, errors };
}

const held = (game: FrameLocator) =>
  game
    .locator('.z-hand button')
    .evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')).join());

/** Throws the highest card and draws, or takes the first discard. */
async function act(game: FrameLocator, take = false) {
  await expect(game.getByRole('button', { name: /^Deck: / })).toBeEnabled({ timeout: 15_000 });
  const before = await held(game);
  await hand(game)
    .locator('button')
    .last()
    .click({ position: { x: 12, y: 40 } });
  if (take)
    await game
      .getByRole('button', { name: /^Take: / })
      .first()
      .click();
  else await game.getByRole('button', { name: 'Throw and draw' }).click();
  await expect.poll(() => held(game)).not.toBe(before);
}

test('plays Dhumbal against the bot @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors } = await open(page);
  await expect(game.getByText('Round 1 of 5')).toBeVisible();
  await expect(game.getByRole('button', { name: 'Throw and draw' })).toBeDisabled();
  await game.getByRole('button', { name: /^Deck: / }).click();
  await expect(game.getByRole('status')).toHaveText('Choose cards to throw first.');
  await act(game);
  await expect(mine(game).or(next(game))).toBeVisible({ timeout: 15_000 });
  if (await next(game).count()) await next(game).click();
  await act(game, true);
  expect(errors).toEqual([]);
});

test('shows a hand and goes on to the next round', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors } = await open(page);
  await reconfigure(page, 'Show at', '10');
  await expect(game.getByText('Show at 10 or fewer')).toBeVisible();
  for (let i = 0; i < 20; i++) {
    await expect(mine(game).or(next(game))).toBeVisible({ timeout: 15_000 });
    if (await next(game).count()) break;
    if (await show(game).isEnabled()) {
      await show(game).click();
      break;
    }
    await act(game);
  }
  await expect(game.getByRole('list', { name: 'Hands shown' }).locator('li')).toHaveCount(2);
  await next(game).click();
  await expect(game.getByText('Round 2 of 5')).toBeVisible();
  await expect(hand(game).locator('.z-card')).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('plays Dhumbal at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'dhumbal', false, true);
  await expect(away.getByRole('status')).toHaveText('Waiting…');
  await act(host);
  await act(away, true);
  await expect(mine(host)).toBeVisible();
  await close();
});
