import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure } from './people';

const cards = (game: FrameLocator) =>
  game.getByRole('group', { name: 'Your hand' }).locator('.z-card');
const mine = (game: FrameLocator) => game.locator('.z-status[data-turn]');
const tap = { position: { x: 10, y: 30 } };

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/higher-hand?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(cards(game)).toHaveCount(13);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors };
}

test('plays Higher Hand against bots @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors } = await open(page);
  const auto = game.getByRole('switch', { name: 'Auto-pass' });
  await auto.click();
  await expect(auto).toHaveAttribute('aria-checked', 'false');

  await expect(mine(game)).toHaveText('Your turn. Choose cards to lead.');
  const play = game.getByRole('button', { name: /^Play/ });
  await expect(play).toBeDisabled();
  await cards(game).first().click(tap);
  await expect(play).toBeEnabled();
  await game.getByRole('button', { name: 'Clear' }).click();
  await expect(play).toBeDisabled();
  await cards(game).first().click(tap);
  await play.click();
  await expect(cards(game)).toHaveCount(12);

  for (let i = 0; i < 4; i++) {
    await expect(mine(game)).toBeVisible({ timeout: 15_000 });
    if (await game.getByRole('button', { name: /^Deal hand/ }).count()) break;
    const open = game.locator('.z-hand button:enabled');
    const before = await cards(game).count();
    const pass = game.getByRole('button', { name: 'Pass', exact: true });
    const leading = !(await pass.count());
    if (leading || ((await open.count()) && i !== 2)) {
      await open.first().click(tap);
      await expect(play).toBeEnabled();
      await play.click();
      await expect.poll(() => cards(game).count()).toBeLessThan(before);
    } else {
      await pass.click();
      await expect(pass.and(game.locator(':enabled'))).toHaveCount(0);
    }
  }
  expect(errors).toEqual([]);
});

test('offers four players and a single hand', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Players', '4');
  await expect(game.getByText('Hand 1 of 4')).toBeVisible();
  await reconfigure(page, 'Length', 'one');
  await expect(game.getByText('One hand', { exact: true })).toBeVisible();
  await game.getByText('How to play').click();
  await expect(game.getByText('Everyone else passes')).toBeVisible();
  expect(errors).toEqual([]);
});
