import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/sidegift?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const cards = (game: FrameLocator) => game.getByRole('button', { name: /Gives away/ });
const live = (game: FrameLocator) => game.locator('.g-ring[data-live]');

test('takes and gives against the bot in Sidegift @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toHaveText('Your turn. Take any card. The next one clockwise goes to Bot.');
  await expect(cards(game)).toHaveCount(16);
  const card = cards(game).nth(3);
  if (isMobile) await card.tap();
  else await card.hover();
  await expect(status).toContainText(/You take \d+. and Bot gets \d+/);
  await expect(game.locator('[data-role="give"]')).toHaveAttribute('data-at', '4');
  await expect(cards(game)).toHaveCount(16);
  if (isMobile) {
    await expect(status).toContainText('Tap again.');
    await card.tap();
  } else await card.click();
  await page.mouse.move(0, 0);
  await expect(cards(game)).toHaveCount(12, { timeout: 10_000 });
  await expect(status).toContainText(/Bot took .* and you got .*Your turn\./);
  expect(errors).toEqual([]);
});

test('finishes Sidegift by keyboard between two people', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(status).toContainText("Player 1's turn.");
  await cards(game).first().focus();
  await page.keyboard.press('ArrowLeft');
  await expect(cards(game).last()).toBeFocused();
  await expect(game.locator('[data-role="give"]')).toHaveAttribute('data-at', '0');

  const round = async () => {
    for (let n = 16; n > 0; n -= 2) {
      await expect(cards(game)).toHaveCount(n);
      await page.keyboard.press('ArrowRight');
      await expect(game.locator('[data-role="take"]')).toHaveCount(1);
      await page.keyboard.press('Enter');
    }
  };
  await round();
  await expect(status).toContainText('Player 2 starts the next round.');
  const next = game.getByRole('button', { name: 'Next round' });
  await expect(next).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(game.getByText('Round 2 of 2')).toBeVisible();
  await expect(status).toContainText('Player 2 takes');
  await round();
  await expect(status).toContainText(/\d+ to \d+ after two rounds/);
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(game.getByText('Round 1 of 2')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Sidegift at an online table', async ({ page, browser, baseURL }) => {
  const t = await seatTwo(page, browser, baseURL!, 'sidegift');
  await expect(t.away.getByRole('status')).toHaveText(`${t.ada} is playing…`);
  await cards(t.away).first().click();
  await expect(cards(t.away)).toHaveCount(16);
  await cards(t.host).first().click();
  await expect(t.away.getByRole('status')).toContainText(`${t.ada} took`);
  await expect(t.away.locator('.g-tally').last()).toHaveAttribute('aria-label', 'Your suits');
  await live(t.away)
    .getByRole('button', { name: /Gives away/ })
    .first()
    .click();
  await expect(t.host.getByRole('status')).toContainText(`${t.bo} took`);
  await t.close();
});
