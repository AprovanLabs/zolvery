import { expect, type Page, test } from '@playwright/test';
import { COVERED, deduce, MINE, sure } from '../games/clear-the-mines/field';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'clear-the-mines', 'Field', mode);
  const cols = o.labels.filter((l) => l.startsWith('Row 1,')).length;
  const rows = o.labels.length / cols;
  const meter = await o.game.getByRole('img', { name: /^Cleared/ }).getAttribute('aria-label');
  const safe = Number(/of (\d+)/.exec(meter!)![1]);
  const total = o.labels.length - safe;
  const look = async () =>
    (await o.cells.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!))).map((l) => {
      const w = l.split(', ')[2];
      return w === 'covered' || w === 'flagged'
        ? COVERED
        : w === 'clear'
          ? 0
          : w === 'mine'
            ? MINE
            : Number(w);
    });
  const dig = async (i: number) => {
    await o.cells.nth(i).click();
    await expect(o.cells.nth(i)).not.toHaveAccessibleName(/covered/);
  };
  const finish = async () => {
    for (;;) {
      const seen = await look();
      if (seen.filter((v) => v >= 0 && v !== MINE).length === safe) return;
      for (const i of sure(rows, cols, seen, total)) {
        if ((await o.cells.nth(i).getAttribute('aria-label'))!.endsWith('covered')) await dig(i);
      }
    }
  };
  const mine = async () => {
    const seen = await look();
    const known = new Uint8Array(seen.length);
    for (;;) {
      const f = deduce(rows, cols, seen, total, known);
      if (f.mines.length) return f.mines[0];
      for (const i of f.safe) {
        if ((await o.cells.nth(i).getAttribute('aria-label'))!.endsWith('covered')) await dig(i);
      }
      seen.splice(0, seen.length, ...(await look()));
    }
  };
  return { ...o, cols, rows, total, look, dig, finish, mine };
}

test('clears the mines @phone', async ({ page }) => {
  const { game, cells, cols, rows, total, look, finish, mine, status, button, errors } =
    await open(page);
  await expect(status).toContainText('Tap to uncover');
  const i = sure(rows, cols, await look(), total)[0];
  await button('Flag').click();
  await cells.nth(i).click();
  await expect(cells.nth(i)).toHaveAccessibleName(/flagged/);
  await button('Uncover').click();
  await cells.nth(i).click();
  await expect(status).toContainText('flagged');
  await button('Flag').click();
  await cells.nth(i).click();
  await expect(cells.nth(i)).toHaveAccessibleName(/covered/);
  await button('Uncover').click();

  await cells.nth(await mine()).click();
  await expect(status).toContainText('That was a mine');
  await expect(game.getByRole('img', { name: 'Chances: 2 of 3' })).toBeVisible();
  await finish();
  await expect(page.getByText('Cleared medium field after hitting 1 mine')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(cells).toHaveCount(64);
  expect(errors).toEqual([]);
});

test('ranks a daily Clear the Mines', async ({ page }) => {
  await signIn(page.request, unique('cm'));
  const { finish } = await open(page, 'daily');
  await finish();
  await ranked(page);
});
