import { expect, type Page, test } from '@playwright/test';
import { chart, type Sea, search } from '../games/island-bridges/islands';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'island-bridges', 'Sea', mode);
  const sea: Sea = { size: Math.sqrt(o.labels.length), at: [], need: [] };
  o.labels.forEach((l, i) => {
    const m = /island (\d)/.exec(l);
    if (m) {
      sea.at.push(i);
      sea.need.push(Number(m[1]));
    }
  });
  const c = chart(sea);
  const solution = search(sea).list[0];
  const mid = (e: number) => o.cells.nth(c.spans[e].over[0]);
  const finish = async () => {
    for (let e = 0; e < solution.length; e++) {
      if (!solution[e]) continue;
      const label = (await mid(e).getAttribute('aria-label'))!;
      const have = label.includes('two bridges') ? 2 : label.includes('one bridge') ? 1 : 0;
      for (let k = have; k < solution[e]; k++) {
        await o.cells.nth(sea.at[c.spans[e].a]).click();
        await o.cells.nth(sea.at[c.spans[e].b]).click();
      }
    }
  };
  return { ...o, sea, c, solution, mid, finish };
}

test('solves Island Bridges @phone', async ({ page }) => {
  const { cells, sea, c, solution, mid, finish, status, button, drag, errors } = await open(page);
  await expect(status).toContainText('Drag between islands');
  const e = solution.findIndex((v) => v > 0);
  const a = sea.at[c.spans[e].a];
  const b = sea.at[c.spans[e].b];
  await drag(a, b);
  await expect(mid(e)).toHaveAccessibleName(/one bridge/);
  await cells.nth(a).click();
  await expect(status).toContainText('neighboring island');
  await cells.nth(b).click();
  await expect(mid(e)).toHaveAccessibleName(/two bridges/);
  await mid(e).click();
  await expect(mid(e)).toHaveAccessibleName(/crossing/);
  await button('Undo').click();
  await expect(mid(e)).toHaveAccessibleName(/two bridges/);
  if (solution[e] === 2) await button('Undo').click();
  await button('Check').click();
  await expect(status).toHaveText('1 crossing is wrong.');
  await button('Hint').click();
  await expect(mid(e)).not.toHaveAccessibleName(/wrong/);
  await finish();
  await expect(page.getByText('Solved medium Island Bridges with 2 hints')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(cells).toHaveCount(49);
  expect(errors).toEqual([]);
});

test('ranks a daily Island Bridges', async ({ page }) => {
  await signIn(page.request, unique('ib'));
  const { finish } = await open(page, 'daily');
  await finish();
  await ranked(page);
});
