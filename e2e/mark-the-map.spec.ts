import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { type Place, promptOf } from '../games/mark-the-map/places';
import { reconfigure, signIn, unique } from './people';

const read = (path: string) => JSON.parse(readFileSync(`games/mark-the-map/data/${path}`, 'utf8'));
const PLACES: Place[] = readdirSync('games/mark-the-map/data/regions').flatMap((f) =>
  read(`regions/${f}`),
);

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/play/mark-the-map?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const map = game.locator('.z-map > svg');
  const status = game.getByRole('status');
  const target = async () => {
    await expect(status).toContainText('Tap the map');
    await expect(game.locator('.z-map-land')).toBeAttached();
    const prompt = await game.locator('.z-heading h2').textContent();
    const p = PLACES.find((q) => promptOf(q) === prompt)!;
    const m = read(`maps/${p.region}.json`);
    const box = (await map.boundingBox())!;
    return {
      p,
      x: (((p.lon - m.west) * m.kx) / m.width) * box.width,
      y: (((m.north - p.lat) * m.ky) / m.height) * box.height,
      box,
    };
  };
  return { game, map, status, target, errors };
}

test('marks five places on the map @phone', async ({ page }) => {
  const { game, map, status, target, errors } = await open(page);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const mark = game.getByRole('button', { name: 'Mark here' });
  await expect(mark).toBeDisabled();

  const first = await target();
  await game.getByRole('button', { name: 'Zoom in' }).click();
  await expect(game.locator('.z-map[data-near]')).toBeVisible();
  await game.getByRole('button', { name: 'Zoom out' }).click();
  await expect(game.locator('.z-map[data-near]')).toHaveCount(0);

  await map.click({
    position: { x: first.x < first.box.width / 2 ? first.box.width - 60 : 10, y: 10 },
  });
  await map.click({ position: { x: first.x, y: first.y } });
  await mark.click();
  await expect(status).toContainText('Spot on!');
  await expect(game.getByRole('heading', { name: first.p.name, exact: true })).toBeVisible();

  for (let k = 1; k < 5; k++) {
    await game.getByRole('button', { name: 'Next place' }).click();
    const t = await target();
    await map.click({ position: { x: t.x, y: t.y } });
    await mark.click();
    await expect(status).toContainText('+');
  }
  await expect(page.getByText(/^Scored \d+ points$/)).toBeVisible();
  await game.getByRole('button', { name: `${first.p.name}, 100 points` }).click();
  await expect(game.getByRole('heading', { name: first.p.name, exact: true })).toBeVisible();

  await reconfigure(page, 'Region', 'europe');
  await expect(game.locator('.z-heading > span')).toHaveText('Europe');
  expect(errors).toEqual([]);
});

test('ranks a daily Mark the Map played by keyboard', async ({ page }) => {
  await signIn(page.request, unique('mm'));
  const { game, status, target } = await open(page, 'daily');
  for (let k = 0; k < 5; k++) {
    if (k) await page.keyboard.press('Enter');
    await target();
    await page.keyboard.press('ArrowRight');
    await expect(game.locator('.z-map-pin')).toHaveCount(1);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(status).toContainText('km away');
  }
  await expect(page.getByText(/^Scored \d+ points$/)).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's score/ })).toBeVisible();
});
