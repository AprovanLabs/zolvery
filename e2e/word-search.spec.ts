import { expect, type Page, test } from '@playwright/test';
import { locate } from '../games/word-search/search';
import { openPanel, signIn, unique } from './people';

async function open(page: Page, mode = 'local', size = 10) {
  await page.goto(`/play/word-search?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const cells = game.getByRole('group', { name: 'Word search grid' }).locator('[data-cell]');
  await expect(cells).toHaveCount(size * size);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const letters = (await cells.allTextContents()).join('').toLowerCase();
  const words = (
    await game.getByRole('list', { name: 'Words' }).locator('li').allTextContents()
  ).map((w) => w.toLowerCase());
  const spans = words.map((w) => locate(letters, size, w)[0]);
  const middle = async (i: number) => {
    const box = (await cells.nth(i).boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  const drag = async ([a, b]: number[]) => {
    // The mouse can't reach cells outside the window.
    await game.getByRole('group', { name: 'Word search grid' }).scrollIntoViewIfNeeded();
    await page.mouse.move(...(await middle(a)));
    await page.mouse.down();
    await page.mouse.move(...(await middle(b)), { steps: 6 });
    await page.mouse.up();
  };
  const tap = async ([a, b]: number[]) => {
    await cells.nth(a).click();
    await cells.nth(b).click();
  };
  return { game, cells, words, spans, drag, tap, status: game.getByRole('status') };
}

test('finds every word in Word Search @phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { game, cells, words, spans, drag, tap, status } = await open(page);
  expect(words).toHaveLength(8);

  await drag([0, 1]);
  await expect(status).toContainText("isn't one of the words");

  await drag(spans[0]);
  await expect(status).toHaveText('1 of 8 found');
  await expect(game.getByRole('listitem').first()).toContainText('found');
  await tap(spans[0]);
  await expect(status).toContainText('already found');

  await cells.nth(spans[1][1]).click();
  await expect(status).toHaveText('Now pick the last letter.');
  await cells.nth(spans[1][0]).click();
  await expect(status).toHaveText('2 of 8 found');

  // By keyboard.
  const [a, b] = spans[2];
  await cells.nth(a).click();
  await page.keyboard.press('Escape');
  await expect(status).toHaveText('2 of 8 found');
  await page.keyboard.press('Enter');
  const dr = Math.floor(b / 10) - Math.floor(a / 10);
  const dc = (b % 10) - (a % 10);
  for (let k = 0; k < Math.abs(dr); k++)
    await page.keyboard.press(dr > 0 ? 'ArrowDown' : 'ArrowUp');
  for (let k = 0; k < Math.abs(dc); k++)
    await page.keyboard.press(dc > 0 ? 'ArrowRight' : 'ArrowLeft');
  await expect(status).toHaveText(words[2].toUpperCase());
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('3 of 8 found');

  const hint = game.getByRole('button', { name: 'Show a hint' });
  await hint.click();
  await expect(status).toContainText('ringed letter');
  await expect(hint).toBeDisabled();
  await expect(game.getByRole('button', { name: /a word starts here/ })).toHaveCount(1);

  for (const s of spans.slice(3)) await tap(s);
  await expect(page.getByText('Found all 8 words with 1 hint')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('Drag across a word');

  await openPanel(page);
  await page.getByLabel('Difficulty').selectOption('hard');
  await expect(cells).toHaveCount(144);
  expect(
    await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('ranks a daily Word Search', async ({ page }) => {
  await signIn(page.request, unique('ws'));
  const { game, drag, tap, spans, status } = await open(page, 'daily');
  await game.getByRole('button', { name: 'Show a hint' }).click();
  await expect(status).toContainText('leaderboard');
  await game.getByRole('button', { name: 'Cancel' }).click();
  // Finding words faster than the server answers loses none.
  await page.route('**/moves', async (route) => {
    await new Promise((r) => setTimeout(r, 150));
    await route.continue();
  });
  await drag(spans[0]);
  for (const s of spans.slice(1)) await tap(s);
  await expect(game.locator('.w-words li[data-found]')).toHaveCount(8);
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fastest solve/ })).toBeVisible();
});
