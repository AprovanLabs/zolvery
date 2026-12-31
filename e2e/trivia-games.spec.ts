import { readdirSync, readFileSync } from 'node:fs';
import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import type { Round } from '../games/fact-pairs/pairs';
import type { List } from '../games/fill-the-list/list';
import { fill, type Grid } from '../games/fits-both/grid';
import type { Region } from '../games/missing-countries/atlas';
import { signIn, unique } from './people';

function bank<T>(slug: string, dir = ''): T[] {
  const root = `games/${slug}/data/${dir}`;
  return (readdirSync(root, { recursive: true }) as string[])
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(`${root}${f}`, 'utf8')));
}
const name = (e: string) => e.split('|')[0];

async function open(page: Page, slug: string, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/${slug}?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.z-board')).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const button = (n: string | RegExp) => game.getByRole('button', { name: n, exact: true });
  const say = async (text: string) => {
    const field = game.getByRole('textbox');
    await field.fill(text);
    await field.press('Enter');
  };
  return { game, button, say, errors, status: game.getByRole('status') };
}

async function grid(game: FrameLocator) {
  const heads = (await game.locator('.fb-head').allTextContents()).join('|');
  return bank<Grid>('fits-both').find((g) => [...g.cols, ...g.rows].join('|') === heads)!;
}

test('fills a Fits Both grid @phone', async ({ page }) => {
  const { game, button, say, errors, status } = await open(page, 'fits-both');
  const g = await grid(game);
  const full = fill(g.cells)!;
  await say('Qwxzv');
  await expect(game.getByRole('textbox')).toHaveValue('Qwxzv');
  const wrong = g.answers.findIndex((_, i) => !g.cells[0].includes(i) && !g.also?.[0].includes(i));
  await say(name(g.answers[wrong]));
  await expect(status).toContainText("doesn't fit both");
  await game.locator('.fb-cell').nth(4).click();
  await say(name(g.answers[full[4]]));
  await expect(game.locator('.fb-cell').nth(4)).toHaveText(name(g.answers[full[4]]));
  for (let c = 0; c < 9; c++) {
    if (c === 4) continue;
    await game.locator('.fb-cell').nth(c).click();
    await game.getByRole('textbox').fill(name(g.answers[full[c]]));
    await button('Enter').click();
    await expect(game.locator('.fb-cell').nth(c)).toHaveText(name(g.answers[full[c]]));
  }
  await expect(page.getByText('Filled 9 of 9')).toBeVisible();
  expect(errors).toEqual([]);
});

const ROUNDS = bank<Round[]>('fact-pairs').flat();
function pairs(title: string, left: string[], right: string[]) {
  return ROUNDS.find(
    (x) => x.title === title && x.pairs.every(([l, r]) => left.includes(l) && right.includes(r)),
  )!.pairs;
}

test('matches three topics in Fact Pairs @phone', async ({ page }) => {
  const { game, button, errors, status } = await open(page, 'fact-pairs');
  for (let k = 0; k < 3; k++) {
    await expect(status).toContainText('Tap an item');
    const all = await game.locator('.fp-tile').allTextContents();
    const lefts = all.filter((_, i) => i % 2 === 0);
    const rights = all.filter((_, i) => i % 2 === 1);
    const map = new Map(pairs((await game.locator('h2').textContent())!, lefts, rights));
    const tap = (t: string) => game.locator('.fp-tile').getByText(t, { exact: true }).click();
    if (k === 0) {
      await tap(lefts[0]);
      await tap(map.get(lefts[1])!);
      await expect(status).toContainText("doesn't go with");
    }
    for (const l of lefts.slice(0, 4)) {
      await tap(map.get(l)!);
      await tap(l);
      await expect(game.locator('.fp-done').getByText(l, { exact: true })).toBeVisible();
    }
    if (k < 2) await button('Next topic').click();
  }
  await expect(page.getByText('Scored 29 of 30')).toBeVisible();
  expect(errors).toEqual([]);
});

const list = async (game: FrameLocator) => {
  const title = await game.locator('h2').textContent();
  return bank<List>('fill-the-list').find((l) => l.title === title)!;
};

test('names items in Fill the List @phone', async ({ page }) => {
  const { game, button, say, errors, status } = await open(page, 'fill-the-list');
  const l = await list(game);
  await say(name(l.items[0]));
  await expect(status).toContainText('is on the list');
  await expect(game.getByRole('textbox')).toHaveValue('');
  await say('Qwxzv');
  await expect(status).toContainText("isn't on the list");
  await button('Give up').click();
  await button('Keep playing').click();
  await button('Give up').click();
  await button('Show answers').click();
  await expect(page.getByText(`Named 1 of ${l.items.length}`)).toBeVisible();
  await expect(game.locator('.fl-list')).toContainText(name(l.items[1]));
  expect(errors).toEqual([]);
});

test('restores places in Missing Countries @phone', async ({ page }) => {
  const { game, button, say, errors, status } = await open(page, 'missing-countries');
  await expect(game.locator('path[data-kind="gone"]')).toHaveCount(5);
  const title = await game.locator('h2').textContent();
  const r = bank<Region>('missing-countries', 'regions/').find((x) => x.title === title)!;
  await button(/^Hint/).click();
  await expect(game.locator('path[data-kind="hint"]')).toHaveCount(1);
  const letter = (await game.locator('.z-map-pin text').textContent())!;
  // Try names with that letter until one fits or misses run low.
  const tries = r.places.filter((p) => p.level && p.name[0] === letter).slice(0, 4);
  for (const p of tries) {
    await say(name(p.name));
    await expect(status).toContainText(name(p.name));
  }
  await button('Give up').click();
  await button('Show answers').click();
  await expect(page.getByText(/Found \d of 5/)).toBeVisible();
  await expect(game.locator('.z-map-name')).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('ranks a daily Fill the List', async ({ page }) => {
  await signIn(page.request, unique('ftl'));
  const { game, say } = await open(page, 'fill-the-list', 'daily');
  const l = await list(game);
  for (const [i, item] of l.items.entries()) {
    await say(name(item));
    await expect(game.locator('.fl-list li').nth(i)).toHaveAttribute('data-state', 'found');
  }
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's score/ })).toBeVisible();
});
