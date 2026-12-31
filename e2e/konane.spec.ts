import { expect, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const sq = (page: Page, name: string) =>
  frame(page).getByRole('button', { name: new RegExp(`^${name},`) });
const status = (page: Page) => frame(page).getByRole('status');

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/konane?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

async function lift(page: Page, name: string) {
  await sq(page, name).click();
  await expect(sq(page, name)).toHaveAccessibleName(/empty/);
}

async function jump(page: Page, from: string, to: string) {
  await sq(page, from).click();
  await sq(page, to).click();
  await expect(sq(page, to)).toHaveAccessibleName(/stone/);
}

test('plays Kōnane against the bot @phone', async ({ page }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText('Your turn. Lift a highlighted stone.');
  await expect(frame(page).getByRole('button', { name: /lift$/ })).toHaveCount(4);
  await expect(sq(page, 'b7')).toBeDisabled();
  await lift(page, 'd5');
  await expect(status(page)).toHaveText('Your turn. Choose a highlighted stone.');

  const ready = frame(page).getByRole('button', { name: /can jump$/ });
  await expect(ready).toHaveCount(3);
  const stone = sq(page, (await ready.first().getAttribute('aria-label'))!.slice(0, 2));
  await stone.click();
  await expect(status(page)).toHaveText('Choose where to land.');
  await stone.click();
  await expect(status(page)).toHaveText('Your turn. Choose a highlighted stone.');
  await stone.click();
  await frame(page)
    .getByRole('button', { name: /jump here to take 1$/ })
    .click();
  await expect(frame(page).getByRole('button', { name: /Your stone/ })).toHaveCount(30);
  await expect(status(page)).toHaveText(/Your turn/);
  expect(errors).toEqual([]);
});

test('finishes a shared game of Kōnane', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await lift(page, 'a8');
  await expect(status(page)).toHaveText("Player 2's turn. Lift a stone beside the gap.");
  await lift(page, 'b8');
  const line =
    'a6-a8 d8-b8 a8-c8 b6-b8 d7-b7 b8-b6 f7-d7 f8-b8 c6-a6 d6-d8 f5-f7 d4-d6 b5-f5 f4-f6 e6-c6 c3-c7 g6-e6 d2-d4 g4-g6 h6-d6 a4-c4 h8-f8 a6-a4 b2-b4 g2-g4 f2-f4';
  for (const step of line.split(' ')) {
    const [a, b] = step.split('-');
    await jump(page, a, b);
    if (step === 'f8-b8') await expect(status(page)).toHaveText(/Player 2 took 2 stones/);
  }
  await expect(status(page)).toHaveText('Player 1 has no jumps left.');
  await expect(page.getByText('Player 2 won')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Kōnane by keyboard', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await sq(page, 'a8').focus();
  await page.keyboard.press('Enter');
  await expect(sq(page, 'a8')).toHaveAccessibleName(/empty/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(sq(page, 'b8')).toHaveAccessibleName(/empty/);
  await sq(page, 'a6').focus();
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('Choose where to land.');
  await page.keyboard.press('Escape');
  await expect(status(page)).toHaveText(/Choose a highlighted stone/);
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(sq(page, 'a8')).toHaveAccessibleName(/Player 1's stone/);
  expect(errors).toEqual([]);
});

test('plays Kōnane at an online table', async ({ page, browser, baseURL }) => {
  const { ada, guest, close } = await seatTwo(page, browser, baseURL!, 'konane');
  await expect(status(guest)).toHaveText(`${ada} is playing…`);
  await lift(page, 'd5');
  await lift(guest, 'e5');
  await jump(page, 'b5', 'd5');
  await expect(sq(guest, 'd5')).toHaveAccessibleName(`d5, ${ada}'s stone`);
  await close();
});
