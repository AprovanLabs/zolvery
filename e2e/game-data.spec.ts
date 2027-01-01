import { expect, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { reconfigure } from './people';

test('loads only the data a match needs', async ({ page }) => {
  const loaded: string[] = [];
  page.on('request', (r) => {
    const m = /\/g\/[0-9a-f]{32}\/(data.*)$/.exec(r.url());
    if (m) loaded.push(m[1]);
  });
  await page.goto('/play/table-for-three?mode=local');
  const game = page.frameLocator('iframe');
  await expect(game.locator('.s-host').first()).toBeVisible();
  expect(loaded).toHaveLength(1);
  expect(loaded[0]).toMatch(/^data\/medium\/\d$/);
  await reconfigure(page, 'Difficulty', 'hard');
  await expect.poll(() => loaded.at(-1)).toMatch(/^data\/hard\/\d$/);
  await expect(game.locator('.s-host').first()).toBeVisible();
});

test('offers to load view data again after a failure @phone', async ({ page }) => {
  await page.route('**/data/maps/*', (r) => r.abort());
  await page.goto('/play/crowflight?mode=local');
  const game = page.frameLocator('iframe');
  await expect(game.getByText("Part of this game couldn't load.")).toBeVisible();
  await expect(game.locator('.z-map-land')).toHaveCount(0);
  await page.unroute('**/data/maps/*');
  await game.getByRole('button', { name: 'Try again' }).click();
  await expect(game.locator('.z-map-land')).toBeAttached();
  await expect(game.locator('.c-pin')).toHaveCount(2);
  await expect(game.getByText("Part of this game couldn't load.")).toHaveCount(0);
});

test('serves data files on the boards test server', async ({ request }) => {
  const s = await boardsServer();
  try {
    const slug = await s.real('table-for-three');
    const { version } = await (await request.get(`${s.url}/api/games/${slug}`)).json();
    expect((await request.get(`${s.url}/g/${version}/data.json`)).ok()).toBe(true);
  } finally {
    await s.close();
  }
});
