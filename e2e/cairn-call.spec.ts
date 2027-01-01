import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const seats = (game: FrameLocator) => game.locator('.z-seat');
const calls = (game: FrameLocator) => game.getByRole('button', { name: /^Call / });
const moves = (game: FrameLocator) => game.locator('button.cc-move:enabled');
const next = (game: FrameLocator) => game.getByRole('button', { name: 'Start round 2' });
const track = (game: FrameLocator) => game.getByRole('img', { name: /^Standings/ });
const over = (game: FrameLocator) => game.getByRole('status').filter({ hasText: /wins, with/ });
const status = (game: FrameLocator) => game.getByRole('status');

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/cairn-call?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(track(game)).toBeVisible();
  return { game, errors };
}

const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);

async function makeCall(game: FrameLocator) {
  await calls(game).first().click();
  const held = game.locator('.cc-call[aria-pressed="true"]');
  await expect(status(game)).toContainText('Again to call');
  await held.click();
  await expect(calls(game)).toHaveCount(0);
}

async function slide(game: FrameLocator, touch: boolean) {
  const m = moves(game).first();
  if (touch) {
    await m.tap();
    await expect(game.locator('.cc-ghost').first()).toBeVisible();
    await m.tap();
  } else await m.click();
}

/** How many stones are drawn, and how many pairs of them overlap. */
const drawn = (game: FrameLocator) =>
  game.locator('.cc-track [data-piece]').evaluateAll((els) => {
    const boxes = els.map((el) => el.parentElement!.getBoundingClientRect());
    let overlaps = 0;
    boxes.forEach((a, i) => {
      for (const b of boxes.slice(i + 1))
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
          overlaps++;
    });
    return { stones: boxes.length, overlaps };
  });

/** Waits until this player can act or the round is over. */
async function ready(game: FrameLocator) {
  await expect(
    game.locator('button.cc-move:enabled, button.cc-call').or(over(game)).first(),
  ).toBeVisible({ timeout: 15_000 });
}

async function finishRound(game: FrameLocator, touch: boolean) {
  for (let i = 0; i < 40; i++) {
    await ready(game);
    expect(await drawn(game)).toEqual({ stones: 4, overlaps: 0 });
    if (await over(game).count()) return;
    if (await calls(game).count()) await makeCall(game);
    const before = await track(game).getAttribute('aria-label');
    await slide(game, touch);
    await expect(track(game)).not.toHaveAttribute('aria-label', before!);
  }
  throw new Error('The round never ended');
}

test('plays two rounds of Cairn Call @phone', async ({ page, hasTouch }) => {
  test.setTimeout(90_000);
  const { game, errors } = await open(page);
  await expect(seats(game)).toHaveCount(2);
  await expect(game.getByText('Round 1 of 2')).toBeVisible();
  await ready(game);
  await expect(moves(game)).toHaveCount(3);
  await expect(game.getByRole('img', { name: /^Moves next turn/ })).toBeVisible();
  if (!hasTouch) {
    await moves(game).first().hover();
    await expect(game.locator('.cc-ghost').first()).toBeVisible();
  }
  const place = () =>
    game.locator('.cc-desk').evaluate((el) => el.getBoundingClientRect().top + scrollY);
  await page.waitForTimeout(500);
  const top = await place();

  await finishRound(game, hasTouch);
  await expect(status(game)).toContainText('wins');
  expect(Math.abs((await place()) - top)).toBeLessThan(4);
  await next(game).click();
  await expect(game.getByText('Round 2 of 2')).toBeVisible();
  await finishRound(game, hasTouch);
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
  await page.keyboard.press('c');
  await expect(game.locator('.cc-call[aria-pressed="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(game.locator('.cc-call[aria-pressed="true"]')).toHaveCount(0);
  await page.keyboard.press('c');
  await page.keyboard.press('c');
  await expect(calls(game).nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(calls(game)).toHaveCount(0);
  const label = (await moves(game).first().getAttribute('aria-label'))!;
  const key = ['Curl', 'Pebble', 'Slate', 'Flint'].findIndex((n) => label.includes(n)) + 1;
  const before = await track(game).getAttribute('aria-label');
  await page.keyboard.press(String(key));
  await expect(track(game)).not.toHaveAttribute('aria-label', before!);
  await ready(game);
  expect(errors).toEqual([]);
});

test('takes turns at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'cairn-call', false, true);
  await expect(track(away)).toBeVisible();
  await expect(track(host)).toBeVisible();
  await expect.poll(async () => (await moves(host).count()) + (await moves(away).count())).toBe(3);
  const first = (await moves(host).count()) ? host : away;
  const second = first === host ? away : host;
  await makeCall(first);
  await expect(status(second)).toContainText('Called');
  await slide(first, false);
  await expect(moves(second)).toHaveCount(3);
  await expect(calls(second)).toHaveCount(3);
  await slide(second, false);
  await expect(moves(first)).toHaveCount(3);
  await close();
});
