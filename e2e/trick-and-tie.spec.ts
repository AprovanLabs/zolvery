import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { seatTwo } from './people';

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
  await page.goto('/play/trick-and-tie?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(held(game)).toHaveCount(3);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const button = (game: FrameLocator, name: string | RegExp) =>
  game.getByRole('button', { name, exact: true });

test('plays Trick and Tie to the end @phone', async ({ page }) => {
  test.setTimeout(120_000);
  const { game, errors, status } = await open(page);
  await expect(status).toHaveText('Your lead. Win two of three tricks.');
  const top = (await hand(game).boundingBox())!.y;
  await tap(cards(game).first());
  const next = button(game, /^Deal hand/);
  const end = game.getByRole('region', { name: 'Hands' });
  const accept = button(game, 'Accept');
  const any = cards(game).or(accept).or(next).or(end);
  await expect(any.first()).toBeVisible({ timeout: 15_000 });
  if (await cards(game).count())
    expect(Math.abs((await hand(game).boundingBox())!.y - top)).toBeLessThan(4);
  for (let i = 0; i < 120; i++) {
    await expect(any.first()).toBeVisible({ timeout: 15_000 });
    if (await end.count()) break;
    if (await next.count()) await next.click();
    else if (await accept.count()) await accept.click();
    else if (i % 6 === 5 && (await button(game, 'Dare').count())) {
      await button(game, 'Dare').click();
      await button(game, 'Dare for the game').click();
    } else await tap(cards(game).last());
    await page.waitForTimeout(100);
  }
  await expect(end).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Trick and Tie by keyboard', async ({ page }) => {
  const { game, errors } = await open(page);
  await cards(game).first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(cards(game).nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(held(game)).toHaveCount(2);
  await expect(cards(game).or(button(game, 'Accept')).first()).toBeFocused({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('dares at an online table of Trick and Tie', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(
    page,
    browser,
    baseURL!,
    'trick-and-tie',
    false,
    false,
  );
  await expect(held(away)).toHaveCount(3);
  await button(host, 'Dare').click();
  await button(host, 'Cancel').click();
  await expect(cards(host)).toHaveCount(3);
  await tap(cards(host).first());
  await expect(away.getByRole('status')).toHaveText(/or give it up/);
  await button(away, 'Dare').click();
  await button(away, 'Dare for the game').click();
  await expect(host.getByRole('status')).toHaveText(/dares them|dares you/);
  await button(host, 'Fold').click();
  await expect(away.getByRole('heading', { name: 'You win 1 point' })).toBeVisible();
  await button(host, 'Deal hand 2').click();
  await button(away, 'Deal hand 2').click();
  await expect(held(host)).toHaveCount(3);
  await button(away, 'Dare').click();
  await button(away, 'Dare for the game').click();
  await button(host, 'Accept').click();
  await expect(away.getByText('For the whole game')).toBeVisible();
  await tap(cards(away).first());
  await tap(cards(host).first());
  await expect(held(host)).toHaveCount(2);
  await close();
});
