import { readFileSync } from 'node:fs';
import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { readTopics } from '../games/either-side/rounds';
import { signIn, unique } from './people';

const TOPICS = readTopics(readFileSync('games/either-side/facts.txt', 'utf8'));

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/play/either-side?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.getByRole('group', { name: 'Answers' })).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

/** The answers on screen, lowest first, and how many lie below the target. */
async function read(game: FrameLocator) {
  const [prompt, target] = await game.locator('.z-heading > *').allTextContents();
  const t = TOPICS.find((x) => x.prompt === prompt)!;
  const names = await game.locator('.e-name').allTextContents();
  const order = names
    .map((n, i) => ({ i, n, v: t.facts.find((f) => f.name === n)!.value }))
    .sort((a, b) => a.v - b.v);
  let goal = Number.parseFloat(target.replace(/,/g, ''));
  if (t.unit === 'kkm') goal = target.includes('million') ? goal * 1000 : goal / 1000;
  if (t.unit === 'mil' && target.includes('billion')) goal *= 1000;
  if (t.unit === 'lat' && target.endsWith('S')) goal = -goal;
  const under = order.filter((o) => o.v < goal).length;
  return { order, under, prompt };
}

test('plays five rounds of Either Side @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  const pick = (n: string) => game.getByRole('button', { name: n, exact: true });
  const check = game.getByRole('button', { name: 'Check' });
  await expect(game.getByText(/^Pick the one just/)).toBeVisible();
  await expect(check).toBeHidden();

  const first = await read(game);
  const { order, under } = first;
  await pick(order[0].n).click();
  await pick(order[0].n).click();
  await expect(pick(order[0].n)).toHaveAttribute('aria-pressed', 'false');
  await pick(order[under - 2].n).click();
  await pick(order[under].n).click();
  await check.click();
  await expect(status).toContainText('One answer caught in between. +80');
  await expect(game.locator('li.e-row')).toHaveCount(6);
  await expect(game.locator('li[data-best]')).toHaveCount(2);

  for (let k = 1; k < 5; k++) {
    await game.getByRole('button', { name: 'Next round' }).click();
    await expect(game.getByText(/^Pick the one just/)).toBeVisible();
    const r = await read(game);
    const [a, b] = k === 1 ? [0, 1] : [r.under - 1, r.under];
    await pick(r.order[a].n).click();
    await pick(r.order[b].n).click();
    await check.click();
    await expect(status).toContainText(k === 1 ? 'Both are' : 'Right on either side');
  }
  await expect(page.getByText('Scored 380 points')).toBeVisible();
  await game.getByRole('button', { name: 'Round 1, 80 points' }).click();
  await expect(game.locator('.z-heading > span')).toHaveText(first.prompt);
  expect(errors).toEqual([]);
});

test('ranks a daily Either Side played by keyboard', async ({ page }) => {
  await signIn(page.request, unique('es'));
  const { game, status } = await open(page, 'daily');
  for (let k = 0; k < 5; k++) {
    if (k) {
      await page.keyboard.press('Enter');
      await expect(game.getByText(/^Pick the one just/)).toBeVisible();
    }
    const { order, under } = await read(game);
    await page.keyboard.press(String(order[under - 1].i + 1));
    await page.keyboard.press(String(order[under].i + 1));
    await page.keyboard.press('Enter');
    await expect(status).toContainText('Right on either side');
  }
  await expect(page.getByText('Scored 500 points')).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's score/ })).toBeVisible();
});
