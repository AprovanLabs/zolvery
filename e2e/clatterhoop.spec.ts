import { expect, type Page, test } from '@playwright/test';
import { choose, openPanel, reconfigure, seatTwo, signIn, startGame, unique } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const status = (page: Page) => frame(page).getByRole('status');
const alley = (page: Page) => frame(page).getByRole('application', { name: 'Alley' });
const OPENING = 'Flick up to roll. Faster goes farther.';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/clatterhoop?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

async function foot(page: Page) {
  await expect(alley(page)).toHaveAttribute('data-live', 'true', { timeout: 15000 });
  const b = (await alley(page).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height * 0.85, b };
}

async function flick(page: Page) {
  const { x, y } = await foot(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 180, { steps: 6 });
  await page.mouse.up();
}

async function keyed(page: Page) {
  await expect(alley(page)).toHaveAttribute('data-live', 'true', { timeout: 15000 });
  await page.keyboard.press(' ');
  await expect(status(page)).toHaveText('Press Space again to roll.');
  await page.waitForTimeout(150);
  await page.keyboard.press(' ');
}

test('flicks a turn against the bot @phone', async ({ page }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(OPENING);
  const { x, y, b } = await foot(page);
  expect(b.height).toBeGreaterThan(b.width);

  // A tap rolls nothing.
  await page.mouse.click(x, y);
  await expect(status(page)).toHaveText('Swipe up quickly and let go.');

  for (let i = 1; i <= 3; i++) {
    await flick(page);
    await expect(alley(page)).toHaveAttribute('data-rolls', new RegExp(`^[${i}-9]`));
  }
  await expect(alley(page)).toHaveAttribute('data-rolls', '6', { timeout: 20000 });
  await expect(status(page)).toHaveText('Your turn.');
  await expect(frame(page).locator('.z-seats')).toContainText('6 balls');
  expect(errors).toEqual([]);
});

test('rolls with the keyboard in a shared game', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await alley(page).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(frame(page).locator('.z-hidden[aria-live]')).toHaveText('Aiming slightly left.');
  await page.keyboard.press('ArrowRight');
  await expect(frame(page).locator('.z-hidden[aria-live]')).toHaveText('Aiming straight ahead.');
  for (let i = 1; i <= 3; i++) {
    await keyed(page);
    await expect(alley(page)).toHaveAttribute('data-rolls', String(i));
  }
  await expect(alley(page)).toHaveAttribute('data-live', 'true');
  await expect(frame(page).locator('.z-seats')).toContainText('6 balls');
  expect(errors).toEqual([]);
});

test('posts a solo score to the leaderboard', async ({ page }) => {
  await signIn(page.request, unique('hoop'));
  await page.goto('/play/clatterhoop');
  await choose(page, 'Players', '1');
  await startGame(page);
  await expect(status(page)).toHaveText(OPENING);
  for (let i = 1; i <= 9; i++) {
    await flick(page);
    await expect(frame(page).locator('[data-left]')).toHaveText(String(9 - i));
  }
  await expect(page.getByText(/Scored \d+ points/).first()).toBeVisible({ timeout: 10000 });
  const panel = await openPanel(page);
  await expect(panel).toContainText(/You're in \w+ place/);
});

test('plays Clatterhoop at an online table', async ({ page, browser, baseURL }) => {
  const { close, guest } = await seatTwo(page, browser, baseURL!, 'clatterhoop');
  await expect(status(guest)).toHaveText('Waiting…');
  for (let i = 1; i <= 3; i++) {
    await flick(page);
    await expect(alley(page)).toHaveAttribute('data-rolls', String(i), { timeout: 10000 });
  }
  await expect(alley(guest)).toHaveAttribute('data-live', 'true', { timeout: 15000 });
  await close();
});
