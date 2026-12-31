import { expect, type Page, test } from '@playwright/test';
import { choose, reconfigure, seatTwo, startGame } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const status = (page: Page) => frame(page).getByRole('status');
const board = (page: Page) => frame(page).getByRole('application', { name: 'Dartboard' });
const thrown = (page: Page) => frame(page).locator('.darts-slot[data-filled]');
const OPENING = 'Hold to aim and let go to throw.';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/darts?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

async function toss(page: Page) {
  await expect(board(page)).toHaveAttribute('data-live', 'true', { timeout: 10000 });
  const b = (await board(page).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.3);
  await page.mouse.down();
  await expect(frame(page).locator('.darts-target-mark')).toBeVisible();
  await page.mouse.up();
  await expect(board(page)).toHaveAttribute('data-busy', 'true');
}

test('throws a turn of darts against the bot @phone', async ({ page }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(OPENING);
  await toss(page);
  await expect(thrown(page)).toHaveCount(1);
  await toss(page);
  await expect(thrown(page)).toHaveCount(2);
  await toss(page);
  await expect(status(page)).toHaveText(/^Bot scored \d+\. Your turn\.$/, { timeout: 15000 });
  await expect(thrown(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('throws with the keyboard in a shared game', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await board(page).focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await expect(frame(page).locator('.z-hidden[aria-live]')).toHaveText('Aiming at T20.');
  for (let i = 0; i < 3; i++) {
    await expect(board(page)).toHaveAttribute('data-live', 'true');
    await page.keyboard.press('Enter');
    await expect(board(page)).toHaveAttribute('data-busy', 'true');
  }
  await expect(status(page)).toHaveText(/^Player 1 scored \d+\. Player 2's turn\.$/);
  expect(errors).toEqual([]);
});

test('starts from 101', async ({ page }) => {
  await page.goto('/play/darts');
  await choose(page, 'Start at', '101');
  await startGame(page);
  await expect(frame(page).locator('.z-seat-score').first()).toHaveText('101');
});

test('plays Darts at an online table', async ({ page, browser, baseURL }) => {
  const { ada, close, guest } = await seatTwo(page, browser, baseURL!, 'darts', false, true);
  await expect(status(guest)).toHaveText(`${ada} is playing…`);
  await toss(page);
  await expect(thrown(guest)).toHaveCount(1, { timeout: 10000 });
  await close();
});
