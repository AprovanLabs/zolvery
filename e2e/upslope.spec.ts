import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, signIn, unique } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/upslope?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const stack = (game: FrameLocator, at: number) => game.locator(`[data-at="${at}"]`);

test('climbs against the bot in Upslope @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toHaveText('Your turn. Take any top tile.');
  const label = (await stack(game, 0).getAttribute('aria-label'))!;
  const tile = label.match(/take (\d+)/)![1];
  await stack(game, 0).click();
  await expect(game.getByRole('region', { name: 'Your climb' })).toContainText(tile);
  await expect(game.getByRole('region', { name: "Bot's climb" }).getByRole('listitem')).toHaveCount(
    1,
    { timeout: 10_000 },
  );
  await expect(game.locator('[data-live]')).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('finishes Upslope by keyboard between two people', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(status).toHaveText("Player 1's turn. Take any top tile.");

  await stack(game, 0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(stack(game, 1)).toBeFocused();
  await expect(status).toContainText('Scores');
  await page.keyboard.press('Enter');
  const second = game.getByRole('region', { name: "Player 2's climb" });
  await expect(
    game.getByRole('region', { name: "Player 1's climb" }).getByRole('listitem'),
  ).toHaveCount(1);

  let n = 1;
  for (let i = 1; i <= 5; i++) {
    for (let j = i === 2 ? 1 : 0; j < 4; j++) {
      await page.keyboard.press(String(i));
      n++;
      if (n < 20) await expect(game.locator('.u-climb li[aria-label]')).toHaveCount(n);
    }
  }
  await expect(second.getByRole('listitem')).toHaveCount(10);
  await expect(page.getByText(/Player [12] won|It's a draw/)).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toHaveText("Player 1's turn. Take any top tile.");
  expect(errors).toEqual([]);
});

test('plays Upslope at an online table', async ({ page, browser, baseURL }) => {
  const ada = unique('ada');
  const bo = unique('bo');
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, ada);
  await signIn(guest.request, bo);

  await page.goto('/play/upslope?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();

  const host = page.frameLocator('iframe');
  const away = guest.frameLocator('iframe');
  await expect(away.getByRole('status')).toHaveText(`${ada} is playing…`);
  // Each player's climb sits at the bottom.
  await expect(away.getByRole('region').last()).toHaveAccessibleName('Your climb');
  await stack(host, 2).click();
  await expect(away.getByRole('status')).toContainText(`${ada} scored`);
  await stack(away, 2).click();
  await expect(host.getByRole('status')).toContainText(`${bo} scored`);
  await other.close();
});
