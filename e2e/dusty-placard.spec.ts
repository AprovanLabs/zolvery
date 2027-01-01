import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

const LABEL = 'Ceremonial throne for a very small and grumpy monarch';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/dusty-placard?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const field = game.getByRole('textbox', { name: 'Your label' });
  await expect(field).toBeVisible();
  const name = (await game.getByRole('heading').textContent())!;
  await expect(game.getByRole('img', { name, exact: true })).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return {
    game,
    field,
    name,
    errors,
    status: game.getByRole('status'),
    hang: game.getByRole('button', { name: 'Hang label' }),
  };
}

test('writes a practice label in Dusty Placard @phone', async ({ page }) => {
  const { game, field, name, errors, status, hang } = await open(page);
  await expect(hang).toBeDisabled();
  await expect(status).toContainText('baffled curator');

  await game.getByRole('button', { name: 'Idea' }).click();
  const idea = (await status.textContent())!;
  expect(idea).toMatch(/\?$/);
  await game.getByRole('button', { name: 'Another' }).click();
  await expect(status).not.toHaveText(idea);

  await field.fill('Ancient');
  await expect(status).toHaveText('2 words more to go.');
  await field.fill(`Probably a ${name} of sorts`);
  await expect(status).toContainText('never heard of');
  await field.fill(Array(17).fill('old').join(' '));
  await expect(status).toHaveText('Trim 2 words');
  await expect(hang).toBeDisabled();

  await field.fill(LABEL);
  await expect(game.getByRole('img', { name: '9 of 15 words' })).toBeVisible();
  await hang.click();
  await expect(page.getByText('Practice label hung')).toBeVisible();
  await expect(game.getByText(LABEL)).toBeVisible();

  const others = game.getByRole('region', { name: 'Other labels' }).getByRole('button');
  await expect(others).toHaveCount(3);
  await others.first().click();
  const chosen = game.getByRole('img', { name: /^Your favorite/ });
  await expect(chosen).toBeVisible();
  await expect(others).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('hangs a daily label in Dusty Placard by keyboard', async ({ page }) => {
  await signIn(page.request, unique('dp'));
  const { game, field, errors, status, hang } = await open(page, 'daily');
  await field.fill(LABEL.toLowerCase());
  await expect(status).toContainText('Ready to hang');
  await field.press('Enter');
  await expect(hang).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Label hung')).toBeVisible();
  await expect(game.locator('figure').getByText(LABEL)).toBeVisible();
  await expect(game.getByRole('region', { name: 'Other labels' })).toHaveCount(0);
  expect(errors).toEqual([]);
});
