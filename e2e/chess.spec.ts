import { expect, type Page, test } from '@playwright/test';
import { openPanel, signIn, unique } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/chess?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  const button = (name: string) => game.getByRole('button', { name, exact: true });
  const sq = (name: string) => game.getByRole('button', { name: new RegExp(`^${name}(,|$)`) });
  const fits = async () =>
    expect(
      await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  const setup = async (label: string, value: string) => {
    await openPanel(page);
    await page.getByLabel(label).selectOption(value);
  };
  const play = async (line: string) => {
    for (const m of line.split(' ')) {
      await sq(m.slice(0, 2)).click();
      await sq(m.slice(2, 4)).click();
      await expect(sq(m.slice(0, 2))).toHaveAccessibleName(m.slice(0, 2));
    }
  };
  const together = async () => {
    await setup('Opponent', 'person');
    await expect(status).toHaveText("Player 1's turn (White).");
  };
  await fits();
  return { game, status, button, sq, fits, setup, play, together, errors };
}

test('plays chess against a bot @phone', async ({ page }) => {
  const { game, status, button, sq, play, errors } = await open(page);
  await expect(status).toHaveText('Your turn. Pick a piece.');
  await expect(sq('e7')).toBeDisabled();

  await sq('g1').click();
  await expect(sq('g1')).toHaveAttribute('aria-pressed', 'true');
  await expect(game.locator('[data-mark="dot"]')).toHaveCount(2);
  await sq('g1').click();
  await expect(game.locator('[data-mark]')).toHaveCount(0);

  await play('e2e4');
  await expect(sq('e4')).toHaveAccessibleName('e4, white pawn');
  await expect(status).toHaveText('Your turn. Pick a piece.');
  await expect(game.locator('.c-last')).toHaveCount(2);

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
  await expect(sq('e2')).toHaveAccessibleName('e2, white pawn');
  expect(errors).toEqual([]);
});

test('plays chess as black @phone', async ({ page }) => {
  const { game, status, sq, errors, setup } = await open(page);
  await setup('First player plays', 'black');
  await expect(
    game.getByRole('group', { name: 'Chessboard' }).getByRole('button').first(),
  ).toHaveAccessibleName(/^h1/);
  await expect(status).toHaveText('Your turn. Pick a piece.');
  await sq('e7').click();
  await expect(sq('e5')).toHaveAccessibleName('e5, move here');
  expect(errors).toEqual([]);
});

test('finishes chess on one device with the keyboard', async ({ page }) => {
  const { status, sq, together, errors } = await open(page);
  await together();
  const press = async (name: string) => {
    await expect(sq(name)).toBeEnabled();
    await sq(name).focus();
    await page.keyboard.press('Enter');
  };
  await press('f2');
  await page.keyboard.press('Escape');
  await expect(sq('f2')).not.toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await expect(sq('f3')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText("Player 2's turn (Black).");
  for (const name of ['e7', 'e5', 'g2', 'g4', 'd8', 'h4']) await press(name);
  await expect(page.getByText('Player 2 won')).toBeVisible();
  await expect(status).toHaveText('Checkmate. Black wins.');
  await expect(sq('e1')).toHaveAccessibleName('e1, white king, in check');
  expect(errors).toEqual([]);
});

test('promotes a pawn and agrees a draw in chess @phone', async ({ page }) => {
  const { game, status, button, sq, fits, play, together, errors } = await open(page);
  await together();
  await play('a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 b8c6');
  await expect(game.getByRole('img', { name: 'White, ahead by 5' })).toBeVisible();
  await sq('b7').click();
  await expect(sq('a8')).toHaveAttribute('data-mark', 'ring');
  await sq('a8').click();
  const picker = game.getByRole('dialog', { name: 'Promote pawn' });
  await expect(picker).toBeVisible();
  await expect(button('Promote to queen')).toBeFocused();
  await fits();
  await button('Cancel').click();
  await expect(picker).toHaveCount(0);
  await sq('b7').click();
  await sq('a8').click();
  await button('Promote to knight').click();
  await expect(sq('a8')).toHaveAccessibleName('a8, white knight');

  await button('Offer draw').click();
  await expect(status).toHaveText('Player 2 offers a draw. Player 1, accept?');
  await fits();
  await button('Accept draw').click();
  await expect(page.getByText("It's a draw")).toBeVisible();
  await expect(status).toHaveText('Both players agreed to a draw.');
  expect(errors).toEqual([]);
});

test('claims a draw by repetition in chess', async ({ page }) => {
  const { status, button, play, together, errors } = await open(page);
  await together();
  await play('g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8');
  await expect(status).toContainText('Threefold repetition');
  await button('Claim draw').click();
  await expect(page.getByText("It's a draw")).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays chess at an online table', async ({ page, browser, baseURL }) => {
  const ada = unique('ada');
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, ada);
  await signIn(guest.request, unique('bo'));
  await page.goto('/play/chess?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();

  const side = (p: Page) => {
    const game = p.frameLocator('iframe');
    return {
      game,
      status: game.getByRole('status'),
      button: (name: string) => game.getByRole('button', { name, exact: true }),
      sq: (name: string) => game.getByRole('button', { name: new RegExp(`^${name}(,|$)`) }),
    };
  };
  const white = side(page);
  const black = side(guest);
  await expect(white.status).toHaveText('Your turn. Pick a piece.');
  await expect(black.status).toHaveText(`${ada} is playing…`);
  // Each player sees their own side at the bottom.
  await expect(
    black.game.getByRole('group', { name: 'Chessboard' }).getByRole('button').first(),
  ).toHaveAccessibleName(/^h1/);

  await white.sq('e2').click();
  await white.sq('e4').click();
  await expect(black.sq('e4')).toHaveAccessibleName('e4, white pawn');
  await black.button('Offer draw').click();
  await expect(black.status).toHaveText(`Draw offered. Waiting for ${ada}…`);
  await white.button('Accept draw').click();
  await expect(black.status).toHaveText('Both players agreed to a draw.');
  await other.close();
});
