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
  await page.goto('/play/reversi?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

test('plays Reversi against the bot @phone', async ({ page }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText('Your turn. Trap discs to flip them.');
  await expect(frame(page).getByRole('button', { name: /play here/ })).toHaveCount(4);
  await expect(sq(page, 'a1')).toBeDisabled();
  await sq(page, 'd6').click();
  await expect(status(page)).toHaveText('Bot flipped 1 disc. Your turn.');
  await expect(frame(page).locator('.z-seat-score')).toHaveText(['3', '3']);
  await expect(frame(page).getByRole('button', { name: /Bot's disc, last move/ })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('finishes a shared game of Reversi', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(status(page)).toHaveText("Player 1's turn. Trap discs to flip them.");
  const line = 'd6 c6 b6 d7 e8 d3 d2 e6 f5'.split(' ');
  for (const [i, name] of line.entries()) {
    await sq(page, name).click();
    await expect(sq(page, name)).toHaveAccessibleName(new RegExp(`Player ${(i % 2) + 1}'s disc`));
  }
  await expect(status(page)).toHaveText('No moves left: 13 to 0.');
  await expect(page.getByText('Player 1 won')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(frame(page).locator('.z-seat-score')).toHaveText(['2', '2']);
  expect(errors).toEqual([]);
});

test('plays Reversi by keyboard', async ({ page }) => {
  const errors = await open(page);
  await sq(page, 'c6').focus();
  await page.keyboard.press('ArrowRight');
  await expect(sq(page, 'd6')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText(/Bot flipped/);
  await expect(sq(page, 'd6')).toBeFocused();
  expect(errors).toEqual([]);
});

test('plays Reversi at an online table', async ({ page, browser, baseURL }) => {
  const { ada, bo, guest, close } = await seatTwo(page, browser, baseURL!, 'reversi');
  await expect(status(guest)).toHaveText(`${ada} is playing…`);
  await sq(page, 'd6').click();
  await expect(sq(guest, 'd5')).toHaveAccessibleName(`d5, ${ada}'s disc`);
  await sq(guest, 'c6').click();
  await expect(sq(page, 'd5')).toHaveAccessibleName(`d5, ${bo}'s disc`);
  await close();
});
