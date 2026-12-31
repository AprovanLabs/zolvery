import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/five-scales?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const scale = (game: FrameLocator, at: number) => game.locator(`[data-at="${at}"]`);
const next = async (game: FrameLocator, at: number) =>
  (await scale(game, at).getAttribute('aria-label'))!.match(/Take (\d+)/)![1];

test('weighs in against the bot in Five Scales @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toHaveText('Your turn. Take the first weight at any scale.');
  const w = await next(game, 4);
  await scale(game, 4).click();
  await expect(scale(game, 4)).toHaveAccessibleName(new RegExp(`You ${w},`));
  await page.mouse.move(0, 0);
  await expect(status).toContainText(/Bot took \d/, { timeout: 10_000 });
  await expect(game.locator('[data-live]')).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('finishes Five Scales by keyboard between two people', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(status).toHaveText("Player 1's turn. Take the first weight at any scale.");
  await scale(game, 0).focus();
  await page.keyboard.press('ArrowDown');
  await expect(scale(game, 1)).toBeFocused();
  const w = await next(game, 1);
  await expect(status).toContainText(`Take ${w}`);
  await page.keyboard.press('Enter');
  await expect(scale(game, 1)).toHaveAccessibleName(new RegExp(`Player 1 ${w},`));

  const done = game.getByText('Every scale is decided.');
  const labels = () =>
    game.locator('[data-at]').evaluateAll((l) => l.map((e) => e.ariaLabel).join());
  for (let i = 1; i < 20 && !(await done.isVisible()); i++) {
    const before = await labels();
    const at = Number(await game.locator('[data-live]').last().getAttribute('data-at'));
    await page.keyboard.press(String(at + 1));
    await expect.poll(labels).not.toBe(before);
  }
  await expect(done).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toHaveText("Player 1's turn. Take the first weight at any scale.");
  expect(errors).toEqual([]);
});

test('plays Five Scales at an online table', async ({ page, browser, baseURL }) => {
  const t = await seatTwo(page, browser, baseURL!, 'five-scales');
  await expect(t.away.getByRole('status')).toHaveText(`${t.ada} is playing…`);
  const w = await next(t.host, 2);
  await scale(t.host, 2).click();
  await expect(t.away.getByRole('status')).toContainText(`${t.ada} took ${w}`);
  // Each player's side is on the left.
  await expect(scale(t.away, 2)).toHaveAccessibleName(new RegExp(`You 0, ${t.ada} ${w}`));
  await scale(t.away, 3).click();
  await expect(t.host.getByRole('status')).toContainText(`${t.bo} took`);
  await t.close();
});
