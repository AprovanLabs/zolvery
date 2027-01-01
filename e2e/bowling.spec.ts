import { expect, type Page, test } from '@playwright/test';
import { choose, reconfigure, seatTwo, startGame } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const status = (page: Page) => frame(page).getByRole('status');
const lane = (page: Page) => frame(page).getByRole('application', { name: 'Bowling lane' });
const power = (page: Page) => frame(page).getByRole('img', { name: /^Power/ });
const hook = (page: Page) => frame(page).getByRole('slider', { name: 'Hook' });
const guide = (page: Page) => frame(page).locator('[data-guide]');
const box = (page: Page, n: number) =>
  frame(page)
    .locator('.bowl-frame')
    .nth(n - 1);
const OPENING = 'Drag up the lane and let go to bowl.';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/bowling?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

async function drag(page: Page, x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
}

const read = async (page: Page, what: string) => Number(await lane(page).getAttribute(what));

/** Bowls hard to the right, into the gutter. */
async function gutter(page: Page) {
  await expect(lane(page)).toHaveAttribute('data-live', 'true');
  const b = (await lane(page).boundingBox())!;
  await drag(page, b.x + b.width * 0.3, b.y + b.height * 0.8, 90, -110);
  await expect(lane(page)).toHaveAttribute('data-rolling', 'true');
  await page.keyboard.press('Escape');
}

async function settle(page: Page) {
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(lane(page)).toHaveAttribute('data-live', 'true', { timeout: 1000 });
  }).toPass({ timeout: 20000 });
}

test('moves, hooks, and drags a ball up the lane against the bot @phone', async ({ page }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(`Your turn. ${OPENING}`);
  await expect(frame(page).locator('.bowl-frame')).toHaveCount(5);
  const b = (await lane(page).boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + b.height * 0.65;

  await expect(guide(page)).toHaveCount(0);
  const at = await read(page, 'data-at');
  const ball = (await frame(page).locator('[data-ball]').boundingBox())!;
  await drag(page, ball.x + ball.width / 2, ball.y + ball.height / 2, -30, 0);
  const moved = await read(page, 'data-at');
  expect(moved).toBeLessThan(at);

  const h = (await hook(page).boundingBox())!;
  await page.mouse.click(h.x + h.width / 2, h.y + h.height / 2);
  await expect(hook(page)).toHaveAttribute('aria-valuenow', '0');
  await page.mouse.click(h.x + h.width * 0.2, h.y + h.height / 2);
  expect(Number(await hook(page).getAttribute('aria-valuenow'))).toBeLessThan(0);

  // Dragging up aims and fills the meter. Dragging back down cancels.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 20, y - 100, { steps: 5 });
  await expect(power(page)).toHaveAttribute('data-pulling', 'true');
  expect(await read(page, 'data-aim')).toBeLessThan(moved);
  const g = (await guide(page).boundingBox())!;
  expect(g.y).toBeGreaterThan(b.y + b.height * 0.45);
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.up();
  await expect(lane(page)).toHaveAttribute('data-live', 'true');
  await expect(power(page)).toHaveAttribute('data-power', '0');

  await drag(page, x, y, 0, -Math.min(160, b.height * 0.35));
  await expect(lane(page)).toHaveAttribute('data-rolling', 'true');
  await expect(box(page, 1)).toHaveAttribute('aria-label', /^Frame 1: /, { timeout: 10000 });
  await settle(page);
  await expect(box(page, 1)).toHaveAttribute('aria-label', /^Frame 1: /);
  expect(errors).toEqual([]);
});

test('passes the turn after two balls in a shared game', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  // The first ball goes by keyboard: a tap starts the meter and the next bowls.
  await expect(lane(page)).toHaveAttribute('data-live', 'true');
  await lane(page).focus();
  const steps = Math.ceil((700 - (await read(page, 'data-aim'))) / 20);
  for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowRight');
  await expect(guide(page)).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(power(page)).toHaveAttribute('data-pulling', 'true');
  await page.keyboard.press('Enter');
  await expect(lane(page)).toHaveAttribute('data-rolling', 'true');
  await page.keyboard.press('Escape');
  await expect(box(page, 1)).toHaveAttribute('aria-label', 'Frame 1: miss');
  await expect(status(page)).toContainText("Player 1's turn.");
  await gutter(page);
  await expect(status(page)).toContainText("Player 2's turn.");
  await expect(box(page, 1)).toHaveAttribute('aria-label', 'Frame 1');
  expect(errors).toEqual([]);
});

test('finishes a short solo game', async ({ page }) => {
  await page.goto('/play/bowling');
  await choose(page, 'Players', '1');
  await choose(page, 'Frames', '3');
  await startGame(page);
  await expect(status(page)).toHaveText(OPENING);
  await expect(frame(page).locator('.bowl-frame')).toHaveCount(3);
  for (let i = 0; i < 5; i++) await gutter(page);
  await expect(box(page, 2)).toHaveAttribute('aria-label', 'Frame 2: miss, miss, total 0');
  await expect(lane(page)).toHaveAttribute('data-live', 'true');
  await gutter(page);
  await expect(page.getByText('Bowled 0')).toBeVisible({ timeout: 15000 });
  await expect(status(page)).toHaveText('0 strikes, 0 spares.');
});

test('plays Bowling at an online table', async ({ page, browser, baseURL }) => {
  const { close, guest } = await seatTwo(page, browser, baseURL!, 'bowling', false, true);
  await expect(status(guest)).toHaveText('Waiting…');
  await gutter(page);
  await gutter(page);
  await expect(lane(guest)).toHaveAttribute('data-live', 'true', { timeout: 15000 });
  await close();
});
