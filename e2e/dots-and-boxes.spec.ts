import { expect, type Page, test } from '@playwright/test';
import { choose, reconfigure, signIn, startGame, toSetup, unique } from './people';

const frame = (page: Page) => page.frameLocator('iframe');
const line = (page: Page, name: string) =>
  frame(page).getByRole('button', { name: new RegExp(`^${name}(,|$)`) });
const status = (page: Page) => frame(page).getByRole('status');
const drawn = (page: Page) => frame(page).getByRole('button', { name: / line$/ });
const overflow = (page: Page) =>
  frame(page)
    .locator('html')
    .evaluate((el) => el.scrollWidth - el.clientWidth);

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/dots-and-boxes?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  return errors;
}

async function draw(page: Page, ...names: string[]) {
  for (const n of names) {
    await line(page, n).click();
    await expect(line(page, n)).toHaveAccessibleName(/ line$/);
  }
}

test('plays Dots and Boxes against the bot @phone', async ({ page, isMobile }) => {
  const errors = await open(page);
  await expect(status(page)).toHaveText('Your turn. Join two neighboring dots.');
  await expect(frame(page).getByRole('group', { name: 'Board' }).getByRole('button')).toHaveCount(
    60,
  );
  // A press a little off the line still finds it.
  const box = (await line(page, 'c3 top').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2 + 8;
  if (isMobile) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(line(page, 'c3 top')).toHaveAccessibleName('c3 top, Your line');
  await expect(drawn(page)).toHaveCount(2);
  await expect(status(page)).toHaveText('Your turn. Draw a line.');
  expect(errors).toEqual([]);
});

test('closes a box and goes again in a shared game @phone', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await draw(page, 'a5 top', 'a5 left', 'b5 left');
  await expect(status(page)).toHaveText("Player 2's turn. Draw a line.");
  await draw(page, 'a4 top');
  await expect(frame(page).getByRole('img', { name: "a5, Player 2's box" })).toBeVisible();
  await expect(status(page)).toHaveText('Player 2 goes again.');
  await expect(frame(page).locator('.z-seat').nth(1)).toContainText('1');
  await draw(page, 'e1 bottom');
  await expect(status(page)).toHaveText("Player 2 took 1 box. Player 1's turn.");
  expect(errors).toEqual([]);
});

test('finishes a small game of Dots and Boxes', async ({ page }) => {
  const errors = await open(page);
  await toSetup(page);
  await choose(page, 'Opponent', 'person');
  await choose(page, 'Board', '3');
  await startGame(page);
  const free = frame(page).locator('.z-edge:not([aria-disabled])');
  await expect(free).toHaveCount(24);
  for (let i = 0; i < 24; i++) {
    await free.first().focus();
    await page.keyboard.press('Enter');
    await expect(drawn(page)).toHaveCount(i + 1);
  }
  await expect(status(page)).toHaveText(/Player \d wins with \d boxes\./);
  expect(errors).toEqual([]);
});

test('draws lines by keyboard', async ({ page }) => {
  const errors = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await line(page, 'a5 top').focus();
  await page.keyboard.press('ArrowRight');
  await expect(line(page, 'b5 top')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(line(page, 'b5 left')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(line(page, 'b5 left')).toHaveAccessibleName("b5 left, Player 1's line");
  await page.keyboard.press('ArrowDown');
  await expect(line(page, 'b4 left')).toBeFocused();
  expect(errors).toEqual([]);
});

test('seats four players at Dots and Boxes @phone', async ({ page }) => {
  await page.goto('/play/dots-and-boxes');
  await choose(page, 'Players', '4');
  await startGame(page);
  await expect(frame(page).locator('.z-seat')).toHaveCount(4);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await draw(page, 'a5 top');
  await expect(drawn(page)).toHaveCount(4);
  await expect(status(page)).toHaveText('Your turn. Draw a line.');
});

test('plays Dots and Boxes at an online table', async ({ page, browser, baseURL }) => {
  const ada = unique('ada');
  const bo = unique('bo');
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, ada);
  await signIn(guest.request, bo);
  await page.goto('/play/dots-and-boxes?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();
  await page.getByRole('button', { name: 'Start with 2 players' }).click();
  await expect(status(guest)).toHaveText(`${ada} is playing…`);
  await draw(page, 'a5 top');
  await expect(line(guest, 'a5 top')).toHaveAccessibleName(`a5 top, ${ada}'s line`);
  await draw(guest, 'a5 left');
  await expect(line(page, 'a5 left')).toHaveAccessibleName(`a5 left, ${bo}'s line`);
  await other.close();
});
