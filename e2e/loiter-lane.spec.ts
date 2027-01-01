import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const lane = (game: FrameLocator) => game.getByRole('group', { name: 'Lane' });
const open = (game: FrameLocator) => lane(game).locator('button:not([aria-disabled])');
const stop = (game: FrameLocator, i: number) =>
  game.getByRole('button', { name: new RegExp(`^Stop ${i + 1},`) });
const taken = (game: FrameLocator) => game.locator('[data-stop] > :is(.ll-taken, .ll-walker)');

async function start(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/loiter-lane?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(open(game)).toHaveCount(20);
  return { game, errors, status: game.getByRole('status') };
}

const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);

/** The nearest free stop ahead. */
async function nearest(game: FrameLocator): Promise<Locator> {
  const all = await open(game)
    .locator('[data-stop]')
    .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-stop'))));
  return stop(game, Math.min(...all));
}

async function go(at: Locator, touch: boolean) {
  if (!touch) return at.click();
  await at.tap();
  await at.tap();
}

test('strolls to the end against the bot @phone', async ({ page, isMobile }) => {
  test.setTimeout(60_000);
  const { game, errors, status } = await start(page);
  await expect(status).toContainText('Pick any stop ahead.');
  await expect(game.getByRole('list', { name: 'Order of play' }).getByRole('listitem')).toHaveCount(
    4,
  );
  const place = () => lane(game).evaluate((el) => el.getBoundingClientRect().top + scrollY);
  await page.waitForTimeout(500);
  const top = await place();

  if (isMobile) {
    await stop(game, 2).tap();
    await expect(status).toContainText('Tap again.');
    await expect(taken(game)).toHaveCount(0);
    await stop(game, 2).tap();
  } else {
    await stop(game, 2).hover();
    await expect(status).toContainText(/^\+\d/);
    await stop(game, 2).click();
  }
  await expect(stop(game, 2)).toHaveAccessibleName(/Your walker|taken by You/);

  const again = page.getByRole('button', { name: 'Play again' });
  for (let i = 0; i < 8; i++) {
    await expect
      .poll(async () => (await again.isVisible()) || (await open(game).count()) > 0, {
        timeout: 15_000,
      })
      .toBe(true);
    if (await again.isVisible()) break;
    if (i === 3) expect(Math.abs((await place()) - top)).toBeLessThan(4);
    const before = await taken(game).count();
    await go(await nearest(game), isMobile);
    await expect.poll(() => taken(game).count()).toBeGreaterThan(before);
  }
  await expect(again).toBeVisible({ timeout: 15_000 });
  await expect(status).toHaveText('Everyone has gone home.');
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('seats four on a longer lane @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await start(page);
  await reconfigure(page, 'Players', '4');
  await expect(game.locator('.z-seat')).toHaveCount(4);
  await expect(open(game)).toHaveCount(30);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  await go(stop(game, 0), isMobile);
  await expect(stop(game, 0)).toHaveAccessibleName(/Your walker, 2 stops left/);
  await expect(taken(game)).toHaveCount(7, { timeout: 15_000 });
  await expect(status).toContainText('Pick a stop ahead.');
  expect(errors).toEqual([]);
});

test('two people share a device by keyboard', async ({ page }) => {
  const { game, errors, status } = await start(page);
  await reconfigure(page, 'Opponent', 'person');
  await page.mouse.move(0, 0);
  await expect(status).toContainText("Player 1's turn.");
  await stop(game, 0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(stop(game, 1)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(stop(game, 8)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(stop(game, 9)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(status).toContainText("Player 2's turn.");
  await page.keyboard.press('ArrowRight');
  await expect(stop(game, 0)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(stop(game, 0)).toHaveAccessibleName(/Player 2's walker/);
  expect(errors).toEqual([]);
});

test('takes turns at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'loiter-lane', false, true);
  await expect(lane(away).getByRole('button')).toHaveCount(20);
  const first = (await open(host).count()) ? host : away;
  const second = first === host ? away : host;
  await expect(open(second)).toHaveCount(0);
  await stop(first, 3).click();
  await expect(stop(second, 3)).toHaveAccessibleName(/walker, 3 stops left/);
  await stop(second, 5).click();
  await expect(stop(first, 5)).toHaveAccessibleName(/walker, 3 stops left/);
  await close();
});
