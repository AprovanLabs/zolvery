import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

const dir = 'games/name-the-year/data/days';
const years = new Map<string, number>(
  readdirSync(dir).flatMap((f) =>
    JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')).map((e: any) => [e.event, e.year]),
  ),
);

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/play/name-the-year?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.getByRole('region', { name: 'Number keys' })).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const year = async () => years.get((await game.locator('.z-heading h2').textContent())!)!;
  return { game, errors, year, status: game.getByRole('status') };
}

test('plays five rounds of Name the Year @phone', async ({ page }) => {
  const { game, errors, year, status } = await open(page);
  const key = (k: string) => game.getByRole('button', { name: k, exact: true });
  await expect(key('Guess')).toBeDisabled();
  await key('9').click();
  await key('Delete').click();
  await expect(key('Guess')).toBeDisabled();
  for (let i = 0; i < 5; i++) {
    if (i) await key('Next round').click();
    await expect(key('Guess')).toBeVisible();
    const y = (await year()) + (i ? 0 : 2);
    for (const d of String(y)) await key(d).click();
    await key(`Guess ${y}`).click();
    await expect(status).toContainText(i ? 'Spot on! +100' : '2 years too late');
  }
  await expect(page.getByText(/Scored 4\d\d points/)).toBeVisible();
  await game.getByRole('button', { name: /^Round 1,/ }).click();
  await expect(status).toContainText('2 years too late');
  expect(errors).toEqual([]);
});

test('ranks a daily Name the Year played by keyboard', async ({ page }) => {
  await signIn(page.request, unique('ny'));
  const { game, year, status } = await open(page, 'daily');
  await game.locator('.z-heading h2').click();
  for (let i = 0; i < 5; i++) {
    if (i) await page.keyboard.press('Enter');
    await expect(game.getByRole('region', { name: 'Number keys' })).toBeVisible();
    const y = await year();
    if (i === 1) {
      await game.getByRole('button', { name: '1', exact: true }).click();
      await page.keyboard.press('Backspace');
    }
    await page.keyboard.type(String(y));
    await expect(game.getByRole('button', { name: `Guess ${y}` })).toBeEnabled();
    await page.keyboard.press('Enter');
    await expect(status).toContainText('Spot on');
  }
  await expect(page.getByText('Scored 500 points')).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's score/ })).toBeVisible();
});
