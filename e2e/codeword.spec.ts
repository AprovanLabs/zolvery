import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { encode, letterOf } from '../games/codeword/code';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const BANK = readFileSync('games/codeword/puzzles.txt', 'utf8').trim().split(/\n+/);

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'codeword', 'Codeword grid', mode);
  const seen = o.labels.map((l) => Number(l.split(',')[0])).join();
  const { puzzle, solution, given } = BANK.map(encode).find(
    (c) => c.puzzle.code.filter(Boolean).join() === seen,
  )!;
  const keys = o.game.getByRole('region', { name: 'Keyboard' });
  const letter = (n: number) => letterOf(solution[n - 1]).toUpperCase();
  const left = solution.flatMap((_, i) => (given[i] ? [] : [i + 1]));
  return {
    ...o,
    letter,
    left,
    starter: letter(given.findIndex(Boolean) + 1),
    /** The first square showing number `n`. */
    square: (n: number) => o.cells.nth(puzzle.code.filter(Boolean).indexOf(n)),
    key: (l: string) => keys.getByRole('button', { name: new RegExp(`^${l}(,|$)`) }).click(),
  };
}

test('decodes a Codeword @phone', async ({ page }) => {
  const { game, cells, letter, left, starter, square, key, status, button, errors } =
    await open(page);
  await expect(status).toContainText('Each number stands for one letter');
  expect(await game.locator('.cw-given').count()).toBeGreaterThanOrEqual(3);
  const [a, b] = left;
  await square(a).click();
  await key(starter);
  await expect(status).toContainText(`${starter} is already`);
  await key(letter(b));
  await expect(cells.and(game.locator(`[aria-label="${a}, ${letter(b)}"]`)).first()).toBeVisible();
  await button('Check').click();
  await expect(status).toHaveText('1 letter is wrong.');
  await button('Hint').click();
  await expect(square(a)).toHaveAccessibleName(`${a}, ${letter(a)}`);

  await square(b).click();
  await key(letter(b));
  await button('Undo').click();
  await expect(square(b)).toHaveAccessibleName(`${b}, empty`);
  for (const n of left.slice(1)) {
    await square(n).click();
    await key(letter(n));
  }
  await expect(page.getByText('Solved medium Codeword with 2 hints')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(game.getByText('Easy', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('ranks a daily Codeword played by keyboard', async ({ page }) => {
  await signIn(page.request, unique('cw'));
  const { game, letter, left, square } = await open(page, 'daily');
  const cursor = game.locator('[data-cursor]');
  await cursor.focus();
  const first = Number((await cursor.getAttribute('aria-label'))!.split(',')[0]);
  await page.keyboard.press(letter(first).toLowerCase());
  await expect(square(first)).toHaveAccessibleName(`${first}, ${letter(first)}`);
  await expect(cursor).toBeFocused();
  await expect(cursor).toHaveAccessibleName(/empty$/);
  await page.keyboard.press('Enter');
  await expect(cursor).toBeFocused();
  // Enter walks the unfinished words, so typing alone finishes the grid.
  for (let i = 1; i < left.length; i++) {
    const n = Number((await cursor.getAttribute('aria-label'))!.split(',')[0]);
    await page.keyboard.press(letter(n).toLowerCase());
    if (i < left.length - 1) await expect(cursor).toHaveAccessibleName(/empty$/);
  }
  await ranked(page);
});
