import { expect, type Page, test } from '@playwright/test';
import { openPanel, signIn, unique } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const sq = (page: Page, name: string) =>
  frame(page).getByRole('button', { name: new RegExp(`^${name},`) });
const status = (page: Page) => frame(page).getByRole('status');

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/checkers?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

async function walk(page: Page, path: string) {
  const names = path.split(' ');
  for (const name of names) await sq(page, name).click();
  await expect(sq(page, names[0])).toHaveAccessibleName(/empty/);
}

test('plays Checkers against the bot @phone', async ({ page }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText('Your turn. Choose a piece.');
  await expect(sq(page, 'b6')).toBeDisabled();

  await sq(page, 'c3').click();
  await expect(sq(page, 'c3')).toHaveAttribute('aria-pressed', 'true');
  await expect(frame(page).getByRole('button', { name: /move here$/ })).toHaveCount(2);
  await sq(page, 'c3').click();
  await expect(frame(page).getByRole('button', { name: /move here$/ })).toHaveCount(0);

  await walk(page, 'c3 d4');
  await expect(frame(page).locator('.c-last')).toHaveCount(2);
  await expect(status(page)).toHaveText(/Your turn|You must jump/);
  await expect(frame(page).locator('.c-last[aria-label^="c3,"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('jumps in a shared game of Checkers @phone', async ({ page }) => {
  const errors = await open(page);
  await openPanel(page);
  await page.getByLabel('Opponent').selectOption('person');
  await expect(status(page)).toHaveText('Player 1, move a piece.');
  for (const path of ['c3 d4', 'h6 g5', 'g3 f4', 'd6 e5']) await walk(page, path);

  await expect(status(page)).toHaveText('Player 1, you must jump.');
  await expect(sq(page, 'a3')).toBeDisabled();
  await walk(page, 'f4 d6');
  await expect(frame(page).locator('.z-seat').nth(1)).toContainText('11');

  // A chain of two jumps, taken back and then played step by step.
  await sq(page, 'c7').click();
  await sq(page, 'e5').click();
  await expect(status(page)).toHaveText('Keep jumping.');
  await expect(sq(page, 'e5')).toHaveAccessibleName(/Player 2's piece/);
  await sq(page, 'e5').click();
  await expect(sq(page, 'c7')).toHaveAccessibleName(/Player 2's piece/);
  await walk(page, 'c7 e5 c3');
  await expect(sq(page, 'c3')).toHaveAccessibleName(/Player 2's piece/);
  await expect(frame(page).locator('.z-seat').first()).toContainText('10');
  expect(errors).toEqual([]);
});

test('plays Checkers by keyboard', async ({ page }) => {
  const errors = await open(page);
  await sq(page, 'a3').focus();
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('Choose a square.');
  await page.keyboard.press('Escape');
  await expect(status(page)).toHaveText('Your turn. Choose a piece.');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(sq(page, 'b4')).toHaveAccessibleName(/Your piece/);
  expect(errors).toEqual([]);
});

test('plays Checkers at an online table', async ({ page, browser, baseURL }) => {
  const ada = unique('ada');
  const bo = unique('bo');
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, ada);
  await signIn(guest.request, bo);

  await page.goto('/play/checkers?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();

  await expect(status(guest)).toHaveText(`${ada} is playing…`);
  // Each player sees their own side at the bottom.
  const a1 = (await sq(guest, 'a1').boundingBox())!;
  const h8 = (await sq(guest, 'h8').boundingBox())!;
  expect(h8.y).toBeGreaterThan(a1.y);

  await walk(page, 'c3 d4');
  await expect(sq(guest, 'd4')).toHaveAccessibleName(new RegExp(`${ada}'s piece`));
  await walk(guest, 'b6 a5');
  await expect(sq(page, 'a5')).toHaveAccessibleName(new RegExp(`${bo}'s piece`));
  await other.close();
});
