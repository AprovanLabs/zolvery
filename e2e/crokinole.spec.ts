import { expect, type Page, test } from '@playwright/test';
import { choose, seatTwo, startGame, toSetup } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const status = (page: Page) => frame(page).getByRole('status');
const board = (page: Page) => frame(page).getByRole('application', { name: 'Crokinole board' });
const power = (page: Page) => frame(page).getByRole('slider', { name: 'Flick power' });
const disc = (page: Page, n: number) => frame(page).locator(`[data-ball="${n}"]`);
const OPENING = 'Pull the power bar down to flick.';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/crokinole?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await fits(page);
  return errors;
}

async function fits(page: Page) {
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

async function mid(page: Page, n?: number) {
  const b = (await (n === undefined ? board(page) : disc(page, n)).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
}

async function flick(page: Page, key?: string) {
  await expect(board(page)).toHaveAttribute('data-live', 'true');
  await power(page).focus();
  if (key) await page.keyboard.press(key);
  await page.keyboard.press('Enter');
}

async function skip(page: Page) {
  await expect(board(page)).toHaveAttribute('data-rolling', 'true');
  await page.keyboard.press('Escape');
}

test('places and flicks a disc against the bot @phone', async ({ page }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(OPENING);
  const t = await mid(page);
  const p = await mid(page, 0);
  expect(p.y).toBeGreaterThan(t.y);

  // A press on the starting line moves the disc there.
  const r = p.y - t.y;
  await page.mouse.click(t.x + r * 0.6, t.y + r * 0.8);
  const q = await mid(page, 0);
  expect(q.x - p.x).toBeGreaterThan(r * 0.5);
  expect(Math.hypot(q.x - t.x, q.y - t.y)).toBeCloseTo(r, -1);
  await expect(frame(page).locator('.z-hidden[aria-live]')).toContainText('toward a hole');

  const bar = (await power(page).boundingBox())!;
  const x = bar.x + bar.width / 2;
  await page.mouse.move(x, bar.y + 20);
  await page.mouse.down();
  await page.mouse.move(x, bar.y + 20 + Math.max(80, bar.height * 0.72) * 0.3, { steps: 6 });
  await page.mouse.up();
  await expect(board(page)).toHaveAttribute('data-rolling', 'true');
  await expect(frame(page).locator('.crok-left').first()).toHaveAttribute('title', '5 left');
  await page.waitForTimeout(500);
  await expect(async () => {
    if (await board(page).getAttribute('data-rolling')) await board(page).click();
    await expect(board(page)).toHaveAttribute('data-live', 'true', { timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await expect(disc(page, 2)).toBeVisible();
  expect(errors).toEqual([]);
});

test('scores a round in a shared game', async ({ page }) => {
  const errors = await open(page);
  await toSetup(page);
  await choose(page, 'Opponent', 'person');
  await choose(page, 'Play to', '100');
  await startGame(page);
  await flick(page);
  await skip(page);
  await expect(disc(page, 0)).toBeVisible();
  await expect(status(page)).toHaveText("Player 2's turn. Hit an opposing disc.");
  await expect(frame(page).locator('.crok-now b').first()).toHaveText('15');
  for (let i = 1; i < 12; i++) {
    await flick(page, 'Home');
    await skip(page);
  }
  await expect(status(page)).toHaveText(
    /^Player 1 scores \d+\. Player 2's turn\. Reach the inner ring\.$/,
  );
  await expect(frame(page).locator('.crok-score').first()).not.toHaveText('0');
  await expect(frame(page).locator('.crok-bar')).toContainText('Round 2');
  expect(errors).toEqual([]);
});

test('plays doubles with four @phone', async ({ page }) => {
  await page.goto('/play/crokinole');
  await choose(page, 'Players', '4');
  await choose(page, 'Opponents', 'person');
  await startGame(page);
  const seats = frame(page).locator('.z-seat');
  await expect(seats).toHaveCount(4);
  await fits(page);
  const color = (i: number) =>
    seats.nth(i).evaluate((el) => (el as HTMLElement).style.getPropertyValue('--z-seat'));
  expect(await color(2)).toBe(await color(0));
  expect(await color(1)).not.toBe(await color(0));

  const t = await mid(page);
  await flick(page, 'Home');
  await skip(page);
  await expect(status(page)).toHaveText(
    "Short of the inner ring. Player 2's turn. Reach the inner ring.",
  );
  // Play passes to the left.
  expect((await mid(page, 1)).x).toBeLessThan(t.x - t.b.width / 4);
});

test('plays Crokinole at an online table', async ({ page, browser, baseURL }) => {
  const { close, guest } = await seatTwo(page, browser, baseURL!, 'crokinole', false, true);
  await expect(frame(guest).locator('.z-seat[aria-current="true"]')).toHaveCount(1);
  await expect(board(guest)).not.toHaveAttribute('data-live');
  await flick(page);
  await expect(board(guest)).toHaveAttribute('data-live', 'true', { timeout: 10000 });
  await expect(disc(guest, 0)).toBeVisible();
  await expect(frame(guest).locator('.crok-now b').first()).toHaveText('15');
  // Each player sits at the bottom.
  expect((await mid(guest, 1)).y).toBeGreaterThan((await mid(guest)).y);
  await close();
});
