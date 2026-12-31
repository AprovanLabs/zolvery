import { expect, type Locator, type Page, test } from '@playwright/test';
import { toSetup } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/naval-battle?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const fits = async () =>
    expect(
      await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  const fleet = game.getByRole('group', { name: 'Your fleet' });
  const button = (name: string) => game.getByRole('button', { name, exact: true });
  return { game, fleet, button, fits, status: game.getByRole('status'), errors };
}

/** The cells a ship covers. */
const cellsOf = (fleet: Locator, ship: string) =>
  fleet
    .locator(`[aria-label$=", ${ship}"]`)
    .evaluateAll((els) => els.map((el) => Number(el.getAttribute('data-cell'))));

test('places a fleet and trades shots in Naval Battle @phone', async ({ page }) => {
  const { game, fleet, button, fits, status, errors } = await open(page);
  await fits();
  await expect(button('Turn')).toBeDisabled();
  await button('Shuffle').click();

  const cutter = fleet.getByRole('button', { name: /Cutter/ }).first();
  await cutter.click();
  await expect(cutter).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toHaveText('Choose a new spot for the Cutter.');
  const before = await cellsOf(fleet, 'Cutter');
  await button('Turn').click();
  const turned = await cellsOf(fleet, 'Cutter');
  expect(turned[1] - turned[0]).not.toBe(before[1] - before[0]);

  await fleet
    .getByRole('button', { name: /open water/ })
    .last()
    .click();
  expect(await cellsOf(fleet, 'Cutter')).not.toEqual(turned);
  const placed = await cellsOf(fleet, 'Cutter');

  await button('Ready').click();
  const sea = game.getByRole('group', { name: 'Enemy waters' });
  await expect(status).toHaveText('Your shot. Pick a target.');
  await fits();
  expect(await cellsOf(fleet, 'Cutter')).toEqual(placed);
  await expect(sea.getByRole('button', { name: /open water/ })).toHaveCount(100);
  await expect(game.getByRole('list', { name: 'Enemy ships' }).getByRole('listitem')).toHaveCount(
    5,
  );

  const target = sea.locator('[data-cell="44"]');
  await target.click();
  await expect(target).toHaveAccessibleName(/^e6, (hit|miss)$/);
  await expect(target).toBeDisabled();
  await expect(fleet.locator('.n-peg')).toHaveCount(1);
  await expect(status).toHaveText(/^Bot (missed|hit a ship) at [a-j]\d+\. Your shot\.$/);

  await toSetup(page);
  await expect(page.getByRole('combobox', { name: 'Difficulty' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Opponent' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('arranges and fires with the keyboard and by dragging in Naval Battle', async ({ page }) => {
  const { game, fleet, button, status, errors } = await open(page);
  const before = await cellsOf(fleet, 'Cutter');
  const from = (await fleet.locator(`[data-cell="${before[0]}"]`).boundingBox())!;
  const to = (await fleet
    .getByRole('button', { name: /open water/ })
    .last()
    .boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  const moved = await cellsOf(fleet, 'Cutter');
  expect(moved).not.toEqual(before);

  await fleet.locator(`[data-cell="${moved[0]}"]`).focus();
  await page.keyboard.press('r');
  const turned = await cellsOf(fleet, 'Cutter');
  expect(turned[1] - turned[0]).not.toBe(moved[1] - moved[0]);
  await page.keyboard.press('Escape');
  await expect(button('Turn')).toBeDisabled();

  await button('Ready').press('Enter');
  await expect(status).toHaveText('Your shot. Pick a target.');
  const sea = game.getByRole('group', { name: 'Enemy waters' });
  await sea.locator('[data-cell="0"]').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(sea.locator('[data-cell="1"]')).toHaveAccessibleName(/^b10, (hit|miss)$/);
  expect(errors).toEqual([]);
});
