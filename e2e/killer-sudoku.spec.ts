import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { read, regions, search, turn } from '../games/killer-sudoku/cages';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const BANK = readFileSync('games/killer-sudoku/puzzles.txt', 'utf8').trim().split(/\n+/);

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'killer-sudoku', 'Killer Sudoku grid', mode);
  const seen = o.labels.map((l) => l.split(', ')[2].slice(6)).join();
  let way: number[] = [];
  find: for (const line of BANK) {
    for (let w = 0; w < 4; w++) {
      const p = read(turn(line, w));
      if (
        regions(p)
          .map((g) => p.cages[g].total)
          .join() === seen
      ) {
        way = search(p, 1).list[0];
        break find;
      }
    }
  }
  expect(way).toHaveLength(36);
  const free = o.labels.flatMap((l, i) => (l.endsWith('fixed') ? [] : [i]));
  const key = (k: string | number) => o.button(String(k));
  const put = async (i: number, d = way[i]) => {
    await o.cells.nth(i).click();
    await key(d).click();
  };
  return { ...o, way, free, key, put };
}

test('solves a Killer Sudoku @phone', async ({ page }) => {
  const { cells, way, free, key, put, status, button, errors } = await open(page);
  const [a, b] = free;
  await expect(status).toContainText('Use 1 to 6');

  await cells.nth(a).click();
  await button('Notes').click();
  await key(1).click();
  await key(2).click();
  await expect(cells.nth(a)).toHaveAccessibleName(/notes 1 2$/);
  await button('Notes').click();
  await button('Undo').click();
  await expect(cells.nth(a)).toHaveAccessibleName(/notes 1$/);

  await put(a, (way[a] % 6) + 1);
  await put(b, (way[b] % 6) + 1);
  await button('Check').click();
  await expect(status).toContainText('2 numbers are wrong');
  await button('Undo').click();
  await expect(cells.nth(b)).toHaveAccessibleName(/empty$/);
  await button('Hint').click();
  await expect(cells.nth(a)).toHaveAccessibleName(new RegExp(`, ${way[a]}$`));

  for (const i of free.slice(1, 6)) await put(i);
  for (const i of free.slice(6)) {
    await cells.nth(i).click();
    await page.keyboard.press(String(way[i]));
  }
  await expect(page.getByText('Solved medium Killer Sudoku with 2 hints')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'hard');
  await expect(cells.first()).toHaveAccessibleName(/empty$/);
  expect(errors).toEqual([]);
});

test('ranks a daily Killer Sudoku played by keyboard', async ({ page }) => {
  await signIn(page.request, unique('ks'));
  const { cells, way, free } = await open(page, 'daily');
  const a = free[0];
  await cells.nth(a).focus();
  await page.keyboard.press('n');
  await page.keyboard.press('4');
  await expect(cells.nth(a)).toHaveAccessibleName(/notes 4$/);
  await page.keyboard.press('n');
  await page.keyboard.press('Backspace');
  await expect(cells.nth(a)).toHaveAccessibleName(/empty$/);
  for (const i of free) {
    await cells.nth(i).click();
    await page.keyboard.press(String(way[i]));
  }
  await ranked(page);
});
