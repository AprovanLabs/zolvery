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
  const lock = game.getByRole('button', {
    name: /Put the slices in|Pour it all in|Combine the dots|Lay the/,
  });
  const next = game.getByRole('button', { name: 'Next round' });
  // A spot on each picture where the player's piece is sized.
  const spots: Record<string, [number, number]> = {
    pie: [0.6, 0.7],
    tank: [0.67, 0.7],
    bridge: [0.5, 0.73],
    trail: [0.5, 0.86],
  };
  const finish = async () => {
    for (let i = 0; i < 4; i++) {
      await expect(lock).toBeDisabled();
      await expect(game.locator('.z-heading > p')).toContainText(/your/i);
      await expect(game.getByText(/4 points if off by/)).toBeVisible();
      const spot = spots[(await canvas.getAttribute('data-task'))!];
      if (spot) {
        const box = (await canvas.boundingBox())!;
        await canvas.click({ position: { x: box.width * spot[0], y: box.height * spot[1] } });
        await expect(lock).toBeEnabled();
      } else {
        await game.getByRole('slider').fill('40');
      }
      await game.getByRole('button', { name: 'More', exact: true }).click();
      if (i === 0) {
        await game.getByRole('button', { name: 'More room' }).click();
        await game
          .getByRole('group', { name: 'Room for error this round' })
          .getByRole('button')
          .nth(1)
          .click();
        await expect(game.getByRole('button', { name: '−1 point', exact: true })).toBeVisible();
      }
      await lock.click();
      await expect(game.getByRole('status')).toContainText(/\+\d/);
      if (i < 3) await next.click();
    }
    await expect(page.getByText(/\d+ of 20/)).toBeVisible();
  };
  return { game, canvas, lock, next, finish, errors };
}

test('judges four rounds in Keen Eye @phone', async ({ page }) => {
  const g = await open(page);
  await expect(page).toHaveTitle(/Keen Eye/);
  await g.finish();
  const first = g.game.locator('.j-back button').first();
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(g.game.getByText('Round 1 of 4')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('plays Keen Eye by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.game.getByRole('slider').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(g.next).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(g.lock).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('ranks a daily Keen Eye', async ({ page }) => {
  await signIn(page.request, unique('jbe'));
  const g = await open(page, 'daily');
  await g.finish();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*best fits/ })).toBeVisible();
});
