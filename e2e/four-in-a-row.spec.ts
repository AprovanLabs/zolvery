import { expect, type Page, test } from '@playwright/test';
import { openPanel, signIn, unique } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const cell = (page: Page, col: number, row: number) =>
  frame(page).getByRole('button', { name: new RegExp(`^Column ${col}, row ${row},`) });

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/four-in-a-row?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

async function share(page: Page) {
  await openPanel(page);
  await page.getByLabel('Opponent').selectOption('person');
  await expect(frame(page).getByRole('status')).toHaveText('Player 1, drop a token.');
}

test('plays Four in a Row against the bot @phone', async ({ page }) => {
  const errors = await open(page);
  const status = frame(page).getByRole('status');
  await expect(status).toHaveText('Your turn. Drop a token.');
  // Pressing anywhere in a column drops to its bottom.
  await cell(page, 4, 6).click();
  await expect(cell(page, 4, 1)).toHaveAccessibleName(/You$/);
  await expect(frame(page).getByRole('button', { name: /Bot$/ })).toHaveCount(1);
  await expect(status).toHaveText('Your turn. Drop a token.');
  expect(errors).toEqual([]);
});

test('finishes a shared game of Four in a Row @phone', async ({ page }) => {
  const errors = await open(page);
  await share(page);
  const status = frame(page).getByRole('status');
  for (const [i, col] of [1, 2, 1, 2, 1, 2].entries()) {
    await cell(page, col, 3).click();
    await expect(status).toHaveText(`Player ${2 - (i % 2)}, drop a token.`);
  }
  await cell(page, 1, 3).click();
  await expect(page.getByText('Player 1 won')).toBeVisible();
  await expect(frame(page).getByRole('button', { name: /winning$/ })).toHaveCount(4);
  await expect(cell(page, 5, 1)).toBeDisabled();

  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(frame(page).getByRole('button', { name: /empty$/ })).toHaveCount(42);
  expect(errors).toEqual([]);
});

test('plays Four in a Row by keyboard and closes full columns', async ({ page }) => {
  const errors = await open(page);
  await share(page);
  await cell(page, 1, 6).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(cell(page, 2, 1)).toHaveAccessibleName(/Player 1$/);
  for (let row = 2; row <= 6; row++) {
    await page.keyboard.press('2');
    await expect(cell(page, 2, row)).not.toHaveAccessibleName(/empty$/);
  }
  await expect(cell(page, 2, 6)).toBeDisabled();
  await page.keyboard.press('2');
  await page.keyboard.press('7');
  await expect(cell(page, 7, 1)).toHaveAccessibleName(/Player 1$/);
  expect(errors).toEqual([]);
});

test('plays Four in a Row at an online table', async ({ page, browser, baseURL }) => {
  const ada = unique('ada');
  const bo = unique('bo');
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, ada);
  await signIn(guest.request, bo);

  await page.goto('/play/four-in-a-row?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();

  await expect(frame(page).getByRole('status')).toHaveText('Your turn. Drop a token.');
  await expect(frame(guest).getByRole('status')).toHaveText(`${ada} is playing…`);
  await cell(page, 3, 1).click();
  await expect(cell(guest, 3, 1)).toHaveAccessibleName(new RegExp(`${ada}$`));
  await cell(guest, 3, 2).click();
  await expect(cell(page, 3, 2)).toHaveAccessibleName(new RegExp(`${bo}$`));
  await other.close();
});
