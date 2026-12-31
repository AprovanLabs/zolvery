import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { flip, parse } from '../games/kakuro/runs';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const BANK = readFileSync('games/kakuro/puzzles.txt', 'utf8').trim().split(/\n+/);

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'kakuro', 'Kakuro grid', mode);
  const seen = o.labels.map((l) => (l.startsWith('Row') ? l.split(', ')[2] : '')).join();
  const found = BANK.flatMap((l) => [l, flip(l)])
    .map(parse)
    .find(({ puzzle, answer }) => {
      if (answer.length !== o.labels.length) return false;
      const near = answer.map(() => [] as string[]);
      for (const r of puzzle.runs)
        for (const i of r.cells) near[i].push(`${r.sum} ${r.down ? 'down' : 'across'}`);
      return near.map((n) => n.join(' and ')).join() === seen;
    });
  const way = found!.answer;
  const free = way.flatMap((v, i) => (v ? [i] : []));
  const put = async (i: number, d = way[i]) => {
    await o.cells.nth(i).click();
    await o.button(String(d)).click();
  };
  return { ...o, way, free, put };
}

test('solves a Kakuro @phone', async ({ page }) => {
  const { game, cells, way, free, put, status, button, errors } = await open(page);
  const a = free[0];
  await expect(status).toContainText('Fill each run');

  await button('Notes').click();
  await button('7').click();
  await expect(cells.nth(a)).toHaveAccessibleName(/notes 7$/);
  await button('Notes').click();

  await put(a, (way[a] % 9) + 1);
  await button('Check').click();
  await expect(status).toHaveText('1 digit is wrong.');
  await button('Hint').click();
  await expect(cells.nth(a)).toHaveAccessibleName(new RegExp(`, ${way[a]}$`));

  for (const i of free.slice(1)) await put(i);
  await expect(page.getByText('Solved medium Kakuro with 2 hints')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(cells).toHaveCount(25);
  await expect(game.getByRole('list', { name: 'Sets that fit' })).toContainText('across');
  expect(errors).toEqual([]);
});

test('plays Kakuro by keyboard', async ({ page }) => {
  const { cells, free } = await open(page);
  const a = free[0];
  await cells.nth(a).focus();
  await page.keyboard.press('5');
  await expect(cells.nth(a)).toHaveAccessibleName(/, 5/);
  await page.keyboard.press('u');
  await expect(cells.nth(a)).toHaveAccessibleName(/empty$/);
  await page.keyboard.press('ArrowRight');
  await expect(cells.nth(a + 1)).toBeFocused();
});

test('ranks a daily Kakuro', async ({ page }) => {
  await signIn(page.request, unique('kk'));
  const { cells, way, free } = await open(page, 'daily');
  for (const i of free) {
    await cells.nth(i).click();
    await page.keyboard.press(String(way[i]));
  }
  await ranked(page);
});
