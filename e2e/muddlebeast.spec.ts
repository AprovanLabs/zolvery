import { expect, type Page, test } from '@playwright/test';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'warning' && /scene/i.test(m.text())) errors.push(m.text());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/muddlebeast?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.getByRole('img', { name: 'Your creature' })).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return {
    game,
    errors,
    parts: game.locator('.m-part'),
    meter: game.getByRole('img', { name: /points spent/ }),
    button: (name: string) => game.getByRole('button', { name, exact: true }),
  };
}

test('builds and names a Muddlebeast @phone', async ({ page }) => {
  const { game, errors, parts, meter, button } = await open(page);
  const before = await meter.getAttribute('aria-label');
  expect(before).toMatch(/\d of 8 points spent, \d left/);
  await expect(button('Undo')).toBeDisabled();

  const other = game.locator('.m-part[aria-pressed="false"]').first();
  const label = (await other.getAttribute('aria-label'))!;
  await other.click();
  await expect(game.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true');
  await expect(game.getByRole('status')).toContainText('It ');
  await button('Undo').click();
  await expect(game.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'false');
  await expect(meter).toHaveAttribute('aria-label', before!);

  await button('Extras').click();
  await expect(parts).toHaveCount(8);
  await parts.first().click();
  await expect(parts.first()).toHaveAttribute('aria-pressed', 'true');
  await parts.first().click();
  await expect(parts.first()).toHaveAttribute('aria-pressed', 'false');

  await button('Mix up').click();
  await button('Name it').click();
  const first = game.getByRole('group', { name: 'First word' }).getByRole('button').nth(1);
  const second = game.getByRole('group', { name: 'Second word' }).getByRole('button').nth(2);
  await first.click();
  await second.click();
  const name = `${await first.textContent()} ${await second.textContent()}`;
  await button('Back').click();
  await button('Name it').click();
  await button('Finish').click();

  await expect(game.locator('.m-card')).toContainText(name);
  await expect(page.getByText('Practice creature finished')).toBeVisible();
  await button('See examples').click();
  await expect(game.locator('.m-card')).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('builds a Muddlebeast by keyboard', async ({ page }) => {
  const { game, errors, parts, button } = await open(page);
  await button('Legs').focus();
  await page.keyboard.press('Enter');
  await expect(button('Legs')).toHaveAttribute('aria-pressed', 'true');
  const label = (await parts.first().getAttribute('aria-label'))!;
  await parts.first().focus();
  await page.keyboard.press('Space');
  await expect(game.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true');
  await button('Name it').focus();
  await page.keyboard.press('Enter');
  await expect(
    game.getByRole('group', { name: 'First word' }).locator('[aria-pressed="true"]'),
  ).toBeFocused();
  await button('Finish').focus();
  await page.keyboard.press('Enter');
  await expect(game.locator('.m-card')).toBeVisible();
  expect(errors).toEqual([]);
});

test('keeps the buttons in place and in reach on a short phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const { game, button } = await open(page);
  const top = async (name = 'Name it') => Math.round((await button(name).boundingBox())!.y);
  // Wait for the layout to learn how tall the screen is.
  let first = -1;
  await expect
    .poll(
      async () => {
        const box = (await button('Name it').boundingBox())!;
        const settled = first === Math.round(box.y) && box.y + box.height <= 640;
        first = Math.round(box.y);
        return settled;
      },
      { intervals: [400] },
    )
    .toBe(true);
  for (const tab of ['Legs', 'Extras', 'Eyes']) {
    await button(tab).click();
    await game.locator('.m-part').last().click();
    expect(await top()).toBe(first);
  }
  await button('Mix up').click();
  await button('Name it').click();
  await expect(button('Finish')).toBeVisible();
  expect(await top('Finish')).toBe(first);
});
