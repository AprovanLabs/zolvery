import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

const dir = 'games/name-the-flag/data';
const read = (path: string) => JSON.parse(readFileSync(`${dir}/${path}`, 'utf8'));
const NAMES = new Map<string, string>();
for (const f of readdirSync(`${dir}/continents`))
  for (const flag of read(`continents/${f}`)) NAMES.set(read(`art/${flag.art}.json`), flag.name);

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`/play/name-the-flag?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const answer = async (k: number) =>
    NAMES.get((await game.getByAltText(`Mystery flag ${k + 1}`).getAttribute('src'))!)!;
  return { game, answer, errors, input: game.getByRole('combobox', { name: 'Country' }) };
}

test('names five flags @phone', async ({ page }) => {
  const { game, answer, errors, input } = await open(page);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const status = game.getByRole('status');

  const first = await answer(0);
  await input.fill('qqq');
  await input.press('Enter');
  await expect(game.getByText('No country by that name.')).toBeVisible();
  const wrong = first === 'Peru' ? 'Chile' : 'Peru';
  await input.fill(wrong);
  await game.getByRole('option', { name: wrong, exact: true }).click();
  await expect(game.getByRole('img', { name: 'Tries left: 2 of 3' })).toBeVisible();
  await game.getByRole('button', { name: /Show region/ }).click();
  await expect(game.getByRole('button', { name: /Show region/ })).toHaveCount(0);
  await input.fill(first);
  await game.getByRole('button', { name: 'Guess' }).click();
  await expect(status).toContainText('Correct! +40');
  await expect(game.getByRole('heading', { name: first, exact: true })).toBeVisible();

  for (let k = 1; k < 5; k++) {
    await game.getByRole('button', { name: 'Next flag' }).click();
    await answer(k);
    await game.getByRole('button', { name: 'Skip' }).click();
  }
  await expect(page.getByText('Scored 40 points')).toBeVisible();
  await expect(game.locator('.f-recap li')).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('ranks a daily Name the Flag played by keyboard', async ({ page }) => {
  await signIn(page.request, unique('nf'));
  const { game, answer, input } = await open(page, 'daily');
  await input.focus();
  for (let k = 0; k < 5; k++) {
    if (k) {
      await page.keyboard.press('Enter');
      await expect(input).toBeFocused();
    }
    await page.keyboard.type(await answer(k));
    await page.keyboard.press('Enter');
    if (k < 4) await expect(game.getByRole('status')).toContainText('Correct! +100');
  }
  await expect(page.getByText('Scored 500 points')).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's score/ })).toBeVisible();
});
