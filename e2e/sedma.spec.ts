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
  await page.goto('/play/sedma?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(held(game)).toHaveCount(4);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const stop = (game: FrameLocator) => game.getByRole('button', { name: /^(Take|Let it go)/ });
const deck = (game: FrameLocator) => game.getByText(/left in the deck/);

/** Plays or stops until the first trick is over. */
async function finishTrick(game: FrameLocator) {
  const full = await deck(game).innerText();
  await expect(async () => {
    if ((await deck(game).innerText()) === full) {
      await expect(cards(game).or(stop(game)).first()).toBeVisible({ timeout: 3000 });
      if (await stop(game).count()) await stop(game).click();
      else await tap(cards(game).first());
    }
    await expect(deck(game)).not.toHaveText(full, { timeout: 2000 });
  }).toPass({ timeout: 30_000 });
}

test('plays Sedma through a whole hand @phone', async ({ page }) => {
  test.setTimeout(120_000);
  const { game, errors, status } = await open(page);
  await expect(status).toHaveText('Your lead. Aces and tens are worth 10.');
  await expect(deck(game)).toHaveText('24 left in the deck');
  const top = (await hand(game).boundingBox())!.y;
  await finishTrick(game);
  await expect(cards(game).or(stop(game)).first()).toBeVisible({ timeout: 15_000 });
  expect(Math.abs((await hand(game).boundingBox())!.y - top)).toBeLessThan(4);
  const next = game.getByRole('button', { name: 'Deal hand 2' });
  const end = game.getByRole('region', { name: 'Hands' });
  const any = cards(game).or(stop(game)).or(next).or(end);
  for (let i = 0; i < 40; i++) {
    await expect(any.first()).toBeVisible({ timeout: 15_000 });
    if ((await next.count()) || (await end.count())) break;
    if (await stop(game).count()) await stop(game).click();
    else await tap(cards(game).first());
    await page.waitForTimeout(100);
  }
  if (await next.count()) {
    await expect(game.getByRole('heading', { name: /wins? \d points?/ })).toBeVisible();
    await next.click();
    await expect(deck(game)).toHaveText('24 left in the deck');
    await expect(held(game)).toHaveCount(4);
  } else await expect(end).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Sedma in pairs @phone', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Players', '4');
  await expect(deck(game)).toHaveText('16 left in the deck');
  await expect(game.getByRole('list', { name: 'Team scores' }).locator('.z-seat')).toHaveCount(2);
  await finishTrick(game);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('plays Sedma by keyboard', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await cards(game).first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(cards(game).nth(1)).toBeFocused();
  await expect(status).toContainText('can beat');
  await page.keyboard.press('Enter');
  await expect(game.locator('.z-play[data-played]').first()).toBeVisible();
  await expect(cards(game).first()).toBeFocused({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('plays Sedma at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'sedma', false, true);
  await expect(held(away)).toHaveCount(4);
  await tap(cards(host).first());
  await expect(away.getByRole('status')).toHaveText(/any card/);
  await tap(cards(away).first());
  await expect(stop(host).or(host.getByText('22 left in the deck')).first()).toBeVisible();
  if (await stop(host).count()) await stop(host).click();
  await expect(away.getByText('22 left in the deck')).toBeVisible();
  await close();
});
