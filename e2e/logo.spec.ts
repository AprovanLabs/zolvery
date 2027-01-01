import { expect, type Locator, test } from '@playwright/test';

const loaded = (img: Locator) =>
  expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);

test("shows Zolvery's logo in the header and the tab @phone", async ({ page, request }) => {
  await page.goto('/');
  const home = page.getByRole('link', { name: 'Zolvery', exact: true });
  await expect(home).toBeVisible();
  await loaded(home.locator('img'));
  const box = (await home.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);

  const links = await page
    .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll((all) => all.map((l) => l.getAttribute('href')!));
  expect(links.length).toBeGreaterThan(1);
  for (const href of links) {
    expect(href).toMatch(/^\/(assets|pwa)\/[\w-]+-[\w-]+\.(svg|png)$/);
    const res = await request.get(href);
    expect(res.headers()['content-type']).toMatch(/^image\//);
  }
});

test("shows Zolvery's logo under an embedded game", async ({ page }) => {
  await page.goto('/embed/tic-tac-toe');
  await loaded(page.getByRole('link', { name: 'Open on Zolvery' }).locator('img'));
});

test("names Zolvery's preview picture by its contents", async ({ request }) => {
  const html = await (await request.get('/')).text();
  const image = /property="og:image" content="([^"]*)"/.exec(html)![1];
  expect(image).toMatch(/\/preview\/site\/[0-9a-f]{16}\.png$/);
  const res = await request.get(image);
  expect(res.headers()['content-type']).toBe('image/png');
  expect(res.headers()['cache-control']).toContain('immutable');
});
