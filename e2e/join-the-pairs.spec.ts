import { expect, type Page, test } from '@playwright/test';
import { search } from '../games/join-the-pairs/paths';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'join-the-pairs', 'Pairs board', mode);
  const map = o.labels.map((l) => /number (\d)/.exec(l)?.[1] ?? '.').join('');
  const way = search(map, 1).list[0];
  expect(way.length).toBeGreaterThan(1);
  return { ...o, way, n: Math.sqrt(map.length) };
}

test('joins the pairs by dragging @phone', async ({ page }) => {
  const { game, cells, way, trace, status, button, errors } = await open(page);
  await expect(status).toContainText('Drag from a number');
  const [first, ...rest] = way;
  await trace(first.slice(0, 2));
  await expect(cells.nth(first[1])).toHaveAccessibleName(/path 1$/);
  await button('Undo').click();
  await expect(cells.nth(first[1])).toHaveAccessibleName(/empty$/);
  await button('Hint').click();
  await expect(game.locator('[aria-label$=joined]')).toHaveCount(2);
  for (const p of [first, ...rest]) {
    if ((await cells.nth(p[0]).getAttribute('aria-label'))!.endsWith('joined')) continue;
    await trace(p);
    await expect(cells.nth(p[0])).toHaveAccessibleName(/joined$/);
  }
  await expect(page.getByText('Solved medium Join the Pairs with 1 hint')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'hard');
  await expect(cells).toHaveCount(49);
  expect(errors).toEqual([]);
});

test('ranks a daily Join the Pairs played by keyboard', async ({ page }) => {
  await signIn(page.request, unique('jp'));
  const { cells, way, n } = await open(page, 'daily');
  const arrow: Record<number, string> = {
    [-n]: 'ArrowUp',
    [n]: 'ArrowDown',
    [-1]: 'ArrowLeft',
    1: 'ArrowRight',
  };
  await cells.nth(way[0][0]).focus();
  for (const [k, p] of way.entries()) {
    await page.keyboard.press(String(k + 1));
    await expect(cells.nth(p[0])).toBeFocused();
    for (let j = 1; j < p.length; j++) await page.keyboard.press(arrow[p[j] - p[j - 1]]);
  }
  await ranked(page);
});
