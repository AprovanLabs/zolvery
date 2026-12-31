import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { atlas, best, type City, REGIONS } from '../games/crowflight/trip';
import { reconfigure, signIn, unique } from './people';

const ALL = atlas(readFileSync('games/crowflight/cities.txt', 'utf8'));

const AFTER = [/Two stops left/, /One stop left/, /\+\d+$/];

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/play/crowflight?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const offer = game.getByRole('group', { name: 'Cities' });
  await expect(offer).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const read = async () => {
    const [regionName, title] = await game.locator('.z-heading > *').allTextContents();
    const region = Object.keys(REGIONS).find((r) => REGIONS[r].name === regionName)!;
    const find = (n: string) => ALL[region].find((c) => c.name === n) as City;
    const [from, to] = title.split(' to ').map(find);
    const names = await offer.locator('.z-tile > b').allTextContents();
    return { region, from, to, offer: names.map(find) };
  };
  const city = (c: City) => offer.getByRole('button', { name: c.name, exact: true });
  const status = game.getByRole('status');
  // Each stop has to land before the next one is taken.
  const fly = async (t: Awaited<ReturnType<typeof read>>, stops: number[]) => {
    for (const [n, i] of stops.entries()) {
      await city(t.offer[i]).click();
      await expect(status).toContainText(AFTER[n]);
    }
  };
  return {
    game,
    offer,
    read,
    city,
    fly,
    errors,
    status,
    next: game.getByRole('button', { name: 'Next trip' }),
  };
}

test('flies three trips in Crowflight @phone', async ({ page }) => {
  const { game, offer, read, city, fly, errors, status, next } = await open(page);
  await expect(status).toContainText('Choose 3 stops');
  await expect(game.locator('.c-pin')).toHaveCount(2);

  const t = await read();
  const way = best(t).stops;
  // Fly the best stops backward, which is longer.
  const wrong = way.slice().reverse();
  await city(t.offer[wrong[0]]).click();
  await expect(offer.getByRole('img', { name: `${t.offer[wrong[0]].name}, stop 1` })).toBeVisible();
  await expect(game.locator('.c-pin')).toHaveCount(3);
  await expect(status).toContainText('Two stops left');
  await city(t.offer[wrong[1]]).click();
  await expect(status).toContainText(AFTER[1]);
  await city(t.offer[wrong[2]]).click();
  await expect(status).toContainText('too far');
  await expect(game.locator('.c-ideal')).toBeVisible();
  await expect(game.locator('.c-pin')).toHaveCount(8);

  for (let k = 0; k < 2; k++) {
    await next.click();
    await expect(status).toContainText('Choose 3 stops');
    const u = await read();
    await fly(u, best(u).stops);
    await expect(status).toContainText('The shortest way');
  }
  await expect(page.getByText(/^Scored \d+ points$/)).toBeVisible();
  await game.getByRole('button', { name: /^Trip 1,/ }).click();
  await expect(game.getByRole('heading', { name: `${t.from.name} to ${t.to.name}` })).toBeVisible();

  await reconfigure(page, 'Region', 'europe');
  await expect(game.locator('.z-heading > span')).toHaveText('Europe');
  expect(errors).toEqual([]);
});

test('ranks a daily Crowflight played by keyboard', async ({ page }) => {
  await signIn(page.request, unique('cf'));
  const { read, status } = await open(page, 'daily');
  for (let k = 0; k < 3; k++) {
    if (k) {
      await page.keyboard.press('Enter');
      await expect(status).toContainText('Choose 3 stops');
    }
    for (const [n, i] of best(await read()).stops.entries()) {
      await page.keyboard.press(String(i + 1));
      await expect(status).toContainText(['Two stops left', 'One stop left', 'shortest way!'][n]);
    }
  }
  await expect(page.getByText('Scored 300 points')).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's score/ })).toBeVisible();
});
