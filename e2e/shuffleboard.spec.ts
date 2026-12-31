import { expect, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const status = (page: Page) => frame(page).getByRole('status');
const table = (page: Page) => frame(page).getByRole('application', { name: 'Shuffleboard table' });
const power = (page: Page) => frame(page).getByRole('slider', { name: 'Slide power' });
const puck = (page: Page, n: number) => frame(page).locator(`[data-ball="${n}"]`);
const OPENING = 'Drag toward the far end and let go to slide.';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/shuffleboard?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

async function box(page: Page, n?: number) {
  const b = (await (n === undefined ? table(page) : puck(page, n)).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
}

async function drag(page: Page, x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
}

/** Slides with the opening power, which lands in the two-point zone. */
async function slide(page: Page) {
  await power(page).focus();
  await page.keyboard.press('Enter');
}

test('places and slides a puck against the bot @phone', async ({ page, isMobile }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(OPENING);
  const t = await box(page);
  expect(t.b.height > t.b.width).toBe(isMobile);

  const p = await box(page, 0);
  await drag(page, p.x, p.y, isMobile ? 50 : 0, isMobile ? 0 : 60);
  const q = await box(page, 0);
  expect(isMobile ? q.x - p.x : q.y - p.y).toBeCloseTo(isMobile ? 50 : 60, -1);
  expect(isMobile ? q.y : q.x).toBeCloseTo(isMobile ? p.y : p.x, 0);

  // Dragging backward slides nothing.
  await drag(page, t.x, t.y, isMobile ? 0 : -80, isMobile ? 80 : 0);
  await expect(status(page)).toHaveText(OPENING);

  await drag(page, t.x, t.y, isMobile ? 0 : 140, isMobile ? -110 : 0);
  await expect(table(page)).toHaveAttribute('data-rolling', 'true');
  await page.waitForTimeout(500);
  await expect(async () => {
    if (await table(page).getAttribute('data-rolling')) await table(page).click();
    await expect(table(page)).toHaveAttribute('data-live', 'true', { timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await expect(puck(page, 1)).toBeVisible();
  expect(errors).toEqual([]);
});

test('scores a round in a shared game', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await slide(page);
  await expect(status(page)).toHaveText(OPENING);
  await expect(puck(page, 0)).toHaveText('2');
  for (let i = 1; i < 8; i++) {
    await expect(table(page)).toHaveAttribute('data-live', 'true');
    await power(page).focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');
    await expect(table(page)).toHaveAttribute('data-rolling', 'true');
    await page.keyboard.press('Escape');
  }
  await expect(status(page)).toHaveText("Player 1 scores 2 points. Player 1's turn.");
  await expect(frame(page).locator('.shuffle-score b').first()).toHaveText('2/7');
  expect(errors).toEqual([]);
});

test('plays Shuffleboard at an online table', async ({ page, browser, baseURL }) => {
  const { ada, close, guest } = await seatTwo(page, browser, baseURL!, 'shuffleboard');
  await expect(status(guest)).toHaveText(`${ada} is playing…`);
  await slide(page);
  await expect(table(guest)).toHaveAttribute('data-live', 'true', { timeout: 10000 });
  await expect(puck(guest, 0)).toHaveText('2');
  await close();
});
