import { expect, type Page, test } from '@playwright/test';
import { find, toward } from '../games/dominosa/dominoes';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'dominosa', 'Dominosa grid', mode);
  const pips = o.labels.map((l) => Number(l.split(', ')[2]));
  const top = Math.max(...pips);
  const t = { top, rows: top + 1, cols: top + 2, pips };
  const solution = find(t).list[0];
  const pairs = solution.flatMap((d, i) => (d === 2 || d === 3 ? [[i, toward(t, i, d)]] : []));
  const lay = async ([a, b]: number[]) => {
    await o.cells.nth(a).click();
    await o.cells.nth(b).click();
  };
  const off = [0, toward(t, 0, solution[0] === 2 ? 3 : 2)];
  return { ...o, t, pairs, lay, off };
}

test('solves a Dominosa @phone', async ({ page }) => {
  const { game, cells, t, pairs, lay, off, status, button, drag, errors } = await open(page);
  await expect(status).toContainText('Drag across two numbers');

  const [a, b] = pairs[0];
  await drag(a, b);
  await expect(cells.nth(b)).toHaveAccessibleName(/paired/);
  const [x, y] = [t.pips[a], t.pips[b]].sort();
  await expect(game.getByRole('button', { name: `${x} and ${y}, laid` })).toBeVisible();
  await cells.nth(a).click();
  await expect(cells.nth(b)).not.toHaveAccessibleName(/paired/);
  await button('Undo').click();
  await expect(cells.nth(b)).toHaveAccessibleName(/paired/);
  await button('Clear').click();
  await expect(cells.nth(b)).not.toHaveAccessibleName(/paired/);

  await game.getByRole('button', { name: `${x} and ${y}`, exact: true }).click();
  await expect(status).toContainText('could go');
  await expect(cells.nth(a)).toHaveAttribute('data-tone', 'hold');

  await cells.nth(off[0]).click();
  await expect(status).toContainText('pick a neighbor');
  await cells.nth(off[1]).click();
  await button('Check').click();
  await expect(status).toHaveText('1 domino is wrong.');
  await button('Hint').click();
  await expect(cells.nth(0)).not.toHaveAccessibleName(/wrong/);
  await expect(cells.nth(0)).toHaveAccessibleName(/paired/);

  for (const p of pairs.slice(1)) await lay(p);
  await expect(page.getByText('Solved medium Dominosa with 2 hints')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'hard');
  await expect(cells).toHaveCount(56);
  expect(errors).toEqual([]);
});

test('plays Dominosa by keyboard', async ({ page }) => {
  const { cells, t, pairs } = await open(page);
  const [a, b] = pairs[0];
  await cells.nth(a).focus();
  await page.keyboard.press('Enter');
  await expect(cells.nth(a)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(cells.nth(a)).not.toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await page.keyboard.press(b === a + t.cols ? 'ArrowDown' : 'ArrowRight');
  await page.keyboard.press('Enter');
  await expect(cells.nth(b)).toHaveAccessibleName(/paired/);
  await page.keyboard.press('Backspace');
  await expect(cells.nth(b)).not.toHaveAccessibleName(/paired/);
});

test('ranks a daily Dominosa', async ({ page }) => {
  await signIn(page.request, unique('dm'));
  const { pairs, lay } = await open(page, 'daily');
  for (const p of pairs) await lay(p);
  await ranked(page);
});
