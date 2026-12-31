import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { answers, bit, read, say } from '../games/knights-and-knaves/claims';
import { reconfigure, signIn, unique } from './people';

const bank = readFileSync('games/knights-and-knaves/puzzles.txt', 'utf8')
  .trim()
  .split(/\n+/)
  .map(read);

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/play/knights-and-knaves?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const rows = game.getByRole('list', { name: 'People' }).getByRole('listitem');
  await expect(rows.first()).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const names = await game.locator('.k-say b').allTextContents();
  const said = await game.locator('.k-say q').allTextContents();
  const claims = bank.find(
    (cs) =>
      cs.length === names.length &&
      cs.every((c, i) => say(c, names) === said[i] || say(c, names, true) === said[i]),
  )!;
  const mask = answers(claims)[0];
  const pick = (i: number, knight: boolean) =>
    game.getByRole('button', { name: `${names[i]} is a ${knight ? 'knight' : 'knave'}` });
  const mark = async (flip = -1) => {
    for (let i = 0; i < names.length; i++) {
      const b = pick(i, (bit(mask, i) === 1) !== (i === flip));
      if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click();
    }
  };
  return {
    game,
    rows,
    errors,
    pick,
    mark,
    status: game.getByRole('status'),
    submit: game.getByRole('button', { name: 'Hand in answer' }),
  };
}

test('solves Knights and Knaves @phone', async ({ page }) => {
  const { game, rows, pick, mark, status, submit, errors } = await open(page);
  await expect(rows).toHaveCount(4);
  await expect(submit).toBeDisabled();
  await pick(0, true).click();
  await expect(pick(0, true)).toHaveAttribute('aria-pressed', 'true');
  await game.getByRole('button', { name: 'Clear' }).click();
  await expect(pick(0, true)).toHaveAttribute('aria-pressed', 'false');
  await mark(0);
  await submit.click();
  await expect(status).toContainText('2 tries left');
  await expect(submit).toBeDisabled();
  await mark();
  await submit.click();
  await expect(page.getByText('Solved in 2 tries')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'hard');
  await expect(rows).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('ranks a daily Knights and Knaves', async ({ page }) => {
  await signIn(page.request, unique('kk'));
  const { mark, submit } = await open(page, 'daily');
  await mark();
  await submit.click();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fewest tries/ })).toBeVisible();
});
