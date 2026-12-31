import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { clue, read, regions, search, turn } from '../games/calcudoku/cages';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const BANK = readFileSync('games/calcudoku/puzzles.txt', 'utf8').trim().split(/\n+/);

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'calcudoku', 'Calcudoku grid', mode);
  const seen = o.labels.map((l) => l.split(', ')[2].slice(6)).join();
  let way: number[] = [];
  find: for (const line of BANK) {
    if (line.indexOf('|') !== o.labels.length) continue;
    for (let w = 0; w < 8; w++) {
      const p = read(turn(line, w));
      if (
        regions(p)
          .map((g) => clue(p.cages[g]))
          .join() === seen
      ) {
        way = search(p, 1).list[0];
        break find;
      }
    }
  }
  expect(way).toHaveLength(o.labels.length);
  const free = o.labels.flatMap((l, i) => (l.endsWith('fixed') ? [] : [i]));
  const key = (k: string | number) => o.button(String(k));
  const put = async (i: number, d = way[i]) => {
    await o.cells.nth(i).click();
    await key(d).click();
  };
  return { ...o, way, free, key, put, size: Math.sqrt(way.length) };
}

test('solves a Calcudoku @phone', async ({ page }) => {
  const { cells, way, free, key, put, size, status, button, errors } = await open(page);
  const [a, b] = free;
  const wrong = (way[a] % size) + 1;
  await expect(status).toContainText('Use 1 to 5');

  await cells.nth(a).click();
  await button('Notes').click();
  await key(1).click();
  await key(2).click();
  await expect(cells.nth(a)).toHaveAccessibleName(/notes 1 2$/);
  await button('Notes').click();

  await put(a, wrong);
  await put(b, wrong);
  await button('Check').click();
  await expect(status).toContainText('wrong');
  await button('Undo').click();
  await expect(cells.nth(b)).toHaveAccessibleName(/empty$/);
  await button('Hint').click();
  await expect(cells.nth(a)).toHaveAccessibleName(new RegExp(`, ${way[a]}$`));

  for (const i of free.slice(1)) await put(i);
  await expect(page.getByText('Solved medium Calcudoku with 2 hints')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'hard');
  await expect(cells).toHaveCount(36);
  expect(errors).toEqual([]);
});

test('plays Calcudoku by keyboard', async ({ page }) => {
  const { cells, free } = await open(page);
  const a = free[0];
  await cells.nth(a).focus();
  await page.keyboard.press('3');
  await expect(cells.nth(a)).toHaveAccessibleName(/, 3/);
  await page.keyboard.press('Backspace');
  await expect(cells.nth(a)).toHaveAccessibleName(/empty$/);
  await page.keyboard.press('n');
  await page.keyboard.press('4');
  await expect(cells.nth(a)).toHaveAccessibleName(/notes 4$/);
  await page.keyboard.press('n');
  await page.keyboard.press('ArrowDown');
  await expect(cells.nth(a + 5)).toBeFocused();
});

test('ranks a daily Calcudoku', async ({ page }) => {
  await signIn(page.request, unique('cd'));
  const { cells, way, free } = await open(page, 'daily');
  for (const i of free) {
    await cells.nth(i).click();
    await page.keyboard.press(String(way[i]));
  }
  await ranked(page);
});
