import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const cards = (game: FrameLocator) =>
  game.getByRole('group', { name: 'Your hand' }).getByRole('button');
const primary = (game: FrameLocator) => game.locator('.nr-actions [data-primary]');
const weave = (game: FrameLocator) => game.locator('.nr-actions button').first();
const nests = (game: FrameLocator) => game.locator('.nr-nest');
const ready = (game: FrameLocator) =>
  expect(game.getByRole('button', { name: 'Choose a card' })).toBeVisible({ timeout: 15_000 });

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/nest-raiders?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(cards(game)).toHaveCount(4);
  return { game, errors };
}

const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);

/** Plays the first card in hand however it can be played. */
async function takeTurn(game: FrameLocator, i: number) {
  await ready(game);
  const card = cards(game).nth(i % 4);
  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  const target = game.locator('button.nr-spot');
  if (i % 3 === 0 && (await target.count())) await target.first().click();
  else if (await primary(game).isEnabled()) {
    if (i % 2) await card.click();
    else await primary(game).click();
  } else if (await target.count()) await target.first().click();
  else await weave(game).click();
}

test('plays Nest Raiders to the end @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors } = await open(page);
  await expect(nests(game)).toHaveCount(2);
  await expect(game.getByRole('status')).toContainText('Three alike make a hoard.');
  await expect(primary(game)).toBeDisabled();
  const hand = game.getByRole('group', { name: 'Your hand' });
  const place = () => hand.evaluate((el) => el.getBoundingClientRect().top + scrollY);
  await page.waitForTimeout(500);
  const top = await place();

  for (let round = 1; round <= 10; round++) {
    await expect(game.getByText(`Round ${round} of 10`)).toBeVisible();
    await ready(game);
    if (round === 5) expect(Math.abs((await place()) - top)).toBeLessThan(4);
    await takeTurn(game, round);
  }
  await expect(game.getByText('Final nests')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('seats four and plays by keyboard @phone', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Players', '4');
  await expect(nests(game)).toHaveCount(4);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  await ready(game);
  await cards(game).first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(cards(game).nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(cards(game).nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(cards(game).nth(1)).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('3');
  await expect(cards(game).nth(2)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('b');
  await expect(game.getByLabel('Your nest').getByLabel('Nest height 1 of 5')).toBeVisible();
  await expect(game.getByText('Round 2 of 10')).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('takes turns at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'nest-raiders', false, true);
  await expect(cards(away)).toHaveCount(4);
  const first = (await host.locator('.nr-nest[data-mine][aria-current]').count()) ? host : away;
  const second = first === host ? away : host;
  await ready(first);
  await expect(second.getByRole('button', { name: 'Waiting…' })).toBeDisabled();
  await cards(first).first().click();
  await weave(first).click();
  await ready(second);
  await expect(second.getByRole('status')).toContainText('builds 1 level');
  await cards(second).first().click();
  await weave(second).click();
  await expect(first.getByText('Round 2 of 10')).toBeVisible();
  await close();
});
