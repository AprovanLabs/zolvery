import { expect, type Page, test } from '@playwright/test';
import { fromOf, legal, type Pegs, solve, toOf } from '../games/wider-tower/tower';
import { signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/wider-tower?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const peg = game.getByRole('group', { name: 'Pegs' }).getByRole('button');
  await expect(peg).toHaveCount(3);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const labels = await peg.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!));
  const start: Pegs = labels.map((l) => (l.includes('discs') ? l.match(/\d+/g)!.map(Number) : []));
  const goal = labels.findIndex((l) => l.includes('goal'));
  const moves = (n: number) => game.getByRole('img', { name: `Moves ${n}`, exact: true });
  const shift = async (m: number) => {
    await peg.nth(fromOf(m)).click();
    await peg.nth(toOf(m)).click();
  };
  const path = solve(start, goal).path!;
  const finish = async () => {
    for (const [i, m] of path.entries()) {
      await shift(m);
      await expect(moves(i + 1)).toBeVisible();
    }
  };
  return { game, peg, start, path, moves, shift, finish, errors, status: game.getByRole('status') };
}

test('moves, undoes, and solves Wider Tower @phone', async ({ page }) => {
  const { game, peg, start, path, moves, shift, finish, errors, status } = await open(page);
  const undo = game.getByRole('button', { name: 'Undo' });
  await expect(status).toContainText('Discs grow when moved');
  await expect(undo).toBeDisabled();

  // An empty peg or a disc too narrow explains itself.
  const empty = start.findIndex((p) => !p.length);
  if (empty >= 0) {
    await peg.nth(empty).click();
    await expect(status).toContainText('empty');
  }
  const first = path[0];
  const d = start[fromOf(first)].at(-1)!;
  await peg.nth(fromOf(first)).click();
  await expect(status).toContainText(`It will grow to ${d + 1}`);
  await expect(peg.nth(toOf(first))).toHaveAccessibleName(new RegExp(`drop here to make ${d + 1}`));
  const shut = [0, 1, 2].find(
    (i) => i !== fromOf(first) && !legal(start).includes(fromOf(first) * 3 + i),
  );
  if (shut !== undefined) {
    await peg.nth(shut).click();
    await expect(status).toContainText("can't go on");
  }
  await peg.nth(toOf(first)).click();
  await expect(moves(1)).toBeVisible();
  await expect(status).toContainText(`The ${d} grew to ${d + 1}`);

  await undo.click();
  await expect(moves(0)).toBeVisible();
  await shift(first);
  await expect(moves(1)).toBeVisible();
  await game.getByRole('button', { name: 'Start over' }).click();
  await expect(moves(0)).toBeVisible();
  await game.getByRole('button', { name: 'Hint' }).click();
  await expect(moves(1)).toBeVisible();
  await undo.click();
  await expect(moves(0)).toBeVisible();

  await finish();
  await expect(page.getByText(`Solved in ${path.length} moves with 1 hint`)).toBeVisible();
  await expect(status).toContainText('Right on par');
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(moves(0)).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Wider Tower by keyboard', async ({ page }) => {
  const { peg, path, moves, errors, status } = await open(page);
  const [a, b] = [fromOf(path[0]), toOf(path[0])];
  await peg.nth(a).focus();
  await page.keyboard.press('Enter');
  await expect(peg.nth(a)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(peg.nth(a)).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press(String(a + 1));
  await expect(status).toContainText('Where should');
  await page.keyboard.press(String(b + 1));
  await expect(moves(1)).toBeVisible();
  await page.keyboard.press('Backspace');
  await expect(moves(0)).toBeVisible();
  expect(errors).toEqual([]);
});

test('ranks a daily Wider Tower', async ({ page }) => {
  await signIn(page.request, unique('wt'));
  const { game, path, finish, status } = await open(page, 'daily');
  await expect(status).toContainText("Today's tower");
  await game.getByRole('button', { name: 'Hint' }).click();
  await expect(status).toContainText('leaderboard');
  await game.getByRole('button', { name: 'Cancel' }).click();
  await finish();
  await expect(page.getByText(`Solved in ${path.length} moves`)).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fastest solve/ })).toBeVisible();
});
