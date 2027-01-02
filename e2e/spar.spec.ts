import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const hand = (game: FrameLocator) => game.getByRole('group', { name: 'Your hand' });
const held = (game: FrameLocator) => hand(game).locator('.z-card');
const cards = (game: FrameLocator) => hand(game).locator('button:enabled');
const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
// Cards overlap, so press the corner that shows.
const tap = (card: Locator) => card.click({ position: { x: 10, y: 30 } });

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/spar?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(held(game)).toHaveCount(5);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

async function act(game: FrameLocator) {
  await expect(cards(game).first()).toBeVisible({ timeout: 15_000 });
  const before = await held(game).count();
  await tap(cards(game).last());
  await expect(held(game)).toHaveCount(before - 1);
}

test('plays a hand of Spar and deals the next @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors, status } = await open(page);
  await expect(status).toHaveText('Your lead. Only the fifth trick counts.');
  const top = (await game.locator('.z-table').boundingBox())!.y;
  await act(game);
  await expect(cards(game).first()).toBeVisible({ timeout: 15_000 });
  expect(Math.abs((await game.locator('.z-table').boundingBox())!.y - top)).toBeLessThan(4);
  for (let i = 0; i < 3; i++) await act(game);
  const next = game.getByRole('button', { name: 'Deal hand 2' });
  // Whoever won the fourth trick turns over every last card.
  await expect(cards(game).or(next).first()).toBeVisible({ timeout: 15_000 });
  if (await cards(game).count()) await tap(cards(game).first());
  await expect(next).toBeVisible({ timeout: 15_000 });
  await expect(game.getByRole('heading', { name: /wins? \d points?/ })).toBeVisible();
  await next.click();
  await expect(game.getByText('Hand 2')).toBeVisible();
  await expect(held(game)).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('seats six at Spar @phone', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Players', '6');
  await expect(game.locator('.z-seat')).toHaveCount(6);
  await act(game);
  await expect(game.getByRole('list', { name: 'Trick 2 of 5' })).toBeVisible({ timeout: 15_000 });
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('plays Spar by keyboard', async ({ page }) => {
  const { game, errors } = await open(page);
  await cards(game).first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(cards(game).nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(held(game)).toHaveCount(4);
  await expect(cards(game).first()).toBeFocused({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('plays Spar at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'spar', false, true);
  await expect(held(away)).toHaveCount(5);
  await tap(cards(host).first());
  await expect(away.getByRole('status')).toHaveText(/Follow|any card/);
  await tap(cards(away).first());
  await expect(host.getByRole('group', { name: 'Last trick' })).toBeVisible();
  await close();
});
