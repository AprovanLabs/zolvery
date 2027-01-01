import { expect, type Page, test } from '@playwright/test';

const board = (page: Page) => {
  const widget = page.locator('section.widget');
  return {
    widget,
    status: widget.getByRole('status'),
    sq: (name: string) => widget.getByRole('button', { name: new RegExp(`^${name}(,|$)`) }),
  };
};

test('plays chess in a widget @phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/widget/chess');
  const { widget, status, sq } = board(page);
  await expect(status).toHaveText('Your turn');
  await expect(widget.locator('.widget-cells button')).toHaveCount(64);
  expect(
    await widget.locator('.widget-board img').evaluate((i: HTMLImageElement) => i.naturalWidth),
  ).toBeGreaterThan(0);

  await sq('e2').click();
  await expect(status).toHaveText('Choose where to move');
  // Tapping elsewhere puts the piece down.
  await sq('a5').click({ force: true });
  await expect(status).toHaveText('Your turn');

  await sq('e2').click();
  await expect(status).toHaveText('Choose where to move');
  await sq('e4').click();
  await expect(sq('e4')).toHaveAccessibleName('e4, white pawn');
  await expect(status).toHaveText('Your turn');

  await page.reload();
  await expect(sq('e4')).toHaveAccessibleName('e4, white pawn');

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await widget.getByRole('button', { name: 'New game' }).click();
  await expect(sq('e2')).toHaveAccessibleName('e2, white pawn');
  expect(errors).toEqual([]);
});

test('finishes a game and switches to another', async ({ page }) => {
  await page.goto('/widget/tic-tac-toe');
  const { widget, status } = board(page);
  const again = widget.getByRole('button', { name: 'Play again' });
  const open = widget.locator('.widget-cells button:not([aria-disabled])');
  await expect(status).toHaveText('Your turn');
  for (let i = 0; i < 5 && !(await again.isVisible()); i++) {
    const left = await open.count();
    await open.first().click();
    await expect
      .poll(async () => (await again.isVisible()) || ((await open.count()) || left) < left)
      .toBe(true);
  }
  await again.click();
  await expect(open).toHaveCount(9);

  await page.getByRole('group', { name: 'Game' }).getByRole('button', { name: 'Reversi' }).click();
  await expect(page).toHaveURL(/\/widget\/reversi$/);
  await expect(widget.locator('.widget-cells button')).toHaveCount(64);
  await status.click();
  await expect(page).toHaveURL(/\/play\/reversi/);
});

test('explains a missing widget and a failed tap', async ({ page }) => {
  await page.goto('/widget/no-such-game');
  await expect(page.getByText('No widget for this game')).toBeVisible();

  let fail = true;
  await page.route('**/api/widgets/chess', (route) =>
    fail ? route.fulfill({ status: 503, json: { error: 'Busy for a moment' } }) : route.fallback(),
  );
  await page.goto('/widget/chess');
  await expect(page.getByText("That didn't load")).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  const { status, sq } = board(page);
  await expect(status).toHaveText('Your turn');
  fail = true;
  await sq('e2').click();
  await expect(status).toContainText('Busy for a moment');
  fail = false;
  await sq('e2').click();
  await expect(status).toHaveText('Choose where to move');
});
