import { expect, type Locator, type Page, test } from '@playwright/test';
import { choose, reconfigure, seatTwo, startGame } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const status = (page: Page) => frame(page).getByRole('status');
const lawn = (page: Page) => frame(page).getByRole('application', { name: 'Croquet lawn' });
const power = (page: Page) => frame(page).getByRole('slider', { name: 'Hit power' });
const ball = (page: Page, n: number) => frame(page).locator(`[data-ball="${n}"]`);
const kinds = (page: Page) => frame(page).getByRole('group', { name: 'Kind of shot' });
const left = (page: Page) => frame(page).locator('[data-left]');
const OPENING = 'Tap to aim, then pull the power bar down.';

async function fits(page: Page) {
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

const slopes = (page: Page) => frame(page).locator('[data-slope]');

async function open(page: Page, classic = false) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  if (classic) {
    await page.goto('/play/croquet');
    await choose(page, 'Lawn', 'classic');
    await startGame(page);
  } else await page.goto('/play/croquet?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await expect(lawn(page)).toHaveAttribute('data-live', 'true');
  await fits(page);
  return errors;
}

async function mid(l: Locator) {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
}

async function hit(page: Page, key?: string) {
  await expect(lawn(page)).toHaveAttribute('data-live', 'true');
  await power(page).focus();
  if (key) await page.keyboard.press(key);
  await page.keyboard.press('Enter');
}

/** A tap too soft to reach anything passes the turn. */
async function pass(page: Page) {
  await hit(page, 'Home');
}

async function tap(page: Page, l: Locator) {
  const m = await mid(l);
  await page.mouse.click(m.x, m.y);
}

test('plays Croquet against the computer @phone', async ({ page, isMobile }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText(OPENING);
  await expect(frame(page).locator('[data-ball]')).toHaveCount(2);
  expect(await slopes(page).count()).toBeGreaterThanOrEqual(2);
  await expect(frame(page).locator('[data-terrain] [data-solid]').first()).toBeAttached();
  const t = await mid(lawn(page));
  expect(t.b.height > t.b.width).toBe(isMobile);
  const s = await mid(status(page));
  expect(s.b.y + s.b.height).toBeLessThanOrEqual(page.viewportSize()!.height);

  // The aim opens on the first hoop.
  const bar = (await power(page).boundingBox())!;
  const x = bar.x + bar.width / 2;
  await page.mouse.move(x, bar.y + 20);
  await page.mouse.down();
  await page.mouse.move(x, bar.y + 20 + bar.height * 0.72 * 0.35, { steps: 6 });
  await page.mouse.up();
  await expect(status(page)).toHaveText('Through hoop 1! Make hoop 2.');
  await expect(left(page)).toHaveAttribute('data-left', '1');

  await pass(page);
  await expect(async () => {
    if (await lawn(page).getAttribute('data-rolling')) await lawn(page).click();
    await expect(lawn(page)).toHaveAttribute('data-live', 'true', { timeout: 1000 });
  }).toPass({ timeout: 20000 });
  await expect(frame(page).locator('.croq-left')).toContainText('Round 2');
  expect(errors).toEqual([]);
});

test('earns two shots by hitting another ball on the classic lawn @phone', async ({ page }) => {
  const errors = await open(page, true);
  await expect(slopes(page)).toHaveCount(0);
  await tap(page, ball(page, 1));
  await hit(page);
  await expect(kinds(page)).toBeVisible();
  await fits(page);
  const swung = frame(page).locator('[data-swung="0"]');
  await kinds(page).getByRole('button', { name: 'Knock' }).click();
  await expect(status(page)).toHaveText('Knock theirs away. Yours stays put.');
  await kinds(page).getByRole('button', { name: 'Solo' }).click();
  await expect(status(page)).toHaveText('Only your ball moves.');
  await expect(swung).toBeVisible();
  const before = await mid(ball(page, 1));
  await hit(page, 'Home');
  await expect(status(page)).toHaveText('One more shot. Make hoop 1.');
  const after = await mid(ball(page, 1));
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(1);
  expect(errors).toEqual([]);
});

test('aims across a slope', async ({ page }) => {
  const errors = await open(page);
  const guide = frame(page).locator('.croq-reach path').first();
  const straight = await guide.getAttribute('d');
  await tap(page, slopes(page).first());
  await expect(guide).not.toHaveAttribute('d', straight!);
  await pass(page);
  await expect(lawn(page)).not.toHaveAttribute('data-live');
  expect(errors).toEqual([]);
});

test('passes the turn in a shared game', async ({ page }) => {
  await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await pass(page);
  await expect(status(page)).toHaveText("Player 2's turn. Make hoop 1.");
});

test('plays the short course with four', async ({ page }) => {
  await page.goto('/play/croquet');
  await choose(page, 'Players', '4');
  await choose(page, 'Course', 'short');
  await startGame(page);
  await expect(frame(page).locator('[data-ball]')).toHaveCount(4);
  await expect(frame(page).locator('.croq-tag')).toHaveCount(4);
  await fits(page);
});

test('plays Croquet at an online table', async ({ page, browser, baseURL }) => {
  const { close, guest } = await seatTwo(page, browser, baseURL!, 'croquet', false, true);
  await expect(status(guest)).toHaveText('Waiting…');
  const ground = frame(page).locator('[data-slopes] path').first();
  await expect(frame(guest).locator('[data-slopes] path').first()).toHaveAttribute(
    'd',
    (await ground.getAttribute('d'))!,
  );
  await pass(page);
  await expect(lawn(guest)).toHaveAttribute('data-live', 'true', { timeout: 10000 });
  await expect(status(guest)).toHaveText('Make hoop 1.');
  await close();
});
