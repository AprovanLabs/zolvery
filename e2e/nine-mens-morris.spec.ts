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
  await page.goto('/play/nine-mens-morris?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const overflow = await frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return errors;
}

/** Plays turns written `from-to-take`. */
async function turns(page: Page, line: string) {
  for (const step of line.split(' ')) {
    const [a, b, take] = step.split('-');
    if (a) await sq(page, a).click();
    await sq(page, b).click();
    if (take) {
      await sq(page, take).click();
      await expect(sq(page, take)).toHaveAccessibleName(/empty/);
    }
    await expect(sq(page, b)).toHaveAccessibleName(/piece/);
    await expect(status(page)).not.toHaveText(/A mill!/);
  }
}

test("plays Nine Men's Morris against the bot @phone", async ({ page }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText('Your turn. Place a piece.');
  await expect(frame(page).getByRole('button', { name: /place here$/ })).toHaveCount(24);
  await sq(page, 'd2').click();
  await expect(sq(page, 'd2')).toHaveAccessibleName('d2, Your piece');
  await expect(frame(page).getByRole('button', { name: /Bot's piece/ })).toHaveCount(1);
  await expect(status(page)).toHaveText('Your turn. Place a piece.');
  await expect(frame(page).getByText('8 to place')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test("makes a mill in a shared game of Nine Men's Morris @phone", async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await turns(page, '-a1- -a7- -d1- -g7-');
  await sq(page, 'g1').click();
  await expect(status(page)).toHaveText('A mill! Choose a piece to take.');
  await expect(frame(page).locator('.z-points [data-trail]')).toHaveCount(1);
  await expect(frame(page).locator('.z-cell[data-tone="good"]')).toHaveCount(3);
  await frame(page).getByRole('button', { name: 'Take back move' }).click();
  await expect(sq(page, 'g1')).toHaveAccessibleName(/empty/);
  await turns(page, '-g1-a7');
  await expect(status(page)).toHaveText("Player 1 made a mill. Player 2's turn.");
  await expect(frame(page).locator('.z-seat-score')).toHaveText(['9', '8']);
  expect(errors).toEqual([]);
});

test("finishes a game of Nine Men's Morris", async ({ page }) => {
  test.setTimeout(60_000);
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await turns(
    page,
    '-d2- -g4- -c5- -d1- -e3- -a7- -e5- -b4- -d5-g4 -b6- -e4-d1 -g1- -f6- -c3- -b2- -d1- -f2-a7 -d7- e4-f4-b4 d7-d6- f4-e4-d6 b6-b4- e4-f4-g1',
  );
  await expect(frame(page).getByText('Can fly')).toBeVisible();
  await turns(page, 'd1-d3- f4-e4-d3');
  await expect(status(page)).toHaveText('Player 2 has too few pieces to make a mill.');
  await expect(page.getByText('Player 1 won')).toBeVisible();
  expect(errors).toEqual([]);
});

test("plays Nine Men's Morris by keyboard", async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await sq(page, 'a7').focus();
  await page.keyboard.press('Enter');
  await expect(sq(page, 'a7')).toHaveAccessibleName(/piece/);
  await page.keyboard.press('ArrowRight');
  await expect(sq(page, 'd7')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(sq(page, 'd6')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sq(page, 'd6')).toHaveAccessibleName(/Player 2's piece/);
  await turns(page, '-g7- -a1-');
  await sq(page, 'd7').focus();
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText(/A mill!/);
  await page.keyboard.press('Escape');
  await expect(sq(page, 'd7')).toHaveAccessibleName(/empty/);
  expect(errors).toEqual([]);
});

test("plays Nine Men's Morris at an online table", async ({ page, browser, baseURL }) => {
  const { ada, bo, guest, close } = await seatTwo(page, browser, baseURL!, 'nine-mens-morris');
  await expect(status(guest)).toHaveText(`${ada} is playing…`);
  await sq(page, 'd2').click();
  await expect(sq(guest, 'd2')).toHaveAccessibleName(`d2, ${ada}'s piece`);
  await sq(guest, 'b4').click();
  await expect(sq(page, 'b4')).toHaveAccessibleName(`b4, ${bo}'s piece`);
  await close();
});
