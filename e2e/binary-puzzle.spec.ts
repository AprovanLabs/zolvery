import { expect, type Page, test } from '@playwright/test';
import { find } from '../games/binary-puzzle/binary';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const NAMES = ['empty', 'circle', 'square'];

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'binary-puzzle', 'Binary Puzzle grid', mode);
  const size = Math.sqrt(o.labels.length);
  const given = o.labels.map((l) => NAMES.indexOf(l.split(', ')[2]));
  const solution = find({ size, given }).list[0];
  const blanks = given.flatMap((v, i) => (v ? [] : [i]));
  const put = async (i: number, v = solution[i]) => {
    for (let k = 0; k < v; k++) await o.cells.nth(i).click();
  };
  return { ...o, given, solution, blanks, put };
}

test('solves a Binary Puzzle @phone', async ({ page }) => {
  const { cells, given, solution, blanks, put, status, button, errors } = await open(page);
  const [a, b] = blanks;
  await expect(status).toContainText('4 of each');
  await cells.nth(given.findIndex(Boolean)).click();
  await expect(status).toContainText('fixed');

  await put(a, 2);
  await expect(cells.nth(a)).toHaveAccessibleName(/square/);
  await button('Undo').click();
  await expect(cells.nth(a)).toHaveAccessibleName(/circle/);
  await button('Clear').click();
  await expect(cells.nth(a)).toHaveAccessibleName(/empty/);

  await put(a, 3 - solution[a]);
  await button('Check').click();
  await expect(status).toHaveText('1 cell is wrong.');
  await expect(cells.nth(a)).toHaveAccessibleName(/wrong/);
  await button('Hint').click();
  await expect(cells.nth(a)).toHaveAccessibleName(new RegExp(`${NAMES[solution[a]]}$`));

  for (const i of blanks.slice(1)) await put(i);
  await expect(cells.nth(b)).toHaveAccessibleName(new RegExp(NAMES[solution[b]]));
  await expect(page.getByText('Solved medium Binary Puzzle with 2 hints')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'hard');
  await expect(cells).toHaveCount(100);
  expect(errors).toEqual([]);
});

test('plays Binary Puzzle by keyboard', async ({ page }) => {
  const { cells, blanks } = await open(page);
  const cell = cells.nth(blanks[0]);
  await cell.focus();
  await page.keyboard.press('s');
  await expect(cell).toHaveAccessibleName(/square/);
  await page.keyboard.press('0');
  await expect(cell).toHaveAccessibleName(/circle/);
  await page.keyboard.press('Backspace');
  await expect(cell).toHaveAccessibleName(/empty/);
  await page.keyboard.press('Enter');
  await expect(cell).toHaveAccessibleName(/circle/);
});

test('ranks a daily Binary Puzzle', async ({ page }) => {
  await signIn(page.request, unique('bp'));
  const { cells, solution, blanks } = await open(page, 'daily');
  for (const i of blanks) {
    await cells.nth(i).focus();
    await page.keyboard.press(solution[i] === 1 ? 'c' : 's');
  }
  await ranked(page);
});
