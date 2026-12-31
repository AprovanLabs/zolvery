import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/long-crossing?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const lanes = game.locator('button.lc-lane');
  await expect(lanes).toHaveCount(3);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return {
    game,
    lanes,
    errors,
    status: game.getByRole('status'),
    crossed: (n: number) => game.getByRole('img', { name: `Crossed: ${n} of 32` }),
    water: (n: number, most = 20) => game.getByRole('img', { name: `Water: ${n} of ${most}` }),
    cask: game.locator('button.lc-cask'),
  };
}

/**
 * Plays on inside the frame. `cask` stops once a cask can be used on a dune.
 * `dry` hurries toward running out. `far` takes the cheapest way.
 */
const playOn = (game: FrameLocator, how: 'cask' | 'dry' | 'far') =>
  game.locator('body').evaluate(async (_, how) => {
    const tick = () => new Promise((r) => setTimeout(r, 15));
    const find = (q: string) => document.querySelector<HTMLElement>(q);
    const lanes = () => [...document.querySelectorAll<HTMLElement>('button.lc-lane')];
    const said = (l: HTMLElement) => l.getAttribute('aria-label')!;
    const where = () => lanes().map(said).join();
    const gain = (l: HTMLElement) => {
      const t = said(l);
      const n = Number(t.match(/(?:costs|restores|holding) (\d+)/)?.[1] ?? 0);
      return t.includes('dune') ? -n : t.includes('cask') ? n / 2 : n;
    };
    for (let i = 0; i < 40; i++) {
      const all = lanes();
      if (!all.length) return false;
      const dunes = all.filter((l) => said(l).includes('dune'));
      if (how === 'cask' && find('button.lc-cask') && dunes.length) return true;
      const order = all.sort((a, b) => gain(b) - gain(a));
      const pick =
        how === 'cask'
          ? (all.find((l) => said(l).includes('holding')) ?? order[0])
          : how === 'dry'
            ? order[order.length - 1]
            : order[0];
      const before = where();
      pick.click();
      await tick();
      find('.lc-sure')?.click();
      for (let k = 0; k < 300 && where() === before; k++) await tick();
    }
    return false;
  }, how);

const END = /Crossed with \d+ water|Ran dry after \d+ of 32 cards/;

test('crosses, uses a cask, and finishes Long Crossing @phone', async ({ page }) => {
  const { game, lanes, errors, status, crossed, water, cask } = await open(page);
  const undo = game.getByRole('button', { name: 'Undo' });
  await expect(water(20)).toBeVisible();
  await expect(status).toHaveText('Take the front card of any lane.');
  await expect(undo).toBeDisabled();

  await lanes.first().click();
  await expect(crossed(1)).toBeVisible();
  await undo.click();
  await expect(crossed(0)).toBeVisible();
  await expect(water(20)).toBeVisible();

  await game.getByRole('button', { name: 'Hint' }).click();
  await expect(status).toContainText('Try');
  await game.locator('.lc-hint').click();
  await expect(crossed(1)).toBeVisible();

  if (await playOn(game, 'cask')) {
    await cask.click();
    await expect(status).toContainText('Pick a dune');
    await cask.click();
    await expect(cask).not.toHaveAttribute('aria-pressed', 'true');
    await cask.click();
    await game.locator('.lc-lane[data-target]').first().click();
    if (await game.locator('.lc-sure').count()) await game.locator('.lc-sure').click();
    await expect(cask).toHaveCount(0);
    await expect(game.getByRole('img', { name: 'Your cask: empty' })).toBeVisible();
  }

  await playOn(game, 'far');
  await expect(page.getByText(END)).toBeVisible();
  await expect(lanes).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('drags a cask and plays Long Crossing by keyboard', async ({ page }) => {
  const { game, lanes, errors, crossed, water, cask } = await open(page);
  await lanes.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(lanes.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(crossed(1)).toBeVisible();
  await page.keyboard.press('3');
  await expect(crossed(2)).toBeVisible();
  await page.keyboard.press('u');
  await expect(crossed(1)).toBeVisible();

  if (await playOn(game, 'cask')) {
    await page.keyboard.press('c');
    await expect(cask).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(cask).not.toHaveAttribute('aria-pressed', 'true');
    await cask.locator('.z-card').dragTo(game.locator('.lc-lane[aria-label*="dune"]').first());
    if (await game.locator('.lc-sure').count()) await game.locator('.lc-sure').click();
    await expect(cask).toHaveCount(0);
  }

  await reconfigure(page, 'Crossing', 'harsh');
  await expect(water(16, 16)).toBeVisible();
  expect(errors).toEqual([]);
});

test('ranks a daily Long Crossing', async ({ page }) => {
  await signIn(page.request, unique('lc'));
  const { game, lanes, crossed } = await open(page, 'daily');
  await expect(game.getByRole('button', { name: 'Hint' })).toHaveCount(0);
  await lanes.first().click();
  await expect(crossed(1)).toBeVisible();
  await expect(game.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await playOn(game, 'dry');
  await expect(page.getByText(END)).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's crossing/ })).toBeVisible();
});
