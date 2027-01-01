import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/toad-and-thistle?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const offers = game.locator('.tt-offer');
  await expect(offers).toHaveCount(3);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return {
    game,
    offers,
    errors,
    status: game.getByRole('status'),
    done: game.getByRole('button', { name: /^Done/ }),
    lay: game.getByRole('button', { name: /lay \w+ here/ }),
    settle: game.getByRole('button', { name: /settle \w+ here/ }),
  };
}

type Opened = Awaited<ReturnType<typeof open>>;

const turn = (game: FrameLocator, t: number) =>
  expect(game.locator('.z-stat').first()).toContainText(`${t}/12`);

async function playTurn(o: Opened, t: number) {
  await turn(o.game, t);
  await o.offers.nth(t % 3).click();
  if (t < 12) await o.lay.first().click();
  if (await o.settle.count()) await o.settle.first().click();
  await o.done.click();
}

async function playOut(page: Page, o: Opened, from = 1) {
  for (let t = from; t <= 12; t++) await playTurn(o, t);
  await expect(page.getByText(/Grew a garden worth \d+ points?/)).toBeVisible();
}

test('grows a garden in Toad and Thistle @phone', async ({ page }) => {
  const o = await open(page);
  await expect(o.done).toBeDisabled();
  await o.offers.first().click();
  await expect(o.status).toContainText(/Lay the \w+ anywhere/);
  await o.lay.first().click();
  if (await o.settle.count()) await o.settle.first().click();
  await expect(o.done).toBeEnabled();
  const undo = o.game.getByRole('button', { name: 'Undo' });
  await undo.click();
  await expect(o.done).toBeDisabled();
  if (await o.lay.count()) await o.lay.first().click();
  if (await o.settle.count()) await o.settle.first().click();
  await o.done.click();
  await turn(o.game, 2);
  await undo.click();
  await turn(o.game, 1);
  await o.game.getByRole('button', { name: 'Hint' }).click();
  await expect(o.status).toContainText('Try this');
  await o.done.click();
  await playOut(page, o, 2);
  await expect(o.offers).toHaveCount(0);
  expect(o.errors).toEqual([]);
});

test('plays Toad and Thistle by keyboard', async ({ page }) => {
  const o = await open(page);
  await o.offers.first().focus();
  await page.keyboard.press('1');
  await expect(o.offers.first()).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(o.offers.first()).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  await expect(o.offers.first()).toHaveAttribute('aria-pressed', 'true');
  await o.lay.first().focus();
  await page.keyboard.press('Enter');
  await expect(o.lay).toHaveCount(0);
  if (await o.settle.count()) {
    await o.settle.first().focus();
    await page.keyboard.press('Enter');
  }
  await expect(o.done).toBeEnabled();
  await page.keyboard.press('Enter');
  await turn(o.game, 2);
  await page.keyboard.press('u');
  await turn(o.game, 1);
  expect(o.errors).toEqual([]);
});

test('ranks a daily Toad and Thistle', async ({ page }) => {
  await signIn(page.request, unique('toad'));
  const o = await open(page, 'daily');
  await expect(o.game.getByRole('button', { name: 'Hint' })).toHaveCount(0);
  await playTurn(o, 1);
  await turn(o.game, 2);
  await expect(o.game.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await playOut(page, o, 2);
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's garden/ })).toBeVisible();
});
