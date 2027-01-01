import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

interface Q {
  ask: string;
  answer: string;
  fibs: string[];
  note: string;
}
const dir = 'games/fib-almanac/data/days';
const all = new Map<string, Q>(
  readdirSync(dir).flatMap((f) =>
    (JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as Q[]).map((q) => [q.ask, q] as const),
  ),
);

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/play/fib-almanac?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const heading = game.locator('.z-heading h2');
  await expect(heading).toBeVisible();
  const fits = async () =>
    expect(
      await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  await fits();
  const asked = async () => all.get((await heading.textContent())!)!;
  const option = (text: string) =>
    game.locator('button.f-option', { has: game.getByText(text, { exact: true }) });
  const button = (name: string) => game.getByRole('button', { name, exact: true });
  return { game, errors, heading, asked, option, button, fits, status: game.getByRole('status') };
}

test('finds truths and writes a fib in Fib Almanac @phone', async ({ page }) => {
  const { game, errors, heading, asked, option, button, fits, status } = await open(page);
  let q = await asked();
  await option(q.answer).click();
  await expect(status).toContainText("That's the truth!");
  await expect(game.getByText(q.note)).toBeVisible();
  await fits();
  await button('Next question').click();
  await expect(heading).not.toHaveText(q.ask);
  q = await asked();
  await option(q.fibs[0]).click();
  await expect(status).toContainText('You fell for a fib.');
  await button('Next question').click();
  await button('Show me').click();
  await expect(status).toContainText("Here's the truth.");
  await button('Write your fib').click();

  const field = game.getByLabel('Your fib');
  await expect(field).toBeVisible();
  await fits();
  const first = await asked();
  await button('Swap question').click();
  await expect(heading).not.toHaveText(first.ask);
  await expect(button('Swap question')).toHaveCount(0);
  q = await asked();
  await field.fill(q.answer);
  await expect(status).toContainText('too close to the truth');
  await expect(button('Finish')).toBeDisabled();
  await field.fill(q.fibs[1]);
  await button('Finish').click();
  await expect(page.getByText('Found 1 of 3 truths')).toBeVisible();
  await expect(game.getByText(q.fibs[1], { exact: true })).toBeVisible();
  await fits();
  expect(errors).toEqual([]);
});

test('plays the daily Fib Almanac by keyboard', async ({ page }) => {
  await signIn(page.request, unique('fib'));
  const { game, heading, asked, status } = await open(page, 'daily');
  await heading.click();
  for (let i = 0; i < 3; i++) {
    await expect(status).toContainText('One answer is true');
    const q = await asked();
    const at = (await game.locator('.f-words').allTextContents()).indexOf(q.answer);
    await page.keyboard.press(String(at + 1));
    await expect(status).toContainText("That's the truth!");
    await page.keyboard.press('Enter');
  }
  const field = game.getByLabel('Your fib');
  await expect(field).toBeFocused();
  await page.keyboard.type((await asked()).fibs[2]);
  await expect(game.getByRole('button', { name: 'Send fib' })).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Found 3 of 3 truths')).toBeVisible();
  await expect(game.getByText(/try to spot it tomorrow/)).toBeVisible();
});
