import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const seats = (game: FrameLocator) => game.locator('.z-seat');
const calls = (game: FrameLocator) => game.getByRole('button', { name: /^Forecast / });
const moves = (game: FrameLocator) => game.locator('button.sf-move:enabled');
const next = (game: FrameLocator) => game.getByRole('button', { name: 'Start race 2' });
const track = (game: FrameLocator) => game.getByRole('img', { name: /^Race order/ });
const over = (game: FrameLocator) => game.getByRole('status').filter({ hasText: /wins, with/ });
const status = (game: FrameLocator) => game.getByRole('status');

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/snail-forecast?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(track(game)).toBeVisible();
  return { game, errors };
}

const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);

async function forecast(game: FrameLocator) {
  await calls(game).first().click();
  const held = game.locator('.sf-call[aria-pressed="true"]');
  await expect(status(game)).toContainText('Again to forecast');
  await held.click();
  await expect(calls(game)).toHaveCount(0);
}

async function crawl(game: FrameLocator, touch: boolean) {
  const m = moves(game).first();
  if (touch) {
    await m.tap();
    await expect(game.locator('.sf-ghost').first()).toBeVisible();
    await m.tap();
  } else await m.click();
}

/** Waits until this player can act or the race is over. */
async function ready(game: FrameLocator) {
  await expect(
    game.locator('button.sf-move:enabled, button.sf-call').or(over(game)).first(),
  ).toBeVisible({ timeout: 15_000 });
}

async function finishRace(game: FrameLocator, touch: boolean) {
  for (let i = 0; i < 40; i++) {
    await ready(game);
    if (await over(game).count()) return;
    if (await calls(game).count()) await forecast(game);
    const before = await track(game).getAttribute('aria-label');
    await crawl(game, touch);
    await expect(track(game)).not.toHaveAttribute('aria-label', before!);
  }
  throw new Error('The race never ended');
}

test('plays two races of Snail Forecast @phone', async ({ page, hasTouch }) => {
  test.setTimeout(90_000);
  const { game, errors } = await open(page);
  await expect(seats(game)).toHaveCount(2);
  await expect(game.getByText('Race 1 of 2')).toBeVisible();
  await ready(game);
  await expect(moves(game)).toHaveCount(3);
  await expect(game.getByRole('img', { name: /^Moves next turn/ })).toBeVisible();
  if (!hasTouch) {
    await moves(game).first().hover();
    await expect(game.locator('.sf-ghost').first()).toBeVisible();
  }
  const place = () =>
    game.locator('.sf-desk').evaluate((el) => el.getBoundingClientRect().top + scrollY);
  await page.waitForTimeout(500);
  const top = await place();

  await finishRace(game, hasTouch);
  await expect(status(game)).toContainText('wins');
  expect(Math.abs((await place()) - top)).toBeLessThan(4);
  await next(game).click();
  await expect(game.getByText('Race 2 of 2')).toBeVisible();
  await finishRace(game, hasTouch);
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('seats four and plays by keyboard @phone', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Players', '4');
  await expect(seats(game)).toHaveCount(4);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  await ready(game);
  await moves(game).first().focus();
  await page.keyboard.press('f');
  await expect(game.locator('.sf-call[aria-pressed="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(game.locator('.sf-call[aria-pressed="true"]')).toHaveCount(0);
  await page.keyboard.press('f');
  await page.keyboard.press('f');
  await expect(calls(game).nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(calls(game)).toHaveCount(0);
  const label = (await moves(game).first().getAttribute('aria-label'))!;
  const key = ['Swirl', 'Dot', 'Stripe', 'Zigzag'].findIndex((n) => label.includes(n)) + 1;
  const before = await track(game).getAttribute('aria-label');
  await page.keyboard.press(String(key));
  await expect(track(game)).not.toHaveAttribute('aria-label', before!);
  await ready(game);
  expect(errors).toEqual([]);
});

test('takes turns at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(
    page,
    browser,
    baseURL!,
    'snail-forecast',
    false,
    true,
  );
  await expect(track(away)).toBeVisible();
  await expect(track(host)).toBeVisible();
  await expect.poll(async () => (await moves(host).count()) + (await moves(away).count())).toBe(3);
  const first = (await moves(host).count()) ? host : away;
  const second = first === host ? away : host;
  await forecast(first);
  await expect(status(second)).toContainText('Forecast:');
  await crawl(first, false);
  await expect(moves(second)).toHaveCount(3);
  await expect(calls(second)).toHaveCount(3);
  await crawl(second, false);
  await expect(moves(first)).toHaveCount(3);
  await close();
});
