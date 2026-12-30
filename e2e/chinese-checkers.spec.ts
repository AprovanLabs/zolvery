import { expect, type Page, test } from '@playwright/test';
import { G } from '../games/chinese-checkers/board';
import { choose, reconfigure, signIn, startGame, unique } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const hole = (page: Page, r: number, c: number) =>
  frame(page).getByRole('button', { name: new RegExp(`^${G.name(G.at(r, c))},`) });
const status = (page: Page) => frame(page).getByRole('status');
const targets = (page: Page) => frame(page).getByRole('button', { name: /move here$/ });
const overflow = (page: Page) =>
  frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/chinese-checkers?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  return errors;
}

async function hop(page: Page, from: [number, number], to: [number, number]) {
  await hole(page, ...from).click();
  await hole(page, ...to).click();
  await expect(hole(page, ...from)).toHaveAccessibleName(/empty/);
}

test('plays Chinese Checkers against the bot @phone', async ({ page }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText('Your turn. Race to the far corner.');
  await expect(frame(page).getByRole('group', { name: 'Board' }).getByRole('button')).toHaveCount(
    121,
  );
  await expect(hole(page, 8, -4)).toBeDisabled();
  await expect(hole(page, -8, 4)).toHaveAccessibleName(/Bot's marble, in your goal/);

  await hole(page, 5, -3).click();
  await expect(hole(page, 5, -3)).toHaveAttribute('aria-pressed', 'true');
  await expect(targets(page)).toHaveCount(2);
  await hole(page, 5, -3).click();
  await expect(targets(page)).toHaveCount(0);

  await hop(page, [5, -3], [4, -3]);
  await expect(hole(page, 4, -3)).toHaveAccessibleName(/Your marble/);
  await expect(status(page)).toHaveText('Your turn. Choose a marble.');
  await expect(frame(page).locator('.z-cell[data-last]')).toHaveAccessibleName(/Bot's marble/);
  await expect(frame(page).locator('.z-trail-faint')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('chains jumps in a shared game of Chinese Checkers @phone', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(status(page)).toHaveText("Player 1's turn. Race to the far corner.");
  await hop(page, [5, -3], [4, -3]);
  await expect(status(page)).toHaveText("Player 2's turn. Race to the far corner.");
  await hop(page, [-5, 3], [-4, 3]);
  await hop(page, [4, -3], [3, -2]);
  await hop(page, [-4, 3], [-3, 2]);
  // Over one marble and then another.
  await hop(page, [6, -2], [2, -2]);
  await expect(hole(page, 2, -2)).toHaveAccessibleName(/Player 1's marble/);
  await expect(hole(page, 3, -2)).toHaveAccessibleName(/Player 1's marble/);
  await expect(hole(page, 5, -2)).toHaveAccessibleName(/Player 1's marble/);
  expect(errors).toEqual([]);
});

test('seats six players with six marbles each @phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/chinese-checkers');
  await choose(page, 'Players', '6');
  await choose(page, 'Marbles', '6');
  await choose(page, 'Jumps', 'long');
  await startGame(page);
  const seats = frame(page).locator('.z-seat');
  await expect(seats).toHaveCount(6);
  await expect(seats.last()).toContainText('Bot 5');
  await expect(frame(page).locator('.z-cells .z-token')).toHaveCount(36);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const board = (await frame(page).locator('.z-cells').boundingBox())!;
  expect(board.width).toBeGreaterThan(300);
  expect(errors).toEqual([]);
});

test('plays Chinese Checkers by keyboard', async ({ page }) => {
  const errors = await open(page);
  await hole(page, 5, -3).focus();
  await page.keyboard.press('ArrowRight');
  await expect(hole(page, 5, -2)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('Choose where to go.');
  await page.keyboard.press('Escape');
  await expect(status(page)).toHaveText('Your turn. Race to the far corner.');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await expect(frame(page).locator(':focus')).toHaveAccessibleName(/move here$/);
  await page.keyboard.press('Enter');
  await expect(hole(page, 5, -2)).toHaveAccessibleName(/empty/);
  expect(errors).toEqual([]);
});

test('plays Chinese Checkers at an online table', async ({ page, browser, baseURL }) => {
  const ada = unique('ada');
  const bo = unique('bo');
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, ada);
  await signIn(guest.request, bo);

  await page.goto('/play/chinese-checkers?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();
  await page.getByRole('button', { name: 'Start with 2 players' }).click();

  await expect(status(guest)).toHaveText(`${ada} is playing…`);
  // Each player sees their own side at the bottom.
  const low = (await hole(guest, 8, -4).boundingBox())!;
  const high = (await hole(guest, -8, 4).boundingBox())!;
  expect(high.y).toBeGreaterThan(low.y);

  await hop(page, [5, -3], [4, -3]);
  await expect(hole(guest, 4, -3)).toHaveAccessibleName(new RegExp(`${ada}'s marble`));
  await hop(guest, [-5, 3], [-4, 3]);
  await expect(hole(page, -4, 3)).toHaveAccessibleName(new RegExp(`${bo}'s marble`));
  await other.close();
});
