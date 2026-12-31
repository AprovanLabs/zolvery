import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { reconfigure, signIn, unique } from './people';

const bank = readFileSync('games/thin-crowd/puzzles.txt', 'utf8')
  .trim()
  .split(/\n+/)
  .map((l) => l.split(' '));
const shared = (a: string, b: string) => [...a].filter((l) => b.includes(l)).length;

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/thin-crowd?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const words = game.getByRole('group', { name: 'Crowd' }).getByRole('button');
  await expect(words.first()).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const crowd = (await words.allTextContents()).map((w) => w.toLowerCase());
  const [, secret] = bank.find((l) => l.slice(1).sort().join() === crowd.join())!;
  const others = crowd.filter((w) => w !== secret);
  const word = (w: string) => words.nth(crowd.indexOf(w));
  const button = (name: string) => game.getByRole('button', { name, exact: true });
  const pick = async (w: string) => {
    await word(w).click();
    await button(`Pick ${w.toUpperCase()}`).click();
  };
  return {
    game,
    words,
    secret,
    others,
    word,
    button,
    pick,
    errors,
    status: game.getByRole('status'),
  };
}

test('compares, crosses off, and finds the word in Thin Crowd @phone', async ({ page }) => {
  const { game, words, secret, others, word, button, pick, errors, status } = await open(page);
  await expect(words).toHaveCount(16);
  await expect(status).toContainText('The secret shares');
  await expect(button('Pick')).toBeDisabled();

  await button('Cross off').click();
  await word(others[1]).click();
  await expect(word(others[1])).toHaveAccessibleName(/crossed off/);
  await button('Cross off').click();

  await word(others[0]).click();
  await expect(status).toContainText(`shared with ${others[0].toUpperCase()}`);
  await button(`Pick ${others[0].toUpperCase()}`).click();
  await expect(word(others[0])).toHaveAccessibleName(
    new RegExp(`shares ${shared(others[0], secret)} letter`),
  );
  await expect(game.getByRole('img', { name: 'Picks left: 3 of 4' })).toBeVisible();

  await pick(secret);
  await expect(page.getByText('Found in 2 picks')).toBeVisible();
  await expect(word(secret)).toHaveAccessibleName(/the secret word/);
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('The secret shares');
  expect(errors).toEqual([]);
});

test('plays Thin Crowd by keyboard and runs out of picks', async ({ page }) => {
  const { words, secret, others, word, status, errors } = await open(page);
  await word(others[0]).focus();
  await page.keyboard.press('Backspace');
  await expect(word(others[0])).toHaveAccessibleName(/crossed off/);
  await page.keyboard.press('Backspace');
  await expect(word(others[0])).toHaveAccessibleName(others[0].toUpperCase());
  for (const w of others.slice(0, 4)) {
    await page.keyboard.type(w);
    await expect(word(w)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Enter');
    await expect(word(w)).toHaveAccessibleName(/shares/);
  }
  await expect(page.getByText('Out of picks')).toBeVisible();
  await expect(status).toContainText(`The secret word was ${secret.toUpperCase()}`);
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(words).toHaveCount(12);
  expect(errors).toEqual([]);
});

test('ranks a daily Thin Crowd', async ({ page }) => {
  await signIn(page.request, unique('tc'));
  const { game, secret, pick } = await open(page, 'daily');
  await expect(game.getByText('Today', { exact: true })).toBeVisible();
  await pick(secret);
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fewest picks/ })).toBeVisible();
});
