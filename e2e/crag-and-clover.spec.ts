import { expect, type FrameLocator, type Locator, test } from '@playwright/test';
import { fits, reconfigure, seatTwo } from './people';

const map = (game: FrameLocator) => game.getByRole('group', { name: 'Map' });
const open = (game: FrameLocator) => map(game).getByRole('button', { name: /, claim/ });
const mine = (game: FrameLocator) => map(game).getByRole('button', { name: /, Your/ });
const status = (game: FrameLocator) => game.getByRole('status');
const FIRST = 'Claim land within two steps. Numbers are points.';

// Cells overlap on the map, so a press goes to the middle of the territory.
const press = (cell: Locator) => cell.click({ force: true });

/** Pins the first open territory, so a second press finds the same one. */
async function first(game: FrameLocator) {
  await expect(open(game).first()).toBeVisible({ timeout: 20_000 });
  const id = await open(game).first().getAttribute('data-cell');
  return map(game).locator(`[data-cell="${id}"]`);
}

test('previews and claims land in Crag and Clover @phone', async ({ page, isMobile }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/crag-and-clover?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const cell = await first(game);
  expect(await fits(page)).toBe(true);
  await expect(status(game)).toContainText(FIRST);
  await expect(map(game).getByRole('button')).toHaveCount(28);
  await expect(map(game).getByRole('button', { name: /, crag, 1 point,/ })).toHaveCount(8);
  await expect(mine(game)).toHaveCount(1);
  const before = await map(game).boundingBox();

  if (isMobile) {
    await cell.tap({ force: true });
    await expect(status(game)).toContainText('Tap again.');
    await expect(mine(game)).toHaveCount(1);
    await cell.tap({ force: true });
  } else {
    await cell.hover({ force: true });
    await expect(status(game)).toHaveText(/(Meadow|Hill|Crag), \d points?\.|Take \d/);
    await press(cell);
  }
  await expect(game.getByText('10 turns left')).toHaveCount(2, { timeout: 20_000 });
  await expect(open(game).first()).toBeVisible();
  expect(await map(game).boundingBox()).toEqual(before);
  expect(errors).toEqual([]);
});

test('plays Crag and Clover to the end on one device', async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/crag-and-clover?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await reconfigure(page, 'Opponent', 'person');
  const cell = await first(game);
  await cell.focus();
  await page.keyboard.press('Enter');
  await expect(map(game).getByRole('button', { name: /, Player 1's/ })).not.toHaveCount(1);

  for (let k = 1; k < 22; k++) {
    const now = await first(game);
    await press(now);
    await expect(now).not.toHaveAttribute('aria-label', /, free/);
    if (await game.getByText('0 turns left', { exact: true }).nth(1).isVisible()) break;
  }
  await expect(status(game)).toHaveText(/\d+ to \d+\./);
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
});

test('turns the map around for the second player online', async ({ page, browser, baseURL }) => {
  const t = await seatTwo(page, browser, baseURL!, 'crag-and-clover');
  const cell = await first(t.host);
  await expect(status(t.away)).toHaveText('Waiting…');
  await expect(open(t.away)).toHaveCount(0);
  const id = await mine(t.host).getAttribute('data-cell');
  const across = async (g: FrameLocator) => {
    const m = (await map(g).boundingBox())!;
    const c = (await map(g).locator(`[data-cell="${id}"]`).boundingBox())!;
    return (c.x + c.width / 2 - m.x) / m.width;
  };
  expect((await across(t.host)) + (await across(t.away))).toBeCloseTo(1, 1);
  await press(cell);
  await press(await first(t.away));
  await expect(t.host.getByText('10 turns left')).toHaveCount(2);
  await t.close();
});
