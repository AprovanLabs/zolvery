import { readFileSync } from 'node:fs';
import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const SETS = readFileSync('games/anagrams/sets.txt', 'utf8')
  .trim()
  .split('\n')
  .map((l) => l.split(' '));
const key = (w: string) => [...w.toLowerCase()].sort().join('');

const frame = (page: Page) => page.frameLocator('iframe');
const mine = (game: FrameLocator) => game.locator('.z-status[data-turn]');
const rack = (game: FrameLocator) => game.getByRole('group', { name: 'Letters' });

/** Familiar words for the letters on screen, longest first. */
async function words(game: FrameLocator) {
  const letters = (await rack(game).getByRole('button').allTextContents()).join('');
  return SETS.find((s) => key(s[0]) === key(letters))!;
}

async function tap(game: FrameLocator, word: string) {
  for (const l of word.toUpperCase())
    await rack(game).getByRole('button', { name: l, pressed: false }).first().click();
}

async function pass(game: FrameLocator) {
  await expect(mine(game)).toBeVisible({ timeout: 10_000 });
  await game.getByRole('button', { name: 'Pass', exact: true }).click();
  await game.getByRole('button', { name: 'Yes, pass' }).click();
}

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/anagrams?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = frame(page);
  await expect(rack(game).getByRole('button')).toHaveCount(7);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors };
}

test('plays Anagrams against the bot @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors } = await open(page);
  await expect(mine(game)).toHaveText(/Claim a word/);
  const [best] = await words(game);
  await game.getByRole('button', { name: 'Shuffle' }).click();
  await tap(game, best.slice(0, 2));
  await game.getByRole('button', { name: 'Clear' }).click();
  await expect(game.getByRole('group', { name: 'Word', exact: true })).toBeVisible();
  await tap(game, best);
  await game.getByRole('button', { name: 'Play +12' }).click();
  await expect(game.getByLabel(`${best.toUpperCase()}, 12 points`)).toBeVisible();
  await expect(mine(game)).toHaveText(/took .* Find a word/, { timeout: 10_000 });

  await tap(game, best);
  await expect(mine(game)).toHaveText(`You already took ${best.toUpperCase()}.`);
  await game.getByRole('button', { name: 'Clear' }).click();

  for (let i = 0; i < 3; i++) {
    await pass(game);
    await expect(game.getByLabel('Passed')).toHaveCount(i + 1);
  }
  await expect(game.getByRole('heading', { name: 'Words left behind' })).toBeVisible({
    timeout: 10_000,
  });
  await game.getByRole('button', { name: 'Start round 2' }).click();
  await expect(game.getByText('Round 2 of 2')).toBeVisible();
  await expect(mine(game)).toBeVisible({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('plays a shared game of Anagrams by keyboard', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(mine(game)).toHaveText(/Player 1's turn/);
  const [best, second] = await words(game);
  await rack(game).getByRole('button').first().click();
  await page.keyboard.press('Backspace');
  await page.keyboard.type(best);
  await page.keyboard.press('Enter');
  await expect(mine(game)).toHaveText(
    `Player 1 took ${best.toUpperCase()} for 12. Player 2's turn. Find a word.`,
  );
  await page.keyboard.type(second);
  await page.keyboard.press('Enter');
  await expect(game.getByLabel(new RegExp(`^${second.toUpperCase()},`))).toBeVisible();
  await pass(game);
  await expect(game.getByLabel('Passed')).toHaveCount(1);
  await pass(game);
  await game.getByRole('button', { name: 'Start round 2' }).click();
  await expect(mine(game)).toHaveText(/Player 2's turn/);
  await pass(game);
  await expect(game.getByLabel('Passed')).toHaveCount(1);
  await pass(game);
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Anagrams at an online table', async ({ page, browser, baseURL }) => {
  const { ada, host, away, close } = await seatTwo(page, browser, baseURL!, 'anagrams');
  await expect(away.getByRole('status')).toHaveText(`${ada} is thinking…`);
  const [best, second] = await words(host);
  await tap(away, second);
  await tap(host, best);
  await host.getByRole('button', { name: 'Play +12' }).click();
  await expect(mine(away)).toHaveText(new RegExp(`${ada} took ${best.toUpperCase()}`));
  await away.getByRole('button', { name: /^Play \+/ }).click();
  await expect(host.getByLabel(new RegExp(`^${second.toUpperCase()},`))).toBeVisible();
  await close();
});
