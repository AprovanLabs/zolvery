import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/mancala?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const pit = (game: FrameLocator, at: number) => game.locator(`[data-at="${at}"]`);

test('sows against the bot in Mancala @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toHaveText('Your turn. Pick a pit to sow.');
  await expect(game.getByRole('img', { name: 'Your store, 0 stones' })).toBeVisible();

  // The opponent's pits can't be sown.
  await pit(game, 8).click({ force: true });
  await expect(pit(game, 8)).toHaveAccessibleName("Bot's pit 2, 4 stones");

  await pit(game, 2).click();
  await expect(status).toHaveText('Go again.');
  await expect(game.getByRole('img', { name: 'Your store, 1 stone' })).toBeVisible();
  await expect(pit(game, 2)).toHaveAttribute('aria-disabled', 'true');

  await pit(game, 0).click();
  await expect(status).toHaveText(/^(Your turn\.|You captured|Bot captured)/, { timeout: 10_000 });
  await expect(game.locator('[data-live]').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Mancala by keyboard between two people', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await page.getByLabel('Opponent').selectOption('person');
  await expect(status).toHaveText("Player 1's turn. Pick a pit to sow.");

  await pit(game, 1).focus();
  await page.keyboard.press('ArrowRight');
  await expect(pit(game, 2)).toBeFocused();
  await expect(status).toHaveText('Lands in your store for another turn.');
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('Player 1, go again.');

  await page.keyboard.press('1');
  await expect(status).toHaveText("Player 2's turn. Pick a pit to sow.");
  await page.keyboard.press('3');
  await expect(status).toHaveText('Player 2, go again.');
  expect(errors).toEqual([]);
});

test('finishes a game of Mancala', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors, status } = await open(page);
  await page.getByLabel('Opponent').selectOption('person');
  await expect(status).toContainText("Player 1's turn");
  const again = page.getByRole('button', { name: 'Play again' });
  const frame = page.frames()[1];
  for (let i = 0; i < 400 && !(await again.isVisible()); i++) {
    // The board changes under the pointer, so press whichever pit is live now.
    await frame.evaluate(() => {
      const live = document.querySelectorAll<HTMLElement>('[data-live]');
      live[live.length - 1]?.click();
    });
    await page.waitForTimeout(40);
  }
  await expect(page.getByText(/Player [12] won|It's a draw/)).toBeVisible();
  await again.click();
  await expect(pit(game, 0)).toHaveAccessibleName(/4 stones/);
  expect(errors).toEqual([]);
});

test('plays Mancala at an online table', async ({ page, browser, baseURL }) => {
  const ada = unique('ada');
  const bo = unique('bo');
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, ada);
  await signIn(guest.request, bo);

  await page.goto('/play/mancala?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();

  const host = page.frameLocator('iframe');
  const away = guest.frameLocator('iframe');
  await expect(away.getByRole('status')).toHaveText(`${ada} is playing…`);
  // Each player sits at the bottom.
  const mine = (await pit(away, 7).boundingBox())!;
  const theirs = (await pit(away, 0).boundingBox())!;
  expect(mine.y).toBeGreaterThan(theirs.y);

  await pit(host, 0).click();
  await expect(away.getByRole('status')).toHaveText('Your turn. Pick a pit to sow.');
  await pit(away, 7).click();
  await expect(pit(host, 7)).toHaveAccessibleName(`${bo}'s pit 1, 0 stones`);
  await other.close();
});
