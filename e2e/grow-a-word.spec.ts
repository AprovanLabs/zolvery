import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

const bank = readdirSync('games/grow-a-word/data')
  .map((f): string => JSON.parse(readFileSync(`games/grow-a-word/data/${f}`, 'utf8')))
  .map((l) => l.split('|')[0].split(' '));

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/grow-a-word?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const draft = game.locator('.g-draft');
  await expect(draft).toBeVisible();
  const seed = (await draft.textContent())!.toLowerCase();
  const [, , ...words] = bank.find((b) => b[0] === seed)!;
  const score = words.reduce((n, w) => n + w.length, 0);
  const key = (name: string) => game.getByRole('button', { name, exact: true });
  return { game, draft, seed, words, score, key, errors, status: game.getByRole('status') };
}

test('grows four words in Long-Winded @phone', async ({ page, isMobile }) => {
  const { game, draft, seed, words, score, key, errors, status } = await open(page);
  const enter = async (w: string) => {
    if (isMobile) {
      for (const c of w.toUpperCase()) await key(c).click();
      await key('Enter').click();
    } else {
      await page.keyboard.type(w);
      await page.keyboard.press('Enter');
    }
  };
  await enter(`${seed}qqq`);
  await expect(status).toContainText("isn't in the word list");
  for (let i = 0; i < seed.length + 3; i++) await key('Delete').click();
  await expect(draft).toHaveAccessibleName(`Seed letters ${seed.toUpperCase()}`);
  for (const w of words) {
    await enter(w);
    await expect(game.getByLabel(`${w.toUpperCase()}, ${w.length} points`)).toBeVisible();
    const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
  await expect(page.getByText(`Scored ${score} points`)).toBeVisible();
  expect(errors).toEqual([]);
});

test('ranks a daily Long-Winded finished early', async ({ page }) => {
  await signIn(page.request, unique('gw'));
  const { game, words, key } = await open(page, 'daily');
  await page.keyboard.type(words[0]);
  await page.keyboard.press('Enter');
  await key('Finish early').click();
  await key(`Finish with ${words[0].length}`).click();
  await expect(game.getByText('Other long words')).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's score/ })).toBeVisible();
});
