import { expect, type Locator, type Page, test } from '@playwright/test';
import { choose, reconfigure, startGame } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const status = (page: Page) => frame(page).getByRole('status');
const board = (page: Page) => frame(page).getByRole('application', { name: 'Game board' });
const power = (page: Page) => frame(page).getByRole('slider', { name: 'Flick power' });
const aim = (page: Page) => frame(page).locator('.z-hidden[aria-live]');
const striker = (page: Page) => frame(page).locator('[data-ball="0"]');

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/carrom?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await expect(board(page)).toHaveAttribute('data-live', 'true');
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

async function middle(l: Locator) {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
}

async function settle(page: Page) {
  await expect(async () => {
    if (await board(page).getAttribute('data-rolling')) await board(page).click();
    await expect(board(page)).toHaveAttribute('data-live', 'true', { timeout: 1000 });
  }).toPass({ timeout: 15000 });
}

test('slides the striker and breaks against the bot in Carrom @phone', async ({ page }) => {
  const errors = await open(page);
  await expect(status(page)).toContainText('Drag the striker along the line');
  await expect(frame(page).locator('[data-ball]')).toHaveCount(14);

  const s = await middle(striker(page));
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(s.x + 40, s.y - 30, { steps: 6 });
  await page.mouse.up();
  const moved = await middle(striker(page));
  expect(moved.x - s.x).toBeCloseTo(40, -1);
  expect(moved.y).toBeCloseTo(s.y, 0);

  await power(page).focus();
  await page.keyboard.press('Enter');
  await expect(board(page)).toHaveAttribute('data-rolling', 'true');
  await page.waitForTimeout(500);
  await settle(page);
  await expect(status(page)).not.toContainText('Drag the striker along the line');
  await expect(frame(page).locator('.flick-spare')).toContainText('19');
  expect(errors).toEqual([]);
});

test('plays by keyboard and fouls in a shared game', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  const s = await middle(striker(page));
  await board(page).focus();
  await page.keyboard.press('a');
  expect((await middle(striker(page))).x).toBeLessThan(s.x);

  // Aim at the bottom left pocket and flick the striker in.
  const t = (await board(page).boundingBox())!;
  const k = t.width / 756;
  await page.mouse.click(t.x + 66 * k, t.y + (28 + 662) * k);
  await expect(aim(page)).toContainText('toward a hole');
  await power(page).focus();
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText("Player 1 fouled. Player 2's turn.");
  expect((await middle(striker(page))).y).toBeLessThan(t.y + t.height / 2);
  expect(errors).toEqual([]);
});

test('plays solo trick shots', async ({ page }) => {
  await page.goto('/play/carrom');
  await choose(page, 'Players', '1');
  await startGame(page);
  await expect(frame(page).locator('.z-stats')).toContainText('1/5');
  await power(page).focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(status(page)).toContainText('Missed.');
});
