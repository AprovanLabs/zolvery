import { expect, type Page, test } from '@playwright/test';
import { calc, type Op, ROUNDS, type Step, solve } from '../games/target-number/sums';
import { signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const NAMES: Record<Op, string> = { '+': 'Add', '-': 'Subtract', '*': 'Multiply', '/': 'Divide' };

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'target-number', 'Numbers', mode);
  const { game, cells, button } = sheet;
  const round = async (r: number) => {
    const stat = game.locator('.z-stat', { hasText: `Target ${r + 1} of ${ROUNDS}` });
    await expect(stat).toBeVisible();
    const target = Number(await stat.locator('b').textContent());
    const labels = await cells.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    const numbers = labels.map(Number);
    return { numbers, target, steps: solve(numbers, target)! };
  };
  const work = game.getByRole('list', { name: 'Working' }).getByRole('listitem');
  const step = async ([a, op, b]: Step) => {
    await cells.nth(a).click();
    await button(NAMES[op]).click();
    await cells.nth(b).click();
  };
  const finish = async () => {
    for (let r = 0; r < ROUNDS; r++) {
      const { steps } = await round(r);
      for (const s of steps) await step(s);
    }
  };
  return { ...sheet, round, work, step, finish };
}

test('combines, undoes, and solves Target Number @phone', async ({ page }) => {
  const { game, cells, round, work, step, finish, errors, status, button } = await open(page);
  const { numbers, steps } = await round(0);
  await expect(status).toContainText('Use all four numbers');
  await expect(button('Undo')).toBeDisabled();

  await button('Add').click();
  await expect(status).toContainText('Pick a number first');

  const [a, , b] = steps[0];
  await step(steps[0]);
  await expect(cells.nth(a)).toHaveAccessibleName('Empty place');
  await expect(cells.nth(b)).toHaveAccessibleName(/from/);
  await button('Undo').click();
  await expect(cells.nth(a)).toHaveAccessibleName(String(numbers[a]));

  // A sum that misses.
  const sum = numbers.reduce((x, y) => x + y);
  const { target } = await round(0);
  if (sum !== target) {
    for (const i of [0, 1, 2]) await step([i, '+', i + 1]);
    await expect(status).toContainText(`That makes ${sum}`);
    await button('Clear').click();
    await expect(cells.nth(0)).toHaveAccessibleName(String(numbers[0]));
  }

  await button('Hint').click();
  await expect(work.first()).toContainText('=');
  await button('Clear').click();
  await expect(work.first()).toHaveText('');

  await finish();
  await expect(page.getByText('Solved medium Target Number with 1 hint')).toBeVisible();
  await expect(game.getByText('Your answers')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('Use all four numbers');
  expect(errors).toEqual([]);
});

test('plays Target Number by keyboard and keeps finished rounds', async ({ page }) => {
  const { cells, round, work, step, errors, status, button } = await open(page);
  const { numbers, steps } = await round(0);
  const [a, op, b] = steps[0];
  await cells.nth(a).click();
  await page.keyboard.press(op);
  await cells.nth(b).click();
  await expect(work.first()).toContainText(`= ${calc(numbers[a], op, numbers[b])}`);
  await page.keyboard.press('Backspace');
  await expect(work.first()).toHaveText('');

  for (const s of steps) await step(s);
  await round(1);
  await expect(status).toContainText('Now make');
  await expect(button('Undo')).toBeDisabled();
  await page.keyboard.press('Backspace');
  await expect(status).toContainText('Now make');
  expect(errors).toEqual([]);
});

test('ranks a daily Target Number', async ({ page }) => {
  await signIn(page.request, unique('tn'));
  const { game, button, finish, status } = await open(page, 'daily');
  await expect(game.getByText('Today')).toBeVisible();
  await button('Hint').click();
  await expect(status).toContainText('leaderboard');
  await button('Cancel').click();
  await finish();
  await ranked(page);
});
