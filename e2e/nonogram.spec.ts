import { expect, type Page, test } from '@playwright/test';
import { solve } from '../games/nonogram/picture';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'nonogram', 'Picture', mode);
  const size = Math.sqrt(o.labels.length);
  const clues = (side: string) =>
    o.game
      .locator(`[data-side="${side}"] .n-runs`)
      .evaluateAll((els) =>
        els.map((e) => [...e.children].map((b) => Number(b.textContent)).filter(Boolean)),
      );
  const solution = solve({ size, title: '', rows: await clues('left'), cols: await clues('top') })!;
  const free = o.labels.flatMap((l, i) => (l.endsWith('empty') ? [i] : []));
  const finish = async () => {
    const now = await o.cells.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!));
    for (let i = 0; i < solution.length; i++)
      if (solution[i] && !now[i].includes('shaded')) await o.cells.nth(i).click();
  };
  return { ...o, size, solution, free, finish };
}

test('solves a Nonogram @phone', async ({ page }) => {
  const { game, cells, size, solution, free, finish, status, button, drag, errors } =
    await open(page);
  await expect(status).toContainText('run of shaded squares');
  const from = free.find((i) => i % size < size - 2 && free.includes(i + 2))!;
  await drag(from, from + 2);
  for (const i of [from, from + 1, from + 2])
    await expect(cells.nth(i)).toHaveAccessibleName(/shaded/);
  await button('Undo').click();
  await expect(cells.nth(from)).toHaveAccessibleName(/empty/);

  const off = free.find((i) => !solution[i])!;
  const on = free.find((i) => solution[i])!;
  await button('Cross').click();
  await cells.nth(off).click();
  await expect(cells.nth(off)).toHaveAccessibleName(/crossed out/);
  await button('Cross').click();
  await cells.nth(off).click();
  await expect(cells.nth(off)).toHaveAccessibleName(/shaded/);
  await button('Check').click();
  await expect(status).toHaveText('1 square is wrong.');
  await button('Hint').click();
  await expect(cells.nth(off)).toHaveAccessibleName(/crossed out/);
  await cells.nth(on).click();
  await finish();
  await expect(page.getByText('Solved medium Nonogram with 2 hints')).toBeVisible();
  await expect(game.getByRole('heading')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(cells).toHaveCount(64);
  expect(errors).toEqual([]);
});

test('plays Nonogram by keyboard and right click', async ({ page }) => {
  const { cells, free } = await open(page);
  await cells.nth(free[0]).focus();
  await page.keyboard.press('f');
  await expect(cells.nth(free[0])).toHaveAccessibleName(/shaded/);
  await page.keyboard.press('Backspace');
  await expect(cells.nth(free[0])).toHaveAccessibleName(/empty/);
  await page.keyboard.press('x');
  await expect(cells.nth(free[0])).toHaveAccessibleName(/crossed out/);
  await page.keyboard.press('u');
  await cells.nth(free[0]).click({ button: 'right' });
  await expect(cells.nth(free[0])).toHaveAccessibleName(/crossed out/);
});

test('ranks a daily Nonogram', async ({ page }) => {
  await signIn(page.request, unique('nn'));
  const { finish } = await open(page, 'daily');
  await finish();
  await ranked(page);
});
