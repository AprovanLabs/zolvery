import { expect, type Page, test } from '@playwright/test';
import { edgeGrid, readMaze } from 'zolvery';
import { LEVELS, solve } from '../games/blunt-shears/hedge';
import { reconfigure, signIn, unique } from './people';
import { openSheet } from './sheet';

const SIDES = ['up', 'right', 'down', 'left'];
const KEYS = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'];

async function open(page: Page, mode = 'local', level: 'medium' | 'hard' = 'medium') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'blunt-shears', 'Hedge maze', mode);
  const { rows, cols, snips } = LEVELS[level];
  if (level !== 'medium') {
    await reconfigure(page, 'Difficulty', level);
    await expect(sheet.cells).toHaveCount(rows * cols);
    sheet.labels = await sheet.cells.evaluateAll((els) =>
      els.map((e) => e.getAttribute('aria-label')!),
    );
  }
  const g = edgeGrid(rows, cols);
  const walls = g.fillEdges(1);
  sheet.labels.forEach((l, i) => {
    const sides = l.split(', open ')[1].split(' ');
    SIDES.forEach((s, d) => {
      if (sides.includes(s)) walls[g.sides(i)[d]] = 0;
    });
  });
  const start = sheet.labels.findIndex((l) => l.includes(', you'));
  const exit = sheet.labels.findIndex((l) => l.includes(', gate'));
  const maze = { rows, cols, walls, start, exit, snips };
  const m = readMaze(maze);
  const best = solve(maze)!;
  const long = m.path(start, exit)!.slice(1);
  const moved = (n: number) =>
    expect(sheet.game.locator('.z-stat b').first()).toHaveText(String(n));
  const left = (n: number) =>
    expect(sheet.game.getByRole('img', { name: `${n} of ${snips}` })).toBeVisible();
  /** Walks `way` in as few taps as it takes. */
  const walk = async (way: number[], from = 0) => {
    let a = from ? way[from - 1] : start;
    for (let k = from; k < way.length; k++) {
      const b = way[k];
      if (m.walled(a, b) || k === way.length - 1 || m.walled(b, way[k + 1]))
        await sheet.cells.nth(b).click();
      a = b;
    }
  };
  return { ...sheet, g, m, start, exit, snips, best, long, moved, left, walk };
}

test('walks, snips, and finishes Blunt Shears @phone', async ({ page }) => {
  const o = await open(page);
  await expect(o.status).toContainText(`Reach the gate in ${o.best.length} steps`);
  await expect(o.button('Undo')).toBeDisabled();

  // A square far across the hedges can't be reached in one tap.
  const far = o.labels.findIndex((l) => /, (path|gate), open/.test(l));
  if (far >= 0) {
    await o.cells.nth(far).click();
    await expect(o.status).toContainText('Walk up to a hedge first');
  }

  await o.trace([o.start, ...o.long.slice(0, 3)]);
  await o.moved(3);
  await o.button('Undo').click();
  await o.moved(2);
  await o.cells.nth(o.start).click();
  await o.moved(0);

  const first = o.best.findIndex((b, k) => o.m.walled(k ? o.best[k - 1] : o.start, b));
  if (first >= 0 && first < o.best.length - 1) {
    await o.walk(o.best.slice(0, first + 1));
    await o.moved(first + 1);
    await o.left(o.snips - 1);
    await o.cells.nth(o.start).click();
    await o.left(o.snips);
  }

  await o.walk(o.long);
  await expect(o.status).toContainText('over par');
  await o.button('Finish').click();
  await expect(page.getByText(`Out in ${o.long.length} steps`)).toBeVisible();
  expect(o.errors).toEqual([]);
});

test('steers through Blunt Shears by keyboard', async ({ page }) => {
  const o = await open(page);
  await o.cells.nth(o.start).focus();
  let a = o.start;
  for (const [k, b] of o.best.entries()) {
    await page.keyboard.press(KEYS[o.g.sides(a).indexOf(o.g.between(a, b))]);
    await o.moved(k + 1);
    a = b;
  }
  await expect(page.getByText(`Out in ${o.best.length} steps, the shortest way`)).toBeVisible();
  expect(o.errors).toEqual([]);
});

test('plays the largest Blunt Shears maze @phone', async ({ page }) => {
  const o = await open(page, 'local', 'hard');
  await o.left(o.snips);
  await o.trace([o.start, ...o.long.slice(0, 3)]);
  await o.moved(3);
  await o.cells.nth(o.start).click();
  await o.moved(0);
  await o.walk(o.best);
  await expect(page.getByText(`Out in ${o.best.length} steps, the shortest way`)).toBeVisible();
  expect(o.errors).toEqual([]);
});

test('takes a hint in Blunt Shears', async ({ page }) => {
  const o = await open(page);
  await o.button('Hint').click();
  await expect(o.cells.nth(o.start)).not.toHaveAttribute('aria-label', /, you/);
  expect(o.errors).toEqual([]);
});

test('ranks a daily Blunt Shears', async ({ page }) => {
  await signIn(page.request, unique('shears'));
  const o = await open(page, 'daily');
  await o.walk(o.best);
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fewest steps/ })).toBeVisible();
});
