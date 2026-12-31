import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

const key = (w: string) => [...w.toLowerCase()].sort().join('');
const bank = readdirSync('games/all-nine-letters/data')
  .map((f): string => JSON.parse(readFileSync(`games/all-nine-letters/data/${f}`, 'utf8')))
  .map((l) => {
    const [main, rare] = l.split('|');
    const [word, center, goal, ...rest] = main.split(' ');
    return {
      word,
      center,
      goal: Number(goal),
      common: [word, ...rest],
      all: [word, ...rest, ...rare.split(' ')],
    };
  });

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/all-nine-letters?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const rack = game.getByRole('group', { name: 'Letters' });
  await expect(rack.getByRole('button')).toHaveCount(9);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const letters = (await rack.getByRole('button').allTextContents()).join('').toLowerCase();
  const p = bank.find((b) => key(b.word) === key(letters))!;
  expect(letters[4]).toBe(p.center);
  const button = (name: string) => game.getByRole('button', { name, exact: true });
  const tap = async (w: string) => {
    for (const l of w.toUpperCase())
      await rack.getByRole('button', { name: l, pressed: false }).first().click();
  };
  return { game, rack, letters, p, button, tap, errors, status: game.getByRole('status') };
}

test('finds words and finishes All Nine Letters @phone', async ({ page }) => {
  const { game, rack, letters, p, button, tap, errors, status } = await open(page);
  await button('Shuffle').click();
  await expect(rack.getByRole('button').nth(4)).toHaveText(p.center.toUpperCase());

  const outer = [...letters]
    .filter((l) => l !== p.center)
    .slice(0, 4)
    .join('');
  await tap(outer);
  await button('Enter').click();
  await expect(status).toHaveText(`Every word needs ${p.center.toUpperCase()}`);
  for (let i = 0; i < 4; i++)
    await game
      .getByRole('button', { name: /^Remove/ })
      .first()
      .click();

  await tap(p.word);
  await button('Enter').click();
  await expect(status).toContainText('All nine letters!');
  await expect(game.getByRole('list', { name: 'Found words' })).toContainText(p.word.toUpperCase());

  await button('Finish').click();
  await button('Keep playing').click();
  await button('Finish').click();
  await button('Finish with 16').click();
  await expect(page.getByText('Scored 16 points')).toBeVisible();
  await expect(game.getByRole('list', { name: 'Missed words' })).toContainText(
    p.common[1].toUpperCase(),
  );
  expect(errors).toEqual([]);
});

test('ranks a daily All Nine Letters played by keyboard', async ({ page }) => {
  await signIn(page.request, unique('anl'));
  const { game, letters, p, button, status } = await open(page, 'daily');
  const odd = [...letters.replace(p.center, '')];
  let junk = '';
  for (let i = 0; i < 8 && (!junk || p.all.includes(junk)); i++)
    junk = p.center + odd.slice(i).concat(odd.slice(0, i)).slice(0, 3).join('');
  await page.keyboard.type(junk);
  await page.keyboard.press('Enter');
  await expect(status).toContainText("isn't in the word list");
  await page.keyboard.press('Escape');
  await page.keyboard.type(p.word);
  await page.keyboard.press('Enter');
  await expect(status).toContainText('All nine letters!');
  await page.keyboard.type(p.word);
  await page.keyboard.press('Enter');
  await expect(status).toContainText('already found');
  await page.keyboard.press('Escape');
  await page.keyboard.type(p.common[1]);
  await page.keyboard.press('Enter');
  await expect(game.getByRole('list', { name: 'Found words' }).getByRole('listitem')).toHaveCount(
    2,
  );
  await button('Finish').click();
  const score = 16 + p.common[1].length - 3 + (p.common[1].length === 9 ? 10 : 0);
  if (score < p.goal) await button(`Finish with ${score}`).click();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's score/ })).toBeVisible();
});
