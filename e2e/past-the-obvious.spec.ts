import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

const dir = 'games/past-the-obvious/data/days';
const bank = new Map<string, string[]>(
  readdirSync(dir).flatMap((f) =>
    JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')).map((p: any) => [
      p.ask,
      p.answers.map((a: string) => a.split('|')[0]),
    ]),
  ),
);

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/play/past-the-obvious?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const safe = game.getByLabel('Safe answer');
  const bold = game.getByLabel('Bolder answer');
  await expect(safe).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const list = async () => bank.get((await game.locator('.z-heading h2').textContent())!)!;
  return { game, errors, safe, bold, list, status: game.getByRole('status') };
}

test('plays five rounds of Past the Obvious @phone', async ({ page }) => {
  const { game, errors, safe, bold, list, status } = await open(page);
  const send = game.getByRole('button', { name: 'Answer', exact: true });
  const next = game.getByRole('button', { name: 'Next round' });
  await safe.fill('xqzv');
  await send.click();
  await expect(status).toContainText("isn't on our list. 2 tries left.");
  let l = await list();
  await safe.fill(l[0].toLowerCase());
  await send.click();
  await bold.fill(l[0]);
  await send.click();
  await expect(status).toContainText('already your safe answer');
  await bold.fill(l[l.length - 1]);
  await send.click();
  await expect(status).toContainText('Bolder paid off! +100');
  await expect(game.getByText('Most expected')).toBeVisible();

  await next.click();
  await expect(safe).toBeVisible();
  l = await list();
  await safe.fill(l[0]);
  await safe.press('Enter');
  await game.getByRole('button', { name: 'Keep 10 points' }).click();
  await expect(status).toContainText('You kept your safe answer. +10');

  for (let i = 2; i < 5; i++) {
    await next.click();
    await game.getByRole('button', { name: 'Skip round' }).click();
    await expect(status).toContainText('No answer this round');
  }
  await expect(page.getByText('Scored 110 points')).toBeVisible();
  await game.getByRole('list', { name: 'Your answers' }).getByRole('button').first().click();
  await expect(status).toContainText('Bolder paid off');
  expect(errors).toEqual([]);
});

test('ranks a daily Past the Obvious', async ({ page }) => {
  await signIn(page.request, unique('po'));
  const { safe, bold, list, status } = await open(page, 'daily');
  for (let i = 0; i < 5; i++) {
    if (i) await page.keyboard.press('Enter');
    await expect(safe).toBeVisible();
    const l = await list();
    await safe.fill(l[0]);
    await safe.press('Enter');
    await bold.fill(l[l.length - 1]);
    await bold.press('Enter');
    await expect(status).toContainText('Bolder paid off');
  }
  await expect(page.getByText('Scored 500 points')).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's score/ })).toBeVisible();
});
