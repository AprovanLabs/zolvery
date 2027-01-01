import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { choose, seatTwo, startGame } from './people';

const HOLD = '[data-tone="hold"]';

async function open(page: Page, players: string, shared = false, pieces = '3') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/yut-nori');
  await choose(page, 'Players', players);
  if (shared) await choose(page, players === '2' ? 'Opponent' : 'Opponents', 'person');
  await choose(page, 'Pieces each', pieces);
  await startGame(page);
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

/** The cell a throw from the start lands on. */
const first = async (game: FrameLocator) => {
  const label = await game.getByRole('group', { name: /Sticks, total/ }).getAttribute('aria-label');
  return game.locator(`[data-cell="${label!.slice(-1)}"]`);
};

test('brings a piece in against three bots @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await open(page, '4');
  await expect(game.locator('.z-seat')).toHaveCount(4);
  await expect(game.getByRole('img', { name: /Stick showing/ })).toHaveCount(4);
  const bench = game.locator(`.yn-bench${HOLD}`);
  await expect(bench).toBeVisible({ timeout: 15_000 });
  await expect(status).toBeInViewport();
  const to = await first(game);
  await expect(to).toHaveAttribute('data-mark', /dot|ring/);
  // A bot may send the piece straight back, so note that it left.
  await bench.evaluate((el) => {
    new MutationObserver(() => {
      if (el.getAttribute('aria-label')?.includes('waiting: 2')) document.body.dataset.left = '1';
    }).observe(el, { attributes: true });
  });
  if (isMobile) await bench.tap();
  else await bench.click();
  await expect(game.locator('body')).toHaveAttribute('data-left', '1');
  await expect(game.locator(HOLD).first()).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('moves by keyboard and by pressing where the piece lands', async ({ page }) => {
  const { game, errors } = await open(page, '2', true);
  const bench = game.locator(`.yn-bench${HOLD}`);
  await expect(bench).toBeVisible();
  const to = await first(game);
  await game.locator('[data-cell="23"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(bench).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(to).toHaveAttribute('aria-label', /piece/);

  await expect(game.locator(HOLD).first()).toBeVisible();
  const before = await game.locator('.yn-board').innerHTML();
  await game.locator('[data-mark]').first().click();
  await expect.poll(() => game.locator('.yn-board').innerHTML()).not.toBe(before);
  expect(errors).toEqual([]);
});

test('throws by hand when automatic rolling is off', async ({ page }) => {
  const { game, errors, status } = await open(page, '2', true);
  await game.getByRole('switch', { name: 'Auto-roll' }).click();
  await game.locator(HOLD).first().click();
  const roll = game.getByRole('button', { name: 'Roll', exact: true });
  await expect(roll).toBeVisible();
  await expect(status).toContainText(/Throw/);
  await expect(game.locator(HOLD)).toHaveCount(0);
  await roll.click();
  await expect(game.locator(HOLD).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('finishes a game of Yut Nori for three', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors, status } = await open(page, '3', true, '2');
  await expect(game.locator(HOLD).first()).toBeVisible();
  const frame = page.frames()[1];
  const again = page.getByRole('button', { name: 'Play again' });
  for (let i = 0; i < 800 && !(await again.isVisible()); i++) {
    await frame.evaluate((hold) => document.querySelector<HTMLElement>(hold)?.click(), HOLD);
    await page.waitForTimeout(30);
  }
  await expect(status).toHaveText('All 2 pieces are home.');
  await again.click();
  await expect(game.getByRole('button', { name: /waiting: 2/ })).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('plays Yut Nori at an online table', async ({ page, browser, baseURL }) => {
  const { ada, host, away, close } = await seatTwo(
    page,
    browser,
    baseURL!,
    'yut-nori',
    false,
    true,
  );
  await expect(away.getByRole('button', { name: `${ada}'s pieces waiting: 3` })).toBeVisible();
  await expect
    .poll(async () => (await host.locator(HOLD).count()) + (await away.locator(HOLD).count()))
    .toBeGreaterThan(0);
  const [mine, theirs] = (await host.locator(HOLD).count()) ? [host, away] : [away, host];
  await expect(theirs.locator(HOLD)).toHaveCount(0);
  await mine.locator(HOLD).first().click();
  await expect(theirs.getByRole('button', { name: /pieces waiting: 2/ })).toBeVisible();
  await close();
});
