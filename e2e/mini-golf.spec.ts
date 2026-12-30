import { expect, type Page, test } from '@playwright/test';
import { choose, reconfigure, seatTwo, startGame } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const status = (page: Page) => frame(page).getByRole('status');
const course = (page: Page) => frame(page).getByRole('application', { name: /^Hole \d/ });
const power = (page: Page) => frame(page).getByRole('slider', { name: 'Putt power' });
const OPENING = 'Drag back anywhere and let go to putt.';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/mini-golf?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

async function middle(page: Page) {
  const b = (await course(page).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
}

async function tap(page: Page) {
  await power(page).focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
}

async function settle(page: Page) {
  await expect(async () => {
    if (await course(page).getAttribute('data-rolling')) await course(page).click();
    await expect(course(page)).toHaveAttribute('data-live', 'true', { timeout: 1000 });
  }).toPass({ timeout: 15000 });
}

test('putts by dragging back against the bot @phone', async ({ page, isMobile }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(`Your turn. ${OPENING}`);
  await expect(frame(page).locator('.golf-hole')).toContainText('Hole 1/5');
  const c = await middle(page);
  expect(c.b.height > c.b.width).toBe(isMobile);
  const back = (d: number) => (isMobile ? [c.x, c.y + d] : [c.x - d, c.y]) as [number, number];

  // Returning to the start cancels.
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(...back(80), { steps: 5 });
  await expect(power(page)).toHaveAttribute('data-pulling', 'true');
  await page.mouse.move(c.x, c.y, { steps: 5 });
  await page.mouse.up();
  await expect(status(page)).toHaveText(`Your turn. ${OPENING}`);

  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(...back(70), { steps: 5 });
  await page.mouse.up();
  await expect(course(page)).toHaveAttribute('data-rolling', 'true');
  await page.waitForTimeout(500);
  await settle(page);
  await expect(frame(page).locator('.z-seat-score').nth(1)).not.toHaveText(/^0 strokes0$/);
  expect(errors).toEqual([]);
});

test('passes the turn to the ball left behind', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await tap(page);
  await expect(status(page)).toContainText("Player 2's turn.");
  await expect(frame(page).locator('.z-seat-score').first()).toHaveText('1 stroke1');
  expect(errors).toEqual([]);
});

test('plays a solo round of three holes', async ({ page }) => {
  await page.goto('/play/mini-golf');
  await choose(page, 'Players', '1');
  await choose(page, 'Holes', '3');
  await startGame(page);
  await expect(frame(page).locator('.z-stats')).toContainText('1/3');
  await expect(status(page)).toHaveText(OPENING);
  await tap(page);
  await settle(page);
  await expect(frame(page).locator('.z-stat').nth(2)).toContainText('1');
});

test('plays Mini Golf at an online table', async ({ page, browser, baseURL }) => {
  const { ada, close, guest } = await seatTwo(page, browser, baseURL!, 'mini-golf', false, true);
  await expect(status(guest)).toHaveText(`${ada} is playing…`);
  await tap(page);
  await expect(status(guest)).toContainText('Your turn.', { timeout: 10000 });
  await expect(course(guest)).toHaveAttribute('data-live', 'true');
  await close();
});
