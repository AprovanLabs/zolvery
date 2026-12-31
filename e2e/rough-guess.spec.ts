import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

const dir = 'games/rough-guess/data/days';
const answers = new Map<string, number>(
  readdirSync(dir).flatMap((f) =>
    JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')).map((q: any) => [q.ask, q.answer]),
  ),
);

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/play/rough-guess?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const low = game.getByLabel('At least', { exact: true });
  const high = game.getByLabel('At most', { exact: true });
  await expect(low).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const answer = async () => answers.get((await game.locator('.z-heading h2').textContent())!)!;
  return { game, errors, low, high, answer, status: game.getByRole('status') };
}

test('plays five rounds of Rough Guess @phone', async ({ page }) => {
  const { game, errors, low, high, answer, status } = await open(page);
  const lock = game.getByRole('button', { name: 'Lock in range' });
  await expect(lock).toBeDisabled();
  await low.fill('2');
  await game.getByRole('button', { name: 'million' }).click();
  await expect(low).toHaveValue('2 million');
  await high.fill('2000000');
  await expect(status).toContainText('Leave some room');
  await high.fill('0');
  await expect(status).toContainText('above zero');

  for (let i = 0; i < 5; i++) {
    if (i) {
      await game.getByRole('button', { name: 'Next round' }).click();
      await expect(low).toHaveValue('');
    }
    const a = await answer();
    const [l, h] = i ? [a * 0.8, a * 1.2] : [a * 20, a * 30];
    await low.fill(String(l));
    await high.fill(String(h));
    await expect(status).toContainText('Worth 100 points');
    await lock.click();
    await expect(status).toContainText(i ? 'Inside your range! +100' : 'too high. +0');
    await expect(game.getByText(/^Source:/)).toBeVisible();
  }
  await expect(page.getByText('Scored 400 points')).toBeVisible();
  await game.getByRole('button', { name: 'Round 1, 0 points' }).click();
  await expect(status).toContainText('too high');
  expect(errors).toEqual([]);
});

test('ranks a daily Rough Guess', async ({ page }) => {
  await signIn(page.request, unique('rg'));
  const { low, high, answer, status } = await open(page, 'daily');
  for (let i = 0; i < 5; i++) {
    if (i) await page.keyboard.press('Enter');
    await expect(low).toHaveValue('');
    const a = await answer();
    await low.fill(String(a));
    await low.press('Enter');
    await expect(high).toBeFocused();
    await high.fill(String(a * 1.5));
    await high.press('Enter');
    await expect(status).toContainText('Inside your range');
  }
  await expect(page.getByText('Scored 500 points')).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's score/ })).toBeVisible();
});
