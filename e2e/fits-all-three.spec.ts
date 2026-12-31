import { readFileSync } from 'node:fs';
import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { parseRound } from '../games/fits-all-three/rounds';
import { signIn, unique } from './people';

const rounds = readFileSync('games/fits-all-three/puzzles.txt', 'utf8')
  .trim()
  .split('\n')
  .map(parseRound);

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/fits-all-three?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.f-clues')).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const key = (name: string | RegExp) => game.getByRole('button', { name, exact: true });
  return { game, key, errors, status: game.getByRole('status') };
}

async function answer(game: FrameLocator) {
  const clues = (await game.locator('.f-clues li span').allTextContents()).join(' ').toLowerCase();
  return rounds.find((r) => r.clues.map((c) => c.word).join(' ') === clues)!.answer;
}

test('plays five rounds of Fits All Three @phone', async ({ page, isMobile }) => {
  const { game, key, errors, status } = await open(page);
  const enter = async (w: string) => {
    if (isMobile) {
      for (const c of w.toUpperCase()) await key(c).click();
      await key('Enter').click();
    } else {
      await page.keyboard.type(w);
      await page.keyboard.press('Enter');
    }
  };
  const first = await answer(game);
  await key('Enter').click();
  await expect(status).toContainText('Fill in all');
  await enter('q'.repeat(first.length));
  await expect(status).toContainText("Here's a letter");
  await key(/^Hint/).click();
  await expect(game.locator('.f-answer [data-given]')).toHaveCount(2);
  await enter(first.slice(2));
  await expect(status).toContainText('+1');
  await key('Next round').click();
  await key('Skip').click();
  await expect(status).toContainText('The word was');
  for (let k = 2; k < 5; k++) {
    await key('Next round').click();
    await expect(status).toContainText('What word fits');
    await enter(await answer(game));
    await expect(status).toContainText('+3');
  }
  await expect(page.getByText('Scored 10 of 15')).toBeVisible();
  await key('Round 1, 1 point').click();
  await expect(game.locator('.f-clues b').first()).toHaveText(first.toUpperCase());
  expect(errors).toEqual([]);
});

test('ranks a daily Fits All Three played by keyboard', async ({ page }) => {
  await signIn(page.request, unique('fat'));
  const { game, status } = await open(page, 'daily');
  for (let k = 0; k < 5; k++) {
    if (k) await page.keyboard.press('Enter');
    await expect(status).toContainText('What word fits');
    await page.keyboard.type(await answer(game));
    await page.keyboard.press('Enter');
    await expect(status).toContainText('+3');
  }
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's score/ })).toBeVisible();
});
