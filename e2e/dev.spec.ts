import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { createServer } from 'vite';

test('plays a game served by the dev server', async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  process.env.API = baseURL;
  const cacheDir = await mkdtemp(join(tmpdir(), 'zolvery-vite-'));
  const web = await createServer({
    root: resolve('apps/web'),
    cacheDir,
    logLevel: 'error',
    server: { port: 0 },
  });
  try {
    await web.listen();
    await page.goto(`${web.resolvedUrls!.local[0]}play/tic-tac-toe?mode=local`);
    const cell = page.frameLocator('iframe').getByRole('button', { name: /Row 1, column 1/ });
    await cell.click({ timeout: 30_000 });
    await expect(cell).toHaveAccessibleName(/X$/);
  } finally {
    await web.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});
