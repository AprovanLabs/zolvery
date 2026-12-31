import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const TURN = 'Your turn. Pick a piece.';
const point = (game: FrameLocator, name: string) =>
  game.getByRole('button', { name: new RegExp(`^${name}(,|$)`) });
const press = (game: FrameLocator, name: string) => game.getByRole('button', { name, exact: true });
const corner = (game: FrameLocator) =>
  game.getByRole('group', { name: 'Chinese chess board' }).getByRole('button').first();

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/chinese-chess?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  const button = (name: string) => press(game, name);
  const at = (name: string) => point(game, name);
  const fits = async () =>
    expect(
      await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  const play = async (line: string) => {
    for (const m of line.split(' ')) {
      const [a, b] = m.split('-');
      await at(a).click();
      await at(b).click();
      await expect(at(a)).toHaveAccessibleName(a);
    }
  };
  const together = async () => {
    await reconfigure(page, 'Opponent', 'person');
    await expect(status).toHaveText("Player 1's turn. Pick a piece.");
  };
  await fits();
  return { game, status, button, at, fits, play, together, errors };
}

test('plays Chinese chess against a bot @phone', async ({ page }) => {
  const { game, status, button, at, play, errors } = await open(page);
  await expect(status).toHaveText(TURN);
  await expect(at('e5')).toBeDisabled();

  await at('b3').click();
  await expect(at('b3')).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toHaveText('Cannon: Slides straight. Jumps one piece to capture.');
  await expect(at('b10')).toHaveAccessibleName('b10, black horse, capture here');
  await expect(at('b10')).toHaveAttribute('data-mark', 'ring');
  await at('b3').click();
  await expect(game.locator('[data-mark]')).toHaveCount(0);

  await at('e10').click();
  await expect(status).toHaveText('General: One step straight, inside the palace.');
  await expect(game.locator('[data-mark]')).toHaveCount(0);

  await play('h3-e3');
  await expect(at('e3')).toHaveAccessibleName('e3, red cannon');
  await expect(status).toHaveText(TURN);
  await expect(game.locator('[data-last]')).toHaveCount(2);

  await button('Offer draw').click();
  await expect(status).toHaveText('Bot declined the draw.');
  await expect(button('Offer draw')).toBeDisabled();

  await button('Resign').click();
  await expect(status).toHaveText('Resign this game?');
  await button('Keep playing').click();
  await button('Resign').click();
  await button('Yes, resign').click();
  await expect(page.getByText('Bot won')).toBeVisible();
  await expect(status).toHaveText('You resigned.');
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(at('h3')).toHaveAccessibleName('h3, red cannon');
  expect(errors).toEqual([]);
});

test('explains the pieces of Chinese chess @phone', async ({ page }) => {
  const { game, button, at, fits, errors } = await open(page);
  await button('Pieces').click();
  await expect(game.getByRole('heading', { name: 'How pieces move' })).toBeVisible();
  await expect(game.locator('.x-guide li')).toHaveCount(7);
  await fits();
  await button('Characters').click();
  await button('Back to board').click();
  await expect(game.locator('.x-guide')).toHaveCount(0);
  await expect(at('e1')).toHaveText('帥');
  await at('a4').click();
  await expect(at('a5')).toHaveAccessibleName('a5, move here');
  expect(errors).toEqual([]);
});

test('plays Chinese chess as black @phone', async ({ page }) => {
  const { game, status, at, errors } = await open(page);
  await reconfigure(page, 'First player plays', 'black');
  await expect(corner(game)).toHaveAccessibleName(/^i1,/);
  await expect(status).toHaveText(TURN);
  await at('a7').click();
  await expect(at('a6')).toHaveAccessibleName('a6, move here');
  expect(errors).toEqual([]);
});

test('finishes Chinese chess on one device with the keyboard', async ({ page }) => {
  const { game, status, button, at, play, together, errors } = await open(page);
  await together();
  await button('Pieces').click();
  await page.keyboard.press('Escape');
  await expect(game.locator('.x-guide')).toHaveCount(0);

  await at('b3').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(at('b3')).not.toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(at('b5')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText("Player 2's turn. Pick a piece.");
  await play('a7-a6 b5-c5 f10-e9 c5-c10');
  await expect(page.getByText('Player 1 won')).toBeVisible();
  await expect(status).toHaveText('Checkmate.');
  await expect(at('e10')).toHaveAccessibleName('e10, black general, in check');
  expect(errors).toEqual([]);
});

test('captures and agrees a draw in Chinese chess @phone', async ({ page }) => {
  const { game, status, button, fits, play, together, errors } = await open(page);
  await together();
  await play('b3-b10');
  await expect(game.getByRole('img', { name: 'Red, ahead by 4' })).toBeVisible();
  await button('Offer draw').click();
  await expect(status).toHaveText('Player 2 offers a draw. Player 1, accept?');
  await fits();
  await button('Accept draw').click();
  await expect(page.getByText("It's a draw")).toBeVisible();
  await expect(status).toHaveText('Both players agreed to a draw.');
  expect(errors).toEqual([]);
});

test('plays Chinese chess at an online table', async ({ page, browser, baseURL }) => {
  const { ada, host, away, close } = await seatTwo(page, browser, baseURL!, 'chinese-chess');
  await expect(host.getByRole('status')).toHaveText(TURN);
  await expect(away.getByRole('status')).toHaveText(`${ada} is playing…`);
  // Each player sees their own side at the bottom.
  await expect(corner(away)).toHaveAccessibleName(/^i1,/);

  await point(host, 'h3').click();
  await point(host, 'e3').click();
  await expect(point(away, 'e3')).toHaveAccessibleName('e3, red cannon');
  await press(away, 'Offer draw').click();
  await expect(away.getByRole('status')).toHaveText(`Draw offered. Waiting for ${ada}…`);
  await press(host, 'Accept draw').click();
  await expect(away.getByRole('status')).toHaveText('Both players agreed to a draw.');
  await close();
});
