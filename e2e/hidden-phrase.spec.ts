import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { readList } from '../games/hidden-phrase/phrase';
import { signIn, unique } from './people';

const all = readList(readFileSync('games/hidden-phrase/phrases.txt', 'utf8'));
const shape = (t: string) => t.replace(/[a-z]/g, '_');

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/hidden-phrase?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const text = game.locator('.h-text');
  await expect(text).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const category = await game.locator('.z-badge').textContent();
  const shown = await text.evaluate((el) =>
    [...el.children]
      .map((w) => [...w.children].map((c) => c.textContent || '_').join(''))
      .join(' '),
  );
  const fits = all.filter((p) => p.category === category && shape(p.text) === shown);
  expect(fits.length).toBeGreaterThan(0);
  const key = (c: string) =>
    game.getByRole('button', { name: new RegExp(`^${c.toUpperCase()}(,|$)`) });
  return { game, text, fits, key, errors, status: game.getByRole('status') };
}

test('runs out of misses in Hidden Phrase @phone', async ({ page }) => {
  const { text, fits, key, errors, status } = await open(page);
  const wrong = [...'zxqjvkwfbgyphmcu'].filter((c) => fits.every((p) => !p.text.includes(c)));
  const hit = [...'etaoinshrdl'].find((c) => fits.every((p) => p.text.includes(c)))!;
  await key(hit).click();
  await expect(key(hit)).toHaveAccessibleName(/in the phrase/);
  await expect(status).toContainText(hit.toUpperCase());
  for (const c of wrong.slice(0, 6)) {
    await key(c).click();
    if (c !== wrong[5]) await expect(key(c)).toHaveAccessibleName(/not in the phrase/);
  }
  await expect(page.getByText('Out of misses', { exact: true })).toBeVisible();
  await expect(text).toHaveAttribute('data-end', 'lost');
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('Guess a letter');
  expect(errors).toEqual([]);
});

test('ranks a daily Hidden Phrase solved by keyboard', async ({ page }) => {
  await signIn(page.request, unique('hp'));
  const { game, text, fits } = await open(page, 'daily');
  let left = fits;
  let tried = '';
  for (;;) {
    const c = [...left[0].text].find((x) => /[a-z]/.test(x) && !tried.includes(x))!;
    tried += c;
    await page.keyboard.press(c);
    const done = text.and(game.locator('[data-end]'));
    await expect(game.locator(`[aria-label^="${c.toUpperCase()},"]`).or(done)).toBeVisible();
    if (await done.count()) break;
    const seen = (await text.textContent())!.includes(c.toUpperCase());
    left = left.filter((p) => p.text.includes(c) === seen);
  }
  await expect(text).toHaveAttribute('data-end', 'won');
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fewest misses/ })).toBeVisible();
});
