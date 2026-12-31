import { expect, type Locator, type Page } from '@playwright/test';

/** Opens a game built on `sheetPuzzle` and reads its cells' labels. */
export async function openSheet(page: Page, slug: string, board: string, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/play/${slug}?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const cells = game.getByRole('group', { name: board }).locator('[data-cell]');
  await expect(cells.first()).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const labels = await cells.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!));
  return {
    game,
    cells,
    labels,
    errors,
    status: game.getByRole('status'),
    button: (name: string) => game.getByRole('button', { name, exact: true }),
    drag: (from: number, to: number) => drag(page, [cells.nth(from), cells.nth(to)]),
    /** Drags through several cells in one stroke. */
    trace: (path: readonly number[]) =>
      drag(
        page,
        path.map((i) => cells.nth(i)),
      ),
  };
}

/** Drags with a finger on touch screens and with the mouse elsewhere. */
export async function drag(page: Page, stops: Locator[]) {
  // The mouse can't reach cells outside the window.
  await stops[0].locator('..').scrollIntoViewIfNeeded();
  const points: { x: number; y: number }[] = [];
  for (const l of stops) {
    const box = (await l.boundingBox())!;
    points.push({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  }
  const [start, ...rest] = points;
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    let from = start;
    for (const to of rest) {
      for (let k = 1; k <= 6; k++) {
        const point = {
          x: from.x + ((to.x - from.x) * k) / 6,
          y: from.y + ((to.y - from.y) * k) / 6,
        };
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
      }
      from = to;
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    return;
  }
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (const to of rest) await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

export const ranked = (page: Page) =>
  expect(page.getByRole('link', { name: /#\d+ of \d+.*Fastest solve/ })).toBeVisible();
