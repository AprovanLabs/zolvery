import { expect, type Page, test } from '@playwright/test';
import { unique as solve } from '../games/sudoku/sudoku';
import { openPanel, signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  await page.goto(`/play/sudoku?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const cells = game.getByRole('group', { name: 'Sudoku grid' }).locator('[data-cell]');
  await expect(cells).toHaveCount(81);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const given = (await cells.allTextContents()).map((t) => t || '0').join('');
  const solution = solve(given)!;
  expect(solution).toBeTruthy();
  const blanks = [...given].flatMap((c, i) => (c === '0' ? [i] : []));
  const fill = async (list: number[]) => {
    for (const i of list) {
      await cells.nth(i).click();
      await page.keyboard.press(solution[i]);
    }
  };
  return { game, cells, given, solution, blanks, fill, status: game.getByRole('status') };
}

test('solves a Sudoku @phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { game, cells, given, solution, blanks, fill, status } = await open(page);
  const [a, b] = blanks;
  const key = (d: string) => game.getByRole('button', { name: new RegExp(`^${d}, `) });
  const button = (name: string) => game.getByRole('button', { name, exact: true });

  await expect(cells.nth(a)).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Check')).toBeDisabled();

  await cells.nth(given.search(/[1-9]/)).click();
  await key('1').click();
  await expect(status).toContainText('fixed');

  await cells.nth(a).click();
  await button('Notes').click();
  await key('2').click();
  await key('7').click();
  await expect(cells.nth(a)).toHaveAccessibleName(/notes 2 7/);
  await button('Notes').click();

  const wrong = String((Number(solution[a]) % 9) + 1);
  await key(wrong).click();
  await expect(cells.nth(a)).toHaveText(wrong);
  await button('Undo').click();
  await expect(cells.nth(a)).toHaveAccessibleName(/notes 2 7/);
  await button('Erase').click();
  await expect(cells.nth(a)).toHaveAccessibleName(/empty/);

  await page.keyboard.press(wrong);
  await button('Check').click();
  await expect(status).toHaveText('1 number is wrong.');
  await expect(cells.nth(a)).toHaveAccessibleName(/wrong/);
  await button('Reveal').click();
  await expect(cells.nth(a)).toHaveText(solution[a]);

  await page.keyboard.press(a % 9 < 8 ? 'ArrowRight' : 'ArrowLeft');
  await expect(cells.nth(a % 9 < 8 ? a + 1 : a - 1)).toHaveAttribute('aria-pressed', 'true');

  await fill(blanks.slice(1, -1));
  await page.keyboard.press('Backspace');
  await fill([blanks[blanks.length - 2], blanks[blanks.length - 1]]);
  await expect(cells.nth(b)).toHaveText(solution[b]);
  await expect(page.getByText('Solved medium Sudoku with 2 hints')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('Medium.');

  await openPanel(page);
  await page.getByLabel('Difficulty').selectOption('easy');
  await expect(status).toContainText('Easy.');
  expect(errors).toEqual([]);
});

test('ranks a daily Sudoku', async ({ page }) => {
  await signIn(page.request, unique('su'));
  const { game, cells, solution, blanks, fill, status } = await open(page, 'daily');
  await game.getByRole('button', { name: 'Reveal' }).click();
  await expect(status).toContainText('leaderboard');
  await game.getByRole('button', { name: 'Cancel' }).click();

  // Progress survives a reload.
  const saved = page.waitForResponse((r) => r.url().endsWith('/moves'));
  await fill(blanks.slice(0, 1));
  await saved;
  await page.reload();
  await expect(cells.nth(blanks[0])).toHaveText(solution[blanks[0]]);

  await fill(blanks.slice(1));
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fastest solve/ })).toBeVisible();
});
