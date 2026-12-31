import { expect, test } from '@playwright/test';
import { fits, signIn, unique } from './people';
import { field, frameOf, press, spot, watchErrors } from './realtime';

test('launches, flips, and pauses in Pinball @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.goto('/play/pinball?mode=local');
  const game = frameOf(page);
  const launch = game.getByRole('button', { name: 'Launch ball' });
  await expect(launch).toBeVisible();
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await expect(game.locator('[data-target]')).toHaveCount(5);
  await expect(game.locator('[data-prize]')).toHaveCount(1);
  await expect(game.locator('[data-bumper]')).toHaveCount(3);
  expect(await fits(page)).toBe(true);
  await expect(field(page)).toBeInViewport({ ratio: 0.95 });

  if (isMobile) await launch.tap();
  else {
    await expect(page.locator('iframe')).toBeFocused();
    await page.keyboard.press('Space');
  }
  await expect(game.locator('[data-ball]')).toHaveAttribute('data-mode', 'live');

  const left = game.locator('[data-flipper="0"]');
  const right = game.locator('[data-flipper="1"]');
  const hold = await press(page, await spot(page, 0.2, 0.85));
  await expect(left).toHaveAttribute('data-up', 'true');
  await expect(right).not.toHaveAttribute('data-up');
  await hold.up();
  await expect(left).not.toHaveAttribute('data-up');

  const other = await press(page, await spot(page, 0.8, 0.85));
  await expect(right).toHaveAttribute('data-up', 'true');
  await other.up();
  await expect(right).not.toHaveAttribute('data-up');

  if (!isMobile) {
    await page.keyboard.down('ArrowLeft');
    await page.keyboard.down('ArrowRight');
    await expect(game.locator('[data-flipper][data-up]')).toHaveCount(2);
    await page.keyboard.up('ArrowLeft');
    await page.keyboard.up('ArrowRight');
    await expect(game.locator('[data-flipper][data-up]')).toHaveCount(0);
  }

  await game.locator('body').evaluate(() => dispatchEvent(new Event('blur')));
  const resume = game.getByRole('button', { name: 'Resume' });
  await resume.click();
  await expect(resume).toBeHidden();
  expect(errors).toEqual([]);
});

test('offers three tries at the daily Pinball table', async ({ page }) => {
  await signIn(page.request, unique('pin'));
  await page.goto('/play/pinball?mode=daily');
  const game = frameOf(page);
  await expect(page.getByText('Attempt 1 of 3')).toBeVisible();
  await expect(game.getByText(/^Today /)).toBeVisible();
  const began = page.waitForResponse((r) => r.url().endsWith('/begin'));
  await game.getByRole('button', { name: 'Launch ball' }).click();
  await began;
  await expect(game.locator('[data-ball]')).toHaveAttribute('data-mode', 'live');
});
