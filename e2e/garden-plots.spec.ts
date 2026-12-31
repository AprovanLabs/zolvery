import { expect, type Page, test } from '@playwright/test';
import { fault, options, search, spotsOf, squaresOf } from '../games/garden-plots/plots';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'garden-plots', 'Field', mode);
  const size = Math.sqrt(o.labels.length);
  const g = { size, clues: o.labels.map((l) => Number(/number (\d+)/.exec(l)?.[1] ?? 0)) };
  const solution = search(g).list[0];
  const plots = spotsOf(g).map((_, k) => solution.flatMap((v, i) => (v === k + 1 ? [i] : [])));
  const plant = (sq: number[]) => o.drag(sq[0], sq[sq.length - 1]);
  return { ...o, g, size, plots, plant };
}

test('solves Garden Plots @phone', async ({ page }) => {
  const { game, cells, g, size, plots, plant, status, button, drag, errors } = await open(page);
  await expect(status).toContainText('Drag out a rectangle');

  // A plot of the wrong size is refused.
  const spots = spotsOf(g);
  const bad = spots
    .flatMap((i) => [i + 1, i - 1, i + size, i - size].map((j) => [i, j]))
    .find(
      ([i, j]) =>
        j >= 0 &&
        j < size * size &&
        (Math.abs(i - j) === size || Math.floor(i / size) === Math.floor(j / size)) &&
        !g.clues[j] &&
        g.clues[i] !== 2,
    )!;
  await drag(bad[0], bad[1]);
  await expect(status).toContainText('has 2 squares and needs');

  // Tapping two corners plants, and tapping again removes.
  const first = plots[0];
  await cells.nth(first[0]).click();
  await expect(status).toContainText(/opposite corner|covers/);
  await cells.nth(first[first.length - 1]).click();
  await expect(cells.nth(first[0])).toHaveAccessibleName(/planted/);
  await cells.nth(first[0]).click();
  await expect(cells.nth(first[0])).not.toHaveAccessibleName(/planted/);

  const wrong = spots.flatMap((at, k) =>
    options(g, at)
      .filter((p) => !fault(g, p))
      .map((p) => squaresOf(size, p))
      .filter((sq) => sq[0] !== plots[k][0] || sq[sq.length - 1] !== plots[k].at(-1)),
  )[0];
  await plant(wrong);
  await expect(cells.nth(wrong[0])).toHaveAccessibleName(/planted/);
  await button('Check').click();
  await expect(status).toHaveText('1 plot is wrong.');
  await button('Clear').click();
  await button('Hint').click();
  await expect(game.locator('[aria-label*="planted"]').first()).toBeVisible();

  for (const sq of plots) {
    const label = await cells.nth(sq[0]).getAttribute('aria-label');
    if (!label?.includes('planted')) await plant(sq);
  }
  await expect(page.getByText('Solved medium Garden Plots with 2 hints')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(cells).toHaveCount(36);
  expect(errors).toEqual([]);
});

test('ranks a daily Garden Plots', async ({ page }) => {
  await signIn(page.request, unique('gp'));
  const { plots, plant } = await open(page, 'daily');
  for (const sq of plots) await plant(sq);
  await ranked(page);
});
