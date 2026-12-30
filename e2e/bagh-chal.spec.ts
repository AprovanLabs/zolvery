import { expect, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const sq = (page: Page, name: string) =>
  frame(page).getByRole('button', { name: new RegExp(`^${name},`) });
const status = (page: Page) => frame(page).getByRole('status');

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/bagh-chal?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

test('plays Bagh-Chal against the bot @phone', async ({ page }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(/Your turn\./);
  await expect(frame(page).getByRole('button', { name: /, tiger/ })).toHaveCount(4);
  await expect(frame(page).getByText('19 to place')).toBeVisible();
  await frame(page).locator('button.z-cell:not([aria-disabled])').first().click();
  const target = frame(page).locator('button.z-cell[data-mark]').first();
  const name = (await target.getAttribute('aria-label'))!.split(',')[0];
  await target.click();
  await expect(sq(page, name)).toHaveAccessibleName(`${name}, tiger`);
  await expect(frame(page).getByText('18 to place')).toBeVisible();
  expect(errors).toEqual([]);
});

test('catches a goat in a shared game of Bagh-Chal @phone', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(status(page)).toHaveText(/Player 2's turn\. Place a goat/);
  await sq(page, 'b2').click();
  await expect(status(page)).toHaveText("Player 1's turn. A tiger can catch a goat.");
  await sq(page, 'a1').click();
  await expect(sq(page, 'c3')).toHaveAccessibleName('c3, empty, catch here');
  await sq(page, 'c3').click();
  await expect(sq(page, 'b2')).toHaveAccessibleName(/empty/);
  await expect(sq(page, 'c3')).toHaveAccessibleName('c3, tiger');
  await expect(status(page)).toHaveText(/A goat was caught! Player 2's turn\./);
  await expect(frame(page).getByRole('img', { name: 'Caught: 1 of 5' })).toBeVisible();

  await sq(page, 'e3').focus();
  await page.keyboard.press('Enter');
  await expect(sq(page, 'e3')).toHaveAccessibleName('e3, goat');
  await sq(page, 'c3').focus();
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('Choose where to move.');
  await page.keyboard.press('Escape');
  await expect(status(page)).toHaveText(/Player 1's turn/);
  expect(errors).toEqual([]);
});

test('plays Bagh-Chal at an online table', async ({ page, browser, baseURL }) => {
  const { bo, close, guest } = await seatTwo(page, browser, baseURL!, 'bagh-chal');
  await expect(status(page)).toHaveText(`${bo} is playing…`);
  await sq(guest, 'a2').click();
  await sq(page, 'a1').click();
  await sq(page, 'a3').click();
  await expect(sq(guest, 'a3')).toHaveAccessibleName('a3, tiger');
  await expect(status(guest)).toHaveText(/A goat was caught! Your turn\./);
  await close();
});
