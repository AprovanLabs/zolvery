import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/color-claim?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const offers = (game: FrameLocator) => game.getByRole('button', { name: /, takes \d+ tile/ });

test('plays Color Claim against the bot @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await open(page);
  await expect(offers(game).first()).toBeVisible({ timeout: 10_000 });
  const pick = offers(game).first();
  const [color, gain] = (await pick.getAttribute('aria-label'))!.split(', takes ');
  if (isMobile) await pick.tap();
  else {
    await pick.hover();
    await expect(status).toContainText(`${color} takes ${gain}`);
    await pick.click();
  }
  await expect(status).toContainText(/Bot (took|switched).*Your turn/, { timeout: 10_000 });
  await expect(game.getByRole('button', { name: /held by Bot/ })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('finishes Color Claim between two people', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(game.getByRole('button', { name: /held by Player 1/ })).toBeVisible();
  const name = (await offers(game).first().getAttribute('aria-label'))!.split(',')[0];
  const key = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple'].indexOf(name) + 1;
  await offers(game).first().focus();
  await page.keyboard.press(String(key));
  await expect(game.getByRole('button', { name: new RegExp(`^${name}, held by`) })).toBeVisible();
  const tile = game.locator('[data-cell]:not([aria-disabled])').first();
  const color = (await tile.getAttribute('aria-label'))!.split(', ')[1];
  await tile.click();
  await expect(
    game.getByRole('button', { name: new RegExp(`^${color}, held by`, 'i') }),
  ).toBeVisible();

  const again = page.getByRole('button', { name: 'Play again' });
  for (let i = 0; i < 80 && !(await again.isVisible()); i++) {
    const before = await game.locator('.c-palette').innerHTML();
    await offers(game).first().click();
    await expect.poll(() => game.locator('.c-palette').innerHTML()).not.toBe(before);
  }
  await expect(status).toContainText(/took \d+ tiles?.*41 tiles win/);
  await again.click();
  await expect.poll(() => game.getByRole('button', { name: /patch/ }).count()).toBeLessThan(20);
  await expect(offers(game).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Color Claim at an online table', async ({ page, browser, baseURL }) => {
  const t = await seatTwo(page, browser, baseURL!, 'color-claim');
  await expect
    .poll(async () => (await offers(t.host).count()) + (await offers(t.away).count()))
    .toBeGreaterThan(0);
  const hostFirst = (await offers(t.host).count()) > 0;
  const [one, two, name] = hostFirst ? [t.host, t.away, t.ada] : [t.away, t.host, t.bo];
  await offers(one).first().click();
  await expect(two.getByRole('status')).toContainText(`${name} took`);
  await offers(two).first().click();
  await expect(offers(one).first()).toBeVisible();
  await t.close();
});
