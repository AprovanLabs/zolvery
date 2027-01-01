import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const seats = (game: FrameLocator) => game.locator('.z-seat');
const stalls = (game: FrameLocator) => game.locator('button.te-stall');
const orders = (game: FrameLocator) => game.getByRole('button', { name: /^Fill order/ });
const keep = (game: FrameLocator) => game.getByRole('button', { name: 'Keep goods' });
const closed = (game: FrameLocator) => game.getByText('Final scores');

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/two-errands?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.te-stall')).toHaveCount(6);
  return { game, errors };
}

const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);

const ready = (game: FrameLocator) =>
  expect(stalls(game).or(closed(game)).first()).toBeVisible({ timeout: 15_000 });

/** Visits a stall, preferring one that fills an order. */
async function errand(game: FrameLocator, save = false) {
  const good = game.locator('button.te-stall:has(.te-opens)');
  const fills = (await good.count()) > 0;
  await (fills ? good : stalls(game)).first().click();
  if (!fills) return;
  await expect(keep(game)).toBeVisible();
  await (save ? keep(game) : orders(game).first()).click();
  await expect(keep(game)).toHaveCount(0);
}

test('plays Two Errands to the end @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors } = await open(page);
  await expect(seats(game)).toHaveCount(2);
  await expect(game.locator('.te-order')).toHaveCount(4);
  await expect(game.getByText('Round 1 of 6')).toBeVisible();
  await ready(game);
  const place = () =>
    game.locator('.te-bag').evaluate((el) => el.getBoundingClientRect().top + scrollY);
  await page.waitForTimeout(500);
  const top = await place();
  for (let i = 0; i < 12; i++) {
    await ready(game);
    await expect(game.getByText(`Round ${Math.floor(i / 2) + 1} of 6`)).toBeVisible();
    if (i === 6) expect(Math.abs((await place()) - top)).toBeLessThan(4);
    await errand(game, i === 2);
    await expect(game.getByRole('status')).not.toContainText(
      i % 2 ? 'second errand' : 'first errand',
    );
  }
  await expect(closed(game)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('seats four and plays by keyboard @phone', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Players', '4');
  await expect(seats(game)).toHaveCount(4);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  const status = game.getByRole('status');
  const indexOf = (all: string, pick: string) =>
    game.locator(all).evaluateAll((els, p) => els.findIndex((el) => el.matches(p)), pick);
  let saved = false;
  for (let i = 0; i < 12; i++) {
    await ready(game);
    const turn = i % 2 ? 'second errand' : 'first errand';
    await expect(status).toContainText(turn);
    await stalls(game).first().focus();
    const good = await indexOf('.te-stall', 'button:has(.te-opens)');
    const key = String((good >= 0 ? good : await indexOf('.te-stall', 'button')) + 1);
    await page.keyboard.press(key);
    if (good >= 0) {
      await expect(keep(game)).toBeVisible();
      if (saved) {
        await page.keyboard.press('abcd'[await indexOf('.te-order', 'button')]);
        break;
      }
      await page.keyboard.press('Escape');
      await expect(keep(game)).toHaveCount(0);
      await page.keyboard.press(key);
      await expect(keep(game)).toBeVisible();
      await page.keyboard.press('k');
      saved = true;
    }
    await expect(status).not.toContainText(turn);
  }
  await expect(game.locator('.z-seat-score').first()).not.toHaveText('0');
  expect(errors).toEqual([]);
});

test('takes turns at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'two-errands', false, true);
  await expect(host.locator('.te-stall')).toHaveCount(6);
  await expect(away.locator('.te-stall')).toHaveCount(6);
  await expect
    .poll(async () => (await stalls(host).count()) + (await stalls(away).count()))
    .toBe(6);
  const first = (await stalls(host).count()) ? host : away;
  const second = first === host ? away : host;
  await errand(first);
  await expect(stalls(second)).toHaveCount(5);
  await expect(first.getByRole('status')).toContainText(/Took|Filled/);
  await errand(second);
  await expect(stalls(first)).toHaveCount(4);
  await close();
});

test('passes one device between players', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  const bag = game.locator('.te-bag .te-counts');
  await ready(game);
  await expect(game.getByText('Player 2')).toBeVisible();
  const first = stalls(game).first();
  const fills = (await first.locator('.te-opens').count()) > 0;
  await first.click();
  if (fills) await keep(game).click();
  await expect(stalls(game)).toHaveCount(5);
  await expect(bag).toHaveAttribute('aria-label', 'Holding nothing');
  await errand(game, true);
  await expect(bag).toHaveAttribute('aria-label', 'Holding 2 apples');
  expect(errors).toEqual([]);
});
