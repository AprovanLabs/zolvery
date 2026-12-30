import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const bank = readFileSync('games/word-ladder/puzzles.txt', 'utf8')
  .trim()
  .split(/\n+/)
  .map((l) => l.split(' '));

const spell = async (cells: Locator) =>
  (await cells.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!.slice(-1))))
    .join('')
    .toLowerCase();

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'word-ladder', 'Ladder', mode);
  const { game, cells } = sheet;
  const goal = game.getByRole('group', { name: 'Goal' }).locator('[data-cell]');
  const from = await spell(cells.and(game.locator('[aria-label^="Start"]')));
  const to = await spell(goal);
  const way = bank.find((l) => l[0] === from && l[l.length - 1] === to)!;
  const rung = (k: number) => cells.and(game.locator(`[aria-label^="Step ${k},"]`));
  const input = cells.and(game.locator('[aria-label^="Letter"]'));
  const keys = game.getByRole('region', { name: 'Keyboard' });
  const key = (k: string) => keys.getByRole('button', { name: k, exact: true }).click();
  const type = async (w: string) => {
    await page.keyboard.type(w);
    await page.keyboard.press('Enter');
  };
  return { ...sheet, goal, way, rung, input, key, type };
}

test('climbs, undoes, and solves Word Ladder @phone', async ({ page }) => {
  const { game, goal, way, rung, input, key, errors, status, button } = await open(page);
  await expect(status).toContainText('Tap a letter');
  await expect(button('Undo')).toBeDisabled();

  // One letter at a time.
  const c = [...way[1]].findIndex((l, i) => l !== way[0][i]);
  await input.nth(c).click();
  await expect(status).toContainText('Pick a letter');
  await key(way[1][c].toUpperCase());
  await expect(rung(1)).toHaveCount(way[0].length);
  await button('Undo').click();
  await expect(rung(1)).toHaveCount(0);

  // A whole word.
  for (const l of way[1]) await key(l.toUpperCase());
  await key('Enter');
  await expect(rung(1)).toHaveCount(way[0].length);
  expect(await spell(rung(1))).toBe(way[1]);

  await button('Hint').click();
  await expect(rung(2)).toHaveCount(way[0].length);
  for (let k = 3; k < way.length - 1; k++) {
    await button('Hint').click();
    await expect(rung(k)).toHaveCount(way[0].length);
  }
  await expect(status).toContainText('one letter away');
  await goal.first().click();
  await expect(page.getByText(/Solved medium Word Ladder with \d hints/)).toBeVisible();
  await expect(game.getByText(`${way.length - 1} steps, par ${way.length - 1}`)).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('Tap a letter');
  expect(errors).toEqual([]);
});

test('plays Word Ladder by keyboard', async ({ page }) => {
  const { way, rung, input, type, errors, status } = await open(page);
  await input.first().click();
  await page.keyboard.press('Escape');
  await type('zqxj');
  await expect(status).toContainText(/one letter|word list/);
  await page.keyboard.press('Escape');
  await type(way[1]);
  await expect(rung(1)).toHaveCount(4);
  await page.keyboard.press('Backspace');
  await expect(rung(1)).toHaveCount(0);

  const c = [...way[1]].findIndex((l, i) => l !== way[0][i]);
  await input.nth(c).evaluate((el) => (el as HTMLElement).blur());
  for (let i = 0; i <= c; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press(way[1][c]);
  await expect(rung(1)).toHaveCount(4);

  await reconfigure(page, 'Difficulty', 'easy');
  await expect(input).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('ranks a daily Word Ladder', async ({ page }) => {
  await signIn(page.request, unique('wl'));
  const { game, way, rung, input, type, button, status } = await open(page, 'daily');
  await expect(game.getByText('Today')).toBeVisible();
  await button('Hint').click();
  await expect(status).toContainText('leaderboard');
  await button('Cancel').click();
  await input.first().click();
  await page.keyboard.press('Escape');
  for (let k = 1; k < way.length; k++) {
    await type(way[k]);
    await expect(rung(k)).toHaveCount(4);
  }
  await ranked(page);
});
