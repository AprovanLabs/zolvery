import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

const POINTS = [0, 0, 0, 2, 4, 7, 11, 16];

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/afterletter?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const tiles = game.getByRole('group', { name: 'Letters' }).getByRole('button');
  await expect(tiles).toHaveCount(10);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const read = async () =>
    (await tiles.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')![0])))
      .join('')
      .toLowerCase();
  const rack = await read();
  const line = readFileSync('games/afterletter/racks.txt', 'utf8')
    .split('\n')
    .find((l) => l.startsWith(rack))!;
  const words = line.slice(12).replace(/\.+$/, '').split(' ');
  const turn = (n: number) => game.getByRole('listitem', { name: new RegExp(`^Turn ${n}:`) });
  const tap = async (word: string) => {
    const now = await read();
    const used: number[] = [];
    for (const l of word) {
      let i = now.indexOf(l);
      while (used.includes(i)) i = now.indexOf(l, i + 1);
      used.push(i);
      await tiles.nth(i).click();
    }
  };
  const type = async (from: number) => {
    for (let i = from; i < words.length; i++) {
      await page.keyboard.type(words[i]);
      await page.keyboard.press('Enter');
      await expect(turn(i + 1)).toHaveAccessibleName(new RegExp(words[i].toUpperCase()));
    }
  };
  const score = words.reduce((s, w) => s + POINTS[w.length], 0);
  const button = (name: string | RegExp) => game.getByRole('button', { name });
  return {
    game,
    tiles,
    rack,
    read,
    words,
    turn,
    tap,
    type,
    score,
    button,
    errors,
    status: game.getByRole('status'),
  };
}

test('spells words in Afterletter by tapping @phone', async ({ page }) => {
  const { game, tiles, rack, read, words, turn, tap, type, button, errors, status } =
    await open(page);
  await expect(status).toContainText('Used letters move on');
  await expect(button('Play')).toBeDisabled();

  const first = rack[0].toUpperCase();
  await tiles.first().click();
  await expect(tiles.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(tiles.first()).toHaveAccessibleName(/becomes/);
  await game.getByRole('button', { name: `Remove ${first}` }).click();
  await expect(tiles.first()).toHaveAttribute('aria-pressed', 'false');

  const w = words[0];
  await tap(w);
  await expect(game.getByRole('group', { name: `Word ${w.toUpperCase()}` })).toBeVisible();
  await button(`Play +${POINTS[w.length]}`).click();
  await expect(turn(1)).toHaveAccessibleName(new RegExp(w.toUpperCase()));
  await expect(game.getByRole('img', { name: `Score ${POINTS[w.length]}` })).toBeVisible();
  expect(await read()).not.toBe(rack);

  await type(1);
  await expect(page.getByText(/^Scored \d+ points$/)).toBeVisible();
  await expect(status).toContainText('past the goal');
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(turn(1)).toHaveAccessibleName('Turn 1: open');
  expect(errors).toEqual([]);
});

test('refuses non-words, clears, and skips in Afterletter', async ({ page }) => {
  const { tiles, rack, read, turn, button, errors, status } = await open(page);
  await tiles.first().focus();
  await page.keyboard.press('z');
  await expect(status).toHaveText('No Z left to use');
  await page.keyboard.type(rack.slice(4, 7));
  await page.keyboard.press('Enter');
  await expect(status).toContainText("isn't in the word list");
  await page.keyboard.press('Backspace');
  await expect(status).toContainText('three letters');
  await page.keyboard.press('Escape');
  await expect(button('Clear')).toBeDisabled();

  await button('Skip').click();
  await expect(status).toContainText('move every letter on');
  await button('Cancel').click();
  await expect(turn(1)).toHaveAccessibleName('Turn 1: open');
  await button('Skip').click();
  await button('Yes, skip').click();
  await expect(turn(1)).toHaveAccessibleName('Turn 1: skipped');
  expect(await read()).not.toBe(rack);
  expect(errors).toEqual([]);
});

test('ranks a daily Afterletter', async ({ page }) => {
  await signIn(page.request, unique('al'));
  const { tiles, type, score, status } = await open(page, 'daily');
  await expect(status).toContainText("Today's letters");
  await tiles.first().focus();
  await type(0);
  await expect(page.getByText(`Scored ${score} points`)).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's score/ })).toBeVisible();
});
