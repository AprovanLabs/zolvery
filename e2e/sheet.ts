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

async function drag(page: Page, a: Locator, b: Locator) {
  // The mouse can't reach cells outside the window.
  await a.locator('..').scrollIntoViewIfNeeded();
  const middle = async (l: Locator) => {
    const box = (await l.boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  await page.mouse.move(...(await middle(a)));
  await page.mouse.down();
  await page.mouse.move(...(await middle(b)), { steps: 6 });
  await page.mouse.up();
}

export const ranked = (page: Page) =>
  expect(page.getByRole('link', { name: /#\d+ of \d+.*Fastest solve/ })).toBeVisible();
