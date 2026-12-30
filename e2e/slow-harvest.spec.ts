import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/slow-harvest?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const field = game.getByRole('group', { name: 'Field' });
  const reach = field.getByRole('button', { name: /in reach/ });
  await expect(reach.first()).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const used = game.getByRole('listitem', { name: /^Move \d: \d+$/ });
  const bank = game.getByRole('button', { name: /^Bank \d+$/ });
  const finish = async () => {
    for (let n = await used.count(); !(await bank.isVisible()); n++) {
      await reach.last().click();
      await expect(used).toHaveCount(n + 1);
    }
  };
  return { game, field, reach, used, bank, finish, errors, status: game.getByRole('status') };
}

test('picks, undoes, and banks in Slow Harvest @phone', async ({ page }) => {
  const { game, field, reach, used, bank, finish, errors, status } = await open(page);
  const undo = game.getByRole('button', { name: 'Undo' });
  await expect(status).toContainText('Crops you pass double');
  await expect(undo).toBeDisabled();
  await expect(bank).toHaveCount(0);

  // Crops off the line can't be picked.
  await field.locator('.s-far').first().click({ force: true });
  await expect(used).toHaveCount(0);

  const value = (await reach.first().getAttribute('aria-label'))!.match(/\d+/)![0];
  await reach.first().click();
  await expect(game.getByRole('img', { name: `Score ${value}` })).toBeVisible();
  await expect(status).toContainText(`Picked ${value}. 7 moves left.`);
  await undo.click();
  await expect(game.getByRole('img', { name: 'Score 0' })).toBeVisible();

  await finish();
  await expect(status).toContainText(/bank this/i);
  await game.getByRole('button', { name: 'Start over' }).click();
  await expect(used).toHaveCount(0);
  await finish();
  const score = (await bank.textContent())!.match(/\d+/)![0];
  await bank.click();
  await expect(page.getByText(`Harvested ${score} points`)).toBeVisible();
  await expect(status).toContainText('par');
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(used).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('plays Slow Harvest by keyboard', async ({ page }) => {
  const { reach, used, errors, status } = await open(page);
  await reach.first().focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(reach.first()).toBeFocused();
  await expect(status).toContainText('Pick');
  await page.keyboard.press('Enter');
  await expect(used).toHaveCount(1);
  await page.keyboard.press('Backspace');
  await expect(used).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('ranks a daily Slow Harvest', async ({ page }) => {
  await signIn(page.request, unique('sh'));
  const { bank, finish, status } = await open(page, 'daily');
  await expect(status).toContainText("Today's field");
  await finish();
  await bank.click();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's harvest/ })).toBeVisible();
});
