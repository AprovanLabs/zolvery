import { expect, type Page, test } from '@playwright/test';
import { choose, reconfigure, seatTwo, startGame } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const status = (page: Page) => frame(page).getByRole('status');
const lane = (page: Page) => frame(page).getByRole('application', { name: 'Bowling lane' });
const power = (page: Page) => frame(page).getByRole('slider', { name: 'Bowl power' });
const hook = (page: Page, name: string) => frame(page).getByRole('button', { name });
const guide = (page: Page) => frame(page).locator('[data-guide]');
const box = (page: Page, n: number) =>
  frame(page)
    .locator('.bowl-frame')
    .nth(n - 1);
const OPENING = 'Drag toward the pins and let go to bowl.';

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

/** Drags `ahead` pixels down the lane and `across` to the bowler's right. */
async function drag(page: Page, x: number, y: number, ahead: number, across: number, end = true) {
  const b = (await lane(page).boundingBox())!;
  const up = b.height > b.width;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + (up ? across : ahead), y + (up ? -ahead : across), { steps: 6 });
  if (end) await page.mouse.up();
}

const read = async (page: Page, what: string) => Number(await guide(page).getAttribute(what));

async function ready(page: Page) {
  await expect(lane(page)).toHaveAttribute('data-live', 'true', { timeout: 15000 });
}

/** Bowls wide to the right, into the gutter. */
async function gutter(page: Page) {
  await ready(page);
  const b = (await lane(page).boundingBox())!;
  await drag(page, b.x + b.width / 2, b.y + b.height / 2, 100, 80);
  await expect(lane(page)).toHaveAttribute('data-rolling', 'true');
  await page.keyboard.press('Escape');
}

test('moves, hooks, and drags a ball down the lane against the bot @phone', async ({
  page,
  isMobile,
}) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(`Your turn. ${OPENING}`);
  await expect(frame(page).locator('.bowl-frame')).toHaveCount(5);
  await ready(page);
  const b = (await lane(page).boundingBox())!;
  expect(b.height > b.width).toBe(isMobile);
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;

  const at = await read(page, 'data-at');
  const ball = (await frame(page).locator('[data-ball]').boundingBox())!;
  await drag(page, ball.x + ball.width / 2, ball.y + ball.height / 2, 0, -30);
  const moved = await read(page, 'data-at');
  expect(moved).toBeLessThan(at);

  await expect(hook(page, 'Hook left')).toHaveAttribute('aria-pressed', 'true');
  await hook(page, 'No hook').click();
  await expect(hook(page, 'No hook')).toHaveAttribute('aria-pressed', 'true');
  await hook(page, 'Hook left').click();

  // Dragging ahead aims and fills the meter. Dragging back cancels.
  await drag(page, x, y, 100, -15, false);
  await expect(power(page)).toHaveAttribute('data-pulling', 'true');
  expect(await read(page, 'data-aim')).toBeLessThan(moved);
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.up();
  await expect(lane(page)).toHaveAttribute('data-live', 'true');
  await expect(power(page)).not.toHaveAttribute('data-pulling', 'true');

  await drag(page, x, y, 140, 0);
  await expect(lane(page)).toHaveAttribute('data-rolling', 'true');
  await expect(box(page, 1)).toHaveAttribute('aria-label', /^Frame 1: /, { timeout: 10000 });
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(lane(page)).toHaveAttribute('data-live', 'true', { timeout: 1000 });
  }).toPass({ timeout: 20000 });
  expect(errors).toEqual([]);
});

test('passes the turn after two balls in a shared game', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await ready(page);
  await lane(page).focus();
  await page.keyboard.press('e');
  await expect(hook(page, 'No hook')).toHaveAttribute('aria-pressed', 'true');
  for (let i = 0; i < 24; i++) await page.keyboard.press('ArrowRight');
  expect(await read(page, 'data-aim')).toBe(700);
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
  await gutter(page);
  await expect(page.getByText('Bowled 0')).toBeVisible({ timeout: 15000 });
  await expect(status(page)).toHaveText('0 strikes, 0 spares.');
});

test('plays Bowling at an online table', async ({ page, browser, baseURL }) => {
  const { close, guest } = await seatTwo(page, browser, baseURL!, 'bowling', false, true);
  await expect(status(guest)).toHaveText('Waiting…');
  await gutter(page);
  await gutter(page);
  await ready(guest);
  await close();
});
