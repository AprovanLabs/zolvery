import { expect, type Page, test } from '@playwright/test';
import { choose, seatTwo, startGame } from './people';

const HOLD = '[data-tone="hold"]';
const TARGET = '[data-mark="dot"], [data-mark="ring"]';

async function open(page: Page, players: string, shared = false) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/forkfoot');
  await choose(page, 'Players', players);
  if (shared) await choose(page, players === '2' ? 'Opponent' : 'Opponents', 'person');
  await startGame(page);
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

test('sets off up the valley against three bots @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await open(page, '4');
  await expect(game.locator('.z-seat')).toHaveCount(4);
  await expect(game.locator('.ff-inn')).toHaveCount(6);
  await expect(game.locator('.ff-bog')).toHaveCount(6);
  const camp = game.locator(`.ff-wait${HOLD}`);
  await expect(camp).toBeVisible({ timeout: 15_000 });
  await expect(status).toBeInViewport();
  // A bot may send the traveler straight back, so note that it left.
  await camp.evaluate((el) => {
    new MutationObserver(() => {
      if (el.getAttribute('aria-label')?.includes('start: 1')) document.body.dataset.left = '1';
    }).observe(el, { attributes: true });
  });
  const to = game.locator(TARGET).first();
  if (isMobile) await to.tap();
  else await to.click();
  await expect(game.locator('body')).toHaveAttribute('data-left', '1');
  await expect(game.locator(HOLD).first()).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('moves by keyboard and rolls by hand', async ({ page }) => {
  const { game, errors, status } = await open(page, '2', true);
  await expect(game.locator(HOLD).first()).toBeVisible();
  await game.getByRole('switch', { name: 'Auto-roll' }).click();
  await game.locator('[data-cell="0"]').focus();
  await page.keyboard.press('ArrowUp');
  await expect(game.locator('[data-mark="dot"]:focus')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(
    game.getByRole('button', { name: "Player 1's travelers at the start: 1" }),
  ).toBeVisible();
  const roll = game.getByRole('button', { name: 'Roll', exact: true });
  await expect(roll).toBeVisible();
  await expect(status).toContainText('Roll the die');
  await expect(game.locator(HOLD)).toHaveCount(0);
  // A roll into mud passes the turn, so roll until someone can move.
  await expect(async () => {
    if (await roll.isVisible()) await roll.click();
    await expect(game.locator(HOLD).first()).toBeVisible({ timeout: 1500 });
  }).toPass();
  expect(errors).toEqual([]);
});

test('finishes a game of Forkfoot', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors, status } = await open(page, '3', true);
  await expect(game.locator(HOLD).first()).toBeVisible();
  const frame = page.frames()[1];
  const again = page.getByRole('button', { name: 'Play again' });
  for (let i = 0; i < 800 && !(await again.isVisible()); i++) {
    await frame.evaluate(() => {
      // Where both travelers can land, the game asks which one goes.
      if (document.querySelector('[role="status"]')?.textContent?.includes('Which traveler')) {
        document.querySelector<HTMLElement>('[data-tone="hold"]')?.click();
        return;
      }
      const all = [...document.querySelectorAll<HTMLElement>('[data-mark="dot"]')];
      all.sort((a, b) => Number(b.dataset.cell) - Number(a.dataset.cell));
      const pick =
        document.querySelector<HTMLElement>('.ff-goal[data-mark]') ??
        all[0] ??
        document.querySelector<HTMLElement>('[data-mark="ring"]');
      pick?.click();
    });
    await page.waitForTimeout(30);
  }
  await expect(status).toContainText('both travelers at the top');
  await again.click();
  await expect(game.getByRole('button', { name: /at the start: 2/ })).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('plays Forkfoot at an online table', async ({ page, browser, baseURL }) => {
  const { ada, host, away, close } = await seatTwo(
    page,
    browser,
    baseURL!,
    'forkfoot',
    false,
    true,
  );
  await expect(
    away.getByRole('button', { name: `${ada}'s travelers at the start: 2` }),
  ).toBeVisible();
  await expect
    .poll(async () => (await host.locator(HOLD).count()) + (await away.locator(HOLD).count()))
    .toBeGreaterThan(0);
  const [mine, theirs] = (await host.locator(HOLD).count()) ? [host, away] : [away, host];
  await expect(theirs.locator(HOLD)).toHaveCount(0);
  await mine.locator(TARGET).first().click();
  await expect(theirs.getByRole('button', { name: /at the start: 1/ })).toBeVisible();
  await close();
});
