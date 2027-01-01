import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const hand = (game: FrameLocator) => game.getByRole('group', { name: 'Your hand' });
const cards = (game: FrameLocator) => hand(game).locator('button:enabled');
const stops = (game: FrameLocator) => game.getByRole('button', { name: /^Drive to / });
const visited = (game: FrameLocator) => game.locator('.tw-spot[data-state="gone"]');
const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/trumpwagon?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(hand(game).locator('.z-card')).toHaveCount(8);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

// Cards overlap, so press the corner that shows.
const tap = (card: Locator) => card.click({ position: { x: 10, y: 30 } });

/** Waits for this player's turn, or for `until`, and makes one move. */
async function act(game: FrameLocator, until?: Locator) {
  const any = cards(game).or(stops(game));
  await expect((until ? any.or(until) : any).first()).toBeVisible({ timeout: 15_000 });
  if (until && (await until.count())) return false;
  if (await stops(game).count()) {
    const before = await visited(game).count();
    await stops(game).first().click();
    await expect.poll(() => visited(game).count()).toBeGreaterThan(before);
  } else {
    const before = await hand(game).locator('.z-card').count();
    await tap(cards(game).last());
    await expect(hand(game).locator('.z-card')).toHaveCount(before - 1);
  }
  return true;
}

test('plays a hand of Trumpwagon and deals the next @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors, status } = await open(page);
  await expect(game.getByText(/Trump:/)).toBeVisible();
  await expect(game.getByText('Hand 1/2 · Trick 1/8')).toBeVisible();
  await expect(game.getByRole('img', { name: /^Wagon on / })).toBeVisible();

  const next = game.getByRole('button', { name: 'Deal hand 2' });
  const top = (await game.locator('.tw-table').boundingBox())!.y;
  await act(game);
  await act(game);
  await expect(cards(game).or(stops(game)).first()).toBeVisible({ timeout: 15_000 });
  // The layout holds still between turns.
  expect(Math.abs((await game.locator('.tw-table').boundingBox())!.y - top)).toBeLessThan(4);

  for (let i = 0; i < 16 && (await act(game, next)); i++);
  await expect(visited(game)).toHaveCount(8);
  await expect(game.getByText('Hand 1', { exact: true })).toBeVisible();
  await expect(status).toContainText('next hand');
  await next.click();
  await expect(game.getByText(/Hand 2\/2/)).toBeVisible();
  await expect(hand(game).locator('.z-card')).toHaveCount(8);
  expect(errors).toEqual([]);
});

test('seats four and finishes a one-hand match @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Players', '4');
  await expect(game.locator('.z-seat')).toHaveCount(4);
  await reconfigure(page, 'Length', 'one');
  await expect(game.getByText('Trick 1/8', { exact: true })).toBeVisible();
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  const over = status.filter({ hasText: 'Journey over.' });
  for (let i = 0; i < 16 && (await act(game, over)); i++);
  await expect(visited(game)).toHaveCount(8);
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Trumpwagon by keyboard', async ({ page }) => {
  const { game, errors } = await open(page);
  await expect(cards(game).first()).toBeVisible({ timeout: 15_000 });
  await cards(game).first().focus();
  await page.keyboard.press('Enter');
  await expect(hand(game).locator('.z-card')).toHaveCount(7);
  const any = cards(game).or(stops(game));
  await expect(any.first()).toBeFocused({ timeout: 15_000 });
  if (await stops(game).count()) {
    await expect(game.getByRole('status')).toContainText(/make .* trump/);
    await page.keyboard.press('Enter');
    await expect(visited(game).first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('plays Trumpwagon at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'trumpwagon', false, true);
  await expect(hand(away).locator('.z-card')).toHaveCount(8);
  await expect.poll(async () => (await cards(host).count()) + (await cards(away).count())).toBe(8);
  const first = (await cards(host).count()) ? host : away;
  const second = first === host ? away : host;
  await tap(cards(first).first());
  await expect(second.getByRole('status')).toHaveText(/Follow|Play any card/);
  await tap(cards(second).first());
  await expect
    .poll(async () => (await stops(host).count()) + (await stops(away).count()), {
      timeout: 10_000,
    })
    .toBeGreaterThan(1);
  const driver = (await stops(host).count()) ? host : away;
  const other = driver === host ? away : host;
  await expect(stops(driver).first()).toBeVisible();
  await expect(other.getByRole('status')).toContainText(/driving/i);
  const label = (await stops(driver).first().getAttribute('aria-label'))!;
  const suit = label.split(' ')[2];
  await stops(driver).first().click();
  await expect(other.locator('.tw-trump')).toContainText(new RegExp(suit, 'i'));
  await expect(visited(other)).toHaveCount(1);
  await close();
});
