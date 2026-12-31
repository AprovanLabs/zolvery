import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { match, parse, reach } from '../games/twins-and-tens/pairs';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const BANK = readFileSync('games/twins-and-tens/puzzles.txt', 'utf8').trim().split(/\n+/);

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'twins-and-tens', 'Number grid', mode);
  const seen = o.labels.map((l) => l.split(', ')[2]).join('');
  const { puzzle, way } = parse(BANK.find((l) => l.split('=')[0].replaceAll('/', '') === seen)!);
  const tap = async ([a, b]: number[]) => {
    await o.cells.nth(a).click();
    await o.cells.nth(b).click();
  };
  const cleared = (n: number) =>
    expect(o.game.getByRole('img', { name: `Pairs: ${n} of ${way!.length}` })).toBeVisible();
  return { ...o, puzzle, way: way!, tap, cleared };
}

test('clears a Twins and Tens board @phone', async ({ page }) => {
  const { game, cells, puzzle, way, tap, cleared, drag, status, button, errors } = await open(page);
  const { nums } = puzzle;
  await expect(status).toContainText('add to 10');

  // A matching number with others in the way.
  const far = nums.flatMap((v, a) =>
    nums.flatMap((w, b) =>
      a !== b && match(v, w) && !reach(puzzle, nums, a).includes(b) ? [[a, b]] : [],
    ),
  )[0];
  await tap(far);
  await expect(status).toContainText('clear straight line');
  await cells.nth(far[1]).click();

  await tap(way[0]);
  await cleared(1);
  await button('Undo').click();
  await cleared(0);
  await drag(way[0][0], way[0][1]);
  await cleared(1);
  await button('Hint').click();
  await cleared(2);
  for (const m of way.slice(2)) await tap(m);
  await expect(page.getByText('Solved medium Twins and Tens with 1 hint')).toBeVisible();
  await expect(game.getByText('All clear')).toBeVisible();

  await reconfigure(page, 'Difficulty', 'easy');
  await expect(cells).toHaveCount(20);
  expect(errors).toEqual([]);
});

test('plays Twins and Tens by keyboard', async ({ page }) => {
  const { cells, way, cleared } = await open(page);
  for (const i of way[0]) {
    await cells.nth(i).focus();
    await page.keyboard.press('Enter');
  }
  await cleared(1);
  await page.keyboard.press('u');
  await cleared(0);
});

test('ranks a daily Twins and Tens', async ({ page }) => {
  await signIn(page.request, unique('tt'));
  const { way, tap } = await open(page, 'daily');
  for (const m of way) await tap(m);
  await ranked(page);
});
