import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/gomoku?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const point = (game: FrameLocator, name: string) =>
  game.getByRole('button', { name: new RegExp(`^${name},`) });
const stones = (game: FrameLocator) => game.getByRole('button', { name: /stone/ });

test('plays Gomoku against the bot @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toContainText(/Choose a color|Your turn/, { timeout: 10_000 });
  if ((await status.textContent())?.includes('Choose'))
    await game.getByRole('button', { name: 'Play white' }).click();
  await expect(status).toContainText('Your turn.');
  const before = await stones(game).count();
  if (isMobile) {
    await point(game, 'b2').tap();
    await expect(status).toHaveText('Tap again to place.');
    await point(game, 'b3').tap();
    await expect(status).toHaveText('Tap again to place.');
    await game.getByRole('button', { name: 'Place', exact: true }).tap();
  } else await point(game, 'b3').click();
  await expect(stones(game)).toHaveCount(before + 2, { timeout: 10_000 });
  await expect(game.getByRole('button', { name: /last move/ })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('finishes a game of Gomoku between two people', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await reconfigure(page, 'Opening', 'free');
  await expect(status).toContainText(/Player [12]'s turn\. Make five in a row with black/);
  await point(game, 'c3').focus();
  await page.keyboard.press('Enter');
  await expect(point(game, 'c3')).toHaveAccessibleName(/black stone/);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(point(game, 'c4')).toHaveAccessibleName(/white stone/);
  // A press made while the last move is on its way is dropped.
  for (const c of 'def')
    for (const at of [`${c}3`, `${c}5`]) {
      await point(game, at).click();
      await expect(point(game, at)).toHaveAccessibleName(/stone/);
    }
  await point(game, 'g3').click();
  await expect(status).toContainText(/made five in a row/);
  await expect(game.getByRole('button', { name: /winning line/ })).toHaveCount(5);
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(stones(game)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('plays Gomoku at an online table', async ({ page, browser, baseURL }) => {
  const t = await seatTwo(page, browser, baseURL!, 'gomoku');
  await expect(t.host.getByRole('status')).toContainText(/Choose a color|Choosing a color/);
  const hostPicks = (await t.host.getByRole('status').textContent())?.includes('Choose');
  const [one, two] = hostPicks ? [t.host, t.away] : [t.away, t.host];
  await one.getByRole('button', { name: 'Play black' }).click();
  await expect(two.getByRole('status')).toContainText('with white');
  await point(two, 'b2').click();
  await expect(point(one, 'b2')).toHaveAccessibleName(/white stone/);
  await expect(one.getByRole('status')).toContainText('with black');
  await t.close();
});
