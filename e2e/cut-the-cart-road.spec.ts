import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { fits, reconfigure, seatTwo } from './people';

const map = (game: FrameLocator) => game.getByRole('group', { name: 'Map' });
const named = (game: FrameLocator, name: RegExp) => map(game).getByRole('button', { name });
const status = (game: FrameLocator) => game.getByRole('status');
const mode = (game: FrameLocator, name: string) =>
  game.getByRole('group', { name: 'Move' }).getByRole('button', { name });
const FIRST = 'Build to houses. Each pays 1 a turn.';

// Cells overlap on the map, so a press goes to the middle of the territory.
const press = (cell: Locator) => cell.click({ force: true });

/** Pins the first territory matching `name`, so later presses find the same one. */
async function first(game: FrameLocator, name: RegExp) {
  await expect(named(game, name).first()).toBeVisible({ timeout: 20_000 });
  const id = await named(game, name).first().getAttribute('data-cell');
  return map(game).locator(`[data-cell="${id}"]`);
}

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/cut-the-cart-road?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(status(game)).toContainText(FIRST, { timeout: 20_000 });
  return { game, errors };
}

test('builds road and rides in Cut the Cart Road @phone', async ({ page, isMobile }) => {
  const { game, errors } = await open(page);
  expect(await fits(page)).toBe(true);
  await expect(named(game, /, village/)).toHaveCount(6);
  const before = await map(game).boundingBox();

  const site = await first(game, /build here/);
  if (isMobile) {
    await site.tap({ force: true });
    await expect(status(game)).toContainText('Tap again.');
    await site.tap({ force: true });
  } else await press(site);
  await expect(site).toHaveAttribute('aria-label', /Your road/);

  const rider = await first(game, /Your rider, pick up/);
  await expect(mode(game, 'Build road')).toHaveAttribute('aria-pressed', 'true');
  await press(rider);
  await expect(rider).toHaveAttribute('aria-pressed', 'true');
  await expect(mode(game, 'Ride')).toHaveAttribute('aria-pressed', 'true');
  await expect(named(game, /build here/)).toHaveCount(0);
  const goal = await first(game, /ride here/);
  await press(goal);
  await expect(goal).toHaveAttribute('aria-label', /Your rider/);
  await expect(game.getByText(/12 turns left/)).toHaveCount(2, { timeout: 20_000 });
  expect(await map(game).boundingBox()).toEqual(before);
  expect(errors).toEqual([]);
});

test('cuts a rival road and finishes the match', async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { game, errors } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(status(game)).toContainText(FIRST);

  // By keyboard: pick the rider up and put it down.
  const rider = await first(game, /pick up/);
  await rider.focus();
  await page.keyboard.press('Enter');
  await expect(named(game, /ride here/).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(named(game, /build here/).first()).toBeVisible();

  const middle = async (l: Locator) => {
    const b = (await l.boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  /** The matching territory nearest `to`. */
  const nearest = async (name: RegExp, to: number[]) => {
    const all = await named(game, name).evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { id: e.getAttribute('data-cell'), x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }),
    );
    const far = (e: { x: number; y: number }) => Math.hypot(e.x - to[0], e.y - to[1]);
    all.sort((a, b) => far(a) - far(b));
    return all.length ? map(game).locator(`[data-cell="${all[0].id}"]`) : null;
  };
  const box = (await page.locator('iframe').boundingBox())!;
  const inside = async (l: Locator) => {
    const [x, y] = await middle(l);
    return [x - box.x, y - box.y];
  };
  const homes = [
    await inside(named(game, /Player 1's home/)),
    await inside(named(game, /Player 2's home/)),
  ];

  let cut = false;
  for (let k = 0; k < 28; k++) {
    const seat = k % 2;
    await expect(mode(game, 'Ride')).toBeEnabled();
    let goal: Locator | null = null;
    if (seat === 0 && k >= 4 && !cut) {
      await mode(game, 'Ride').click();
      await expect(mode(game, 'Ride')).toHaveAttribute('aria-pressed', 'true');
      const prey = named(game, /, cut \d/);
      if (await prey.count()) {
        goal = await first(game, /, cut \d/);
        await goal.hover({ force: true });
        await expect(status(game)).toContainText(/Cut \d+/);
        await press(goal);
        await expect(goal).not.toHaveAttribute('aria-label', /Player 2's road/);
        await expect(status(game)).toContainText(/Player 1 cut \d+ territor/);
        cut = true;
        continue;
      }
      goal = await nearest(/ride here/, homes[1]);
      if (!goal) await mode(game, 'Build road').click();
    }
    goal ??= await nearest(/build here/, homes[1 - seat]);
    if (!goal) {
      await mode(game, 'Ride').click();
      goal = await first(game, /ride here|, cut \d/);
    }
    await press(goal);
    if (k < 27)
      await expect(
        named(game, new RegExp(`Player ${2 - seat}'s rider, (build here|pick up|put down)`)),
      ).toHaveCount(1);
  }
  expect(cut).toBe(true);
  await expect(status(game)).toHaveText(/\d+ to \d+\./);
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Cut the Cart Road at an online table', async ({ page, browser, baseURL }) => {
  const t = await seatTwo(page, browser, baseURL!, 'cut-the-cart-road');
  const site = await first(t.host, /build here/);
  await expect(status(t.away)).toHaveText('Waiting…');
  await press(site);
  await press(await first(t.away, /build here/));
  await expect(t.host.getByText(/13 turns left/)).toHaveCount(2);
  await t.close();
});
