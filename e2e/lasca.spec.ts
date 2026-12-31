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
  await page.goto('/play/lasca?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

async function go(page: Page, line: string) {
  for (const step of line.split(' ')) {
    const [a, b] = step.split('-');
    await sq(page, a).click();
    await sq(page, b).click();
    await expect(sq(page, a)).toHaveAccessibleName(/empty/);
  }
}

test('plays Lasca against the bot @phone', async ({ page }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(/Move a soldier/);
  await go(page, 'c3-d4');
  await expect(sq(page, 'd4')).toHaveAccessibleName('d4, Your soldier');
  await expect(status(page)).toHaveText(/Your turn|must jump/);
  expect(errors).toEqual([]);
});

test('builds a column and frees a prisoner in Lasca @phone', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await go(page, 'c3-b4');
  await expect(status(page)).toHaveText('Player 2 must jump.');
  await expect(sq(page, 'a5')).toHaveAccessibleName(/can jump/);
  await sq(page, 'a5').click();
  await expect(sq(page, 'c3')).toHaveAccessibleName('c3, empty, jump here');
  await sq(page, 'c3').click();
  await expect(sq(page, 'c3')).toHaveAccessibleName(/on a column/);
  await expect(frame(page).getByText('free, 1 captured')).toBeVisible();
  await sq(page, 'c3').click();
  await expect(status(page)).toHaveText(/over 1 soldier held prisoner/);
  await page.keyboard.press('Escape');
  await expect(status(page)).toHaveText('Player 1 must jump.');
  await sq(page, 'b2').focus();
  await page.keyboard.press('Enter');
  await sq(page, 'd4').focus();
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText(/Player 1 freed 1/);
  await expect(sq(page, 'c3')).toHaveAccessibleName("c3, Player 1's soldier");
  expect(errors).toEqual([]);
});

test('plays Lasca at an online table', async ({ page, browser, baseURL }) => {
  const { ada, bo, guest, close } = await seatTwo(page, browser, baseURL!, 'lasca');
  await expect(status(guest)).toHaveText(`${ada} is playing…`);
  await go(page, 'c3-d4');
  await expect(sq(guest, 'd4')).toHaveAccessibleName(`d4, ${ada}'s soldier`);
  await go(guest, 'e5-c3');
  await expect(sq(page, 'c3')).toHaveAccessibleName(new RegExp(`^c3, ${bo}'s soldier on a column`));
  await close();
});
