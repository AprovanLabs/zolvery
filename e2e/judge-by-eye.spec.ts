import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/judge-by-eye?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const canvas = game.locator('.j-canvas');
  await expect(canvas).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const lock = game.getByRole('button', { name: 'Put it together' });
  const next = game.getByRole('button', { name: 'Next round' });
  const finish = async () => {
    for (let i = 0; i < 4; i++) {
      await expect(lock).toBeDisabled();
      if ((await canvas.getAttribute('data-task')) === 'flock') {
        await game.getByRole('slider').fill('40');
      } else {
        const box = (await canvas.boundingBox())!;
        await canvas.click({ position: { x: box.width * 0.62, y: box.height * 0.6 } });
      }
      await game.getByRole('button', { name: 'More' }).click();
      if (i === 0) {
        await game
          .getByRole('group', { name: 'Leeway for this round' })
          .getByRole('button')
          .nth(1)
          .click();
        await expect(game.getByRole('status')).toContainText('Wider leeway');
      }
      await lock.click();
      await expect(game.getByRole('status')).toContainText(/\+\d/);
      if (i < 3) await next.click();
    }
    await expect(page.getByText(/\d+ of 20/)).toBeVisible();
  };
  return { game, canvas, lock, next, finish, errors };
}

test('judges four rounds in Judge by Eye @phone', async ({ page }) => {
  const g = await open(page);
  await g.finish();
  const first = g.game.locator('.j-back button').first();
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(g.game.getByText('1/4')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('plays Judge by Eye by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.game.getByRole('slider').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(g.next).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(g.lock).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('ranks a daily Judge by Eye', async ({ page }) => {
  await signIn(page.request, unique('jbe'));
  const g = await open(page, 'daily');
  await g.finish();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*best fits/ })).toBeVisible();
});
