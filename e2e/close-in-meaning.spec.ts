import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { unpair } from '../games/close-in-meaning/codec';
import { signIn, unique } from './people';

const dir = 'games/close-in-meaning';
const WORDS = readFileSync(`${dir}/words.txt`, 'utf8')
  .split('\n')
  .flatMap((line, i) => line.match(new RegExp(`.{${i + 3}}`, 'g')) ?? []);
const PUZZLES: { word: string; near: string }[] = readdirSync(`${dir}/data/words`).map((f) =>
  JSON.parse(readFileSync(`${dir}/data/words/${f}`, 'utf8')),
);
/** Finds the secret from the free word and its distance. */
const solve = (start: string, away: number) =>
  PUZZLES.find((p) => WORDS[unpair(p.near, away - 1)] === start)!;

test('guesses, takes a hint, and gives up in Close in Meaning @phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/close-in-meaning?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const list = game.getByRole('list', { name: 'Guesses, closest first' });
  await expect(list.locator('li')).toHaveCount(1);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const input = game.getByRole('textbox', { name: 'Your guess' });
  await input.fill('qzxv');
  await input.press('Enter');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await input.fill('volcano');
  await game.getByRole('button', { name: 'Guess', exact: true }).click();
  await expect(list.locator('li')).toHaveCount(2);
  await expect(input).toHaveValue('');
  await game.getByRole('button', { name: /Hint/ }).click();
  await expect(list.locator('li')).toHaveCount(3);
  await game.getByRole('button', { name: 'Give up' }).click();
  await game.getByRole('button', { name: 'Reveal word' }).click();
  await expect(game.getByText('The secret word was')).toBeVisible();
  await expect(page.getByText('Gave up', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('ranks a daily Close in Meaning', async ({ page }) => {
  await signIn(page.request, unique('cm'));
  await page.goto('/play/close-in-meaning?mode=daily');
  const game = page.frameLocator('iframe');
  const line = game.locator('.w-line').first();
  const start = (await line.locator('b').textContent())!;
  const away = Number(await line.locator('.w-away').textContent());
  const p = solve(start, away);
  const input = game.getByRole('textbox', { name: 'Your guess' });
  await input.fill(WORDS[unpair(p.near, 3)]);
  await input.press('Enter');
  await expect(game.getByRole('status')).toContainText('closest yet');
  await input.fill(p.word);
  await input.press('Enter');
  await expect(page.getByText('Found in 2 guesses')).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fewest guesses/ })).toBeVisible();
});
