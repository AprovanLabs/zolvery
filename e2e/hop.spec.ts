import { expect, test } from '@playwright/test';
import { fits, signIn, unique } from './people';
import { frameOf, middle, press, watchErrors } from './realtime';

test('runs, jumps, and loses hearts in Hop @phone', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/play/hop?mode=local');
  const game = frameOf(page);
  const start = game.getByRole('button', { name: 'Start running' });
  await expect(start).toBeVisible();
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await expect(game.getByText('Your course')).toBeVisible();
  await expect(game.getByRole('img', { name: 'Hearts: 3 of 3' })).toBeVisible();
  await expect(start).toBeInViewport({ ratio: 1 });
  expect(await fits(page)).toBe(true);

  const course = game.getByRole('img', { name: /^The course through/ });
  const before = await middle(course);
  await (await press(page, before)).up();
  const jump = game.getByRole('button', { name: 'Jump' });
  await expect(jump).toBeVisible();
  await expect(game.getByText('Your course')).toBeHidden();

  // Holding the button jumps while the run goes on.
  const hold = await press(page, await middle(jump));
  await expect(game.getByRole('img', { name: /^Score [1-9]/ })).toBeVisible();
  await hold.up();
  expect((await middle(course)).y).toBeCloseTo(before.y, 0);

  await expect(game.getByRole('img', { name: 'Hearts: 2 of 3' })).toBeVisible({
    timeout: 15_000,
  });
  expect(errors).toEqual([]);
});

test("shows the twist on today's course", async ({ page }) => {
  await signIn(page.request, unique('hop'));
  await page.goto('/play/hop?mode=daily');
  const game = frameOf(page);
  await expect(game.getByText(/^(Bouncy|Breezy|Buggy|Starry) day$/)).toBeVisible();
  await expect(game.getByText('Your course')).toBeHidden();
});
