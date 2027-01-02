import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { ruleOf, sayRule, score } from '../games/which-pips/grammar';
import { read } from '../games/which-pips/rules';

const bank = new Map(
  readFileSync('games/which-pips/puzzles.txt', 'utf8')
    .trim()
    .split(/\n+/)
    .map((line) => [line.split(' / ')[0], read(line)]),
);

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/which-pips?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const rows = game.locator('.p-sheet .p-row');
  await expect(rows.first()).toBeVisible();
  const key = await rows.evaluateAll((els) =>
    els
      .map((el) =>
        [...el.querySelectorAll('[data-die]')].map((d) => d.getAttribute('data-die')).join(''),
      )
      .join(' '),
  );
  const puzzle = bank.get(key)!;
  expect(puzzle).toBeTruthy();
  const rule = ruleOf(puzzle.rule)!;
  const pad = game.getByRole('region', { name: 'Digits' });
  const enter = async (n: number) => {
    for (const c of String(n)) await pad.getByRole('button', { name: c, exact: true }).click();
    await pad.getByRole('button', { name: 'Score' }).click();
  };
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return {
    game,
    errors,
    enter,
    rule,
    answers: puzzle.tests.map((d) => score(rule, d)),
    status: game.getByRole('status'),
  };
}

test('solves a puzzle @phone', async ({ page }) => {
  const { game, errors, enter, rule, answers, status } = await open(page);
  const die = game.locator('.p-sheet button.z-die').first();
  await die.click();
  await expect(die).toHaveAttribute('aria-pressed', 'true');
  await game.getByRole('button', { name: 'Clear marks' }).click();
  await expect(die).toHaveAttribute('aria-pressed', 'false');

  await enter(99);
  await expect(status).toContainText('Not 99. 2 tries left.');
  await enter(answers[0]);
  await expect(status).toContainText(`${answers[0]} is right. 2 to go.`);
  await enter(answers[1]);
  await expect(game.getByText('Row 3 of 3')).toBeVisible();
  await enter(answers[2]);
  await expect(game.getByText(sayRule(rule))).toBeVisible();
  expect(errors).toEqual([]);
});

test('takes hints, shows possible rules, and runs out of tries', async ({ page }) => {
  const { game, errors, enter, status } = await open(page);
  await game.getByText('Possible rules').click();
  await expect(game.getByRole('heading', { name: 'Neighbors' })).toBeVisible();
  await game.getByRole('button', { name: 'Hint (2)' }).click();
  await game.getByRole('button', { name: 'Hint (1)' }).click();
  await expect(status).toContainText('The lit dice count.');
  await expect(game.locator('.p-on').first()).toBeVisible();
  await page.keyboard.type('97');
  await page.keyboard.press('Enter');
  await expect(status).toContainText('Not 97');
  await enter(98);
  await expect(status).toContainText('Last try');
  await enter(99);
  await expect(status).toContainText('Out of tries');
  expect(errors).toEqual([]);
});
