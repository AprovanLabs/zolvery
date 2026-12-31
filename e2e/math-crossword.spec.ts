import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { flip, parse } from '../games/math-crossword/sums';
import { reconfigure, signIn, unique } from './people';
import { drag, ranked } from './sheet';

const BANK = readFileSync('games/math-crossword/puzzles.txt', 'utf8').trim().split(/\n+/);

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/play/math-crossword?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const board = game.getByRole('group', { name: 'Equations' });
  await expect(board).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const seen = await board.evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>('.m-cell')]
      .map((c) => {
        const r = (Number(c.style.gridRow) - 1) / 2;
        const k = (Number(c.style.gridColumn) - 1) / 2;
        return `${r},${k}:${c.dataset.gap ? '?' : c.textContent}`;
      })
      .join(' '),
  );
  const found = BANK.flatMap((l) => [l, flip(l)])
    .map(parse)
    .find(
      ({ puzzle: p, answer }) =>
        answer
          .flatMap((v, i) =>
            v ? [`${Math.floor(i / p.cols)},${i % p.cols}:${p.given[i] || '?'}`] : [],
          )
          .join(' ') === seen,
    );
  const { puzzle, answer } = found!;
  const gaps = answer.flatMap((v, i) => (v && !puzzle.given[i] ? [i] : []));
  const gap = (i: number) => board.locator(`[data-gap="${i}"]`);
  const tile = (v: number) =>
    game
      .getByRole('region', { name: 'Tiles' })
      .getByRole('button', { name: String(v), exact: true })
      .first();
  const put = async (i: number, v = answer[i]) => {
    await gap(i).click();
    await tile(v).click();
  };
  return {
    game,
    board,
    gaps,
    gap,
    tile,
    put,
    answer,
    errors,
    status: game.getByRole('status'),
    button: (name: string) => game.getByRole('button', { name, exact: true }),
  };
}

test('solves a Math Crossword @phone', async ({ page }) => {
  const { board, gaps, gap, tile, put, answer, status, button, errors } = await open(page);
  const a = gaps[0];
  const other = answer[gaps.find((i) => answer[i] !== answer[a])!];
  await expect(status).toContainText('Pick a tile');

  await tile(other).click();
  await expect(gap(a)).toHaveText(String(other));
  await button('Check').click();
  await expect(status).toHaveText('1 tile is wrong.');
  await gap(a).click();
  await gap(a).click();
  await expect(gap(a)).toHaveText('');

  await drag(page, [tile(answer[a]), gap(a)]);
  await expect(gap(a)).toHaveText(String(answer[a]));
  await button('Undo').click();
  await expect(gap(a)).toHaveText('');
  await button('Hint').click();
  await expect(board.locator('[data-filled]')).toHaveCount(1);

  for (const i of gaps) if (!(await gap(i).textContent())) await put(i);
  await expect(page.getByText('Solved medium Math Crossword with 2 hints')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(board.locator('[data-gap]')).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('plays Math Crossword by keyboard', async ({ page }) => {
  const { gaps, gap, answer, status } = await open(page);
  const a = gaps[0];
  await gap(a).focus();
  await page.keyboard.type(String(answer[a]));
  if ((await status.textContent())?.includes('Keep typing')) await page.keyboard.press('Enter');
  await expect(gap(a)).toHaveText(String(answer[a]));
  await page.keyboard.press('u');
  await expect(gap(a)).toHaveText('');
});

test('ranks a daily Math Crossword', async ({ page }) => {
  await signIn(page.request, unique('mc'));
  const { gaps, put } = await open(page, 'daily');
  for (const i of gaps) await put(i);
  await ranked(page);
});
