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
    drag: (from: number, to: number) => drag(page, cells.nth(from), cells.nth(to)),
  };
}

/** Drags with a finger on touch screens and with the mouse elsewhere. */
async function drag(page: Page, a: Locator, b: Locator) {
  // The mouse can't reach cells outside the window.
  await a.locator('..').scrollIntoViewIfNeeded();
  const middle = async (l: Locator) => {
    const box = (await l.boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  const [x0, y0] = await middle(a);
  const [x1, y1] = await middle(b);
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: x0, y: y0 }],
    });
    for (let k = 1; k <= 6; k++) {
      const point = { x: x0 + ((x1 - x0) * k) / 6, y: y0 + ((y1 - y0) * k) / 6 };
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    return;
  }
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x1, y1, { steps: 6 });
  await page.mouse.up();
}

export const ranked = (page: Page) =>
  expect(page.getByRole('link', { name: /#\d+ of \d+.*Fastest solve/ })).toBeVisible();
