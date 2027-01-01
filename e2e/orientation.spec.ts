import { expect, test } from '@playwright/test';
import { cleanUp, maker, release, source, unique } from './people';

const fixture = (name: string) =>
  source(name)
    .replace('Button,', 'Button, useRoom,')
    .replace('setup:', "orientation: 'any',\n  setup:")
    .replace('  return (', '  const room = useRoom();\n  return (')
    .replace('<p>', "<p data-height={room.height}>{room.landscape ? 'Wide' : 'Tall'} </p><p>");

test.afterEach(({ page }) => cleanUp(page));

test('leaves other games and computers as they were @phone', async ({ page, isMobile }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(`/play/${isMobile ? 'tic-tac-toe' : 'above-your-eyes'}?mode=local`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await expect(page.locator('.play[data-sideways]')).toHaveCount(0);
  expect((await page.locator('.topbar').boundingBox())!.width).toBe(844);
});

test('a maker previews and plays a game sideways @phone', async ({ page, baseURL, isMobile }) => {
  await maker(page, baseURL!);
  const { id, slug } = await release(page, { 'game.tsx': fixture(unique('Wide')) });
  const game = page.frameLocator('iframe');
  if (isMobile) {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto(`/play/${slug}?mode=local`);
    await expect(game.getByText('Wide')).toBeVisible();
    await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
    // A private game keeps its notice above the frame.
    await expect
      .poll(async () => Number(await game.getByText('Wide').getAttribute('data-height')))
      .toBeGreaterThan(300);
    await game.getByRole('button', { name: 'Tap' }).click();
    await expect(game.getByText('Taps: 1')).toBeVisible();
    await expect(game.getByText('Wide')).toBeVisible();
    return;
  }
  await page.goto(`/make/${id}`);
  await expect(game.getByText('Tall')).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Phone').selectOption('sideways');
  await expect(game.getByText('Wide')).toBeVisible();
  await expect(game.locator('html')).toHaveAttribute('data-landscape');
  await expect
    .poll(async () => Number(await game.getByText('Wide').getAttribute('data-height')))
    .toBeLessThan(380);
  await page.getByLabel('Phone').selectOption('upright');
  await expect(game.getByText('Tall')).toBeVisible();
});
