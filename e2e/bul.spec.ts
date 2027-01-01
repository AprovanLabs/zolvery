import { expect, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const movable = '[data-tone="hold"]';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/bul?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors };
}

test('moves pieces along the road in Bul @phone', async ({ page }) => {
  const { game, errors } = await open(page);
  await expect(game.getByRole('img', { name: /Die showing/ })).toHaveCount(4);
  const marked = await game.getByRole('img', { name: 'Die showing 1' }).count();
  const by = marked || 5;
  await expect(game.getByRole('group', { name: `Dice, total ${by}` })).toBeVisible();
  await game.getByRole('button', { name: 'Your home: 5 waiting, enter one' }).click();
  await expect(game.getByRole('button', { name: /Your home: 4 waiting/ })).toBeVisible();
  await expect(
    game.getByRole('button', { name: new RegExp(`^Space ${by}, Your piece`) }),
  ).toBeVisible();

  // Pressing the marked space moves the piece too.
  await expect(game.locator(movable).first()).toBeVisible({ timeout: 10_000 });
  const road = game.getByRole('group', { name: 'Road' });
  const before = await road.innerHTML();
  await game.locator('[data-mark]').first().click();
  await expect.poll(() => road.innerHTML()).not.toBe(before);
  expect(errors).toEqual([]);
});

test('plays Bul by keyboard and rolls by hand', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  const home = game.getByRole('button', { name: "Player 1's home: 5 waiting, enter one" });
  await home.focus();
  await page.keyboard.press('ArrowRight');
  await expect(home).not.toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(home).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(game.getByRole('button', { name: /Player 1's home: 4 waiting/ })).toBeVisible();

  await game.getByRole('switch', { name: 'Auto-roll' }).click();
  await game.getByRole('button', { name: "Player 2's home: 5 waiting, enter one" }).click();
  await game.getByRole('button', { name: 'Roll' }).click();
  await expect(game.locator(movable).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('finishes a game of Bul', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(game.locator(movable).first()).toBeVisible();
  const frame = page.frames()[1];
  const again = page.getByRole('button', { name: 'Play again' });
  for (let i = 0; i < 400 && !(await again.isVisible()); i++) {
    await frame.evaluate(() => {
      const pick =
        document.querySelector<HTMLElement>('[data-mark="ring"]:not([aria-disabled])') ??
        document.querySelector<HTMLElement>('[data-tone="hold"]');
      pick?.click();
    });
    await page.waitForTimeout(30);
  }
  await expect(game.getByRole('status')).toContainText('no free pieces left');
  await again.click();
  await expect(game.getByRole('button', { name: /home: 5 waiting/ })).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('plays Bul at an online table', async ({ page, browser, baseURL }) => {
  const { ada, host, away, close } = await seatTwo(page, browser, baseURL!, 'bul');
  await expect
    .poll(async () => (await host.locator(movable).count()) + (await away.locator(movable).count()))
    .toBeGreaterThan(0);
  const [now, next] = (await host.locator(movable).count()) ? [host, away] : [away, host];
  await now.getByRole('button', { name: 'Your home: 5 waiting, enter one' }).click();
  await expect(next.getByRole('button', { name: /home: 4 waiting/ })).toBeVisible();
  await next.locator(movable).first().click();
  await expect(now.getByRole('button', { name: /home: 4 waiting/ })).toHaveCount(2);
  // Each player sees their own home at the bottom.
  const mine = await away.getByRole('button', { name: /Your home/ }).boundingBox();
  const theirs = await away
    .getByRole('button', { name: new RegExp(`${ada}'s home`) })
    .boundingBox();
  expect(mine!.y).toBeGreaterThan(theirs!.y);
  await close();
});
