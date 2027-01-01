import { expect, type Page, test } from '@playwright/test';
import { PICTURE } from 'zolvery/platform';
import { encodeSquare } from '../apps/server/src/core/png';
import { boardsServer } from './boards-server';
import { closePanel, fits, listen, openPanel } from './people';

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer({ previewed: true });
});
test.afterAll(() => s?.close());

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });

/** A board with `ahead` players above any score and four below. */
async function board(ahead: number) {
  const slug = s.add('dice');
  for (let i = 0; i < ahead; i++) await s.score(slug, 'today', `high${i}`, 500 - i);
  for (let i = 0; i < 4; i++) await s.score(slug, 'today', `low${i}`, 4 - i);
  return slug;
}

async function finish(page: Page, slug: string, name: string) {
  await s.moves(slug, name, [['bank'], ['bank']]);
  await page.context().addCookies([await s.cookie(name)]);
  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  await page.frameLocator('iframe').getByRole('button', { name: /^Bank/ }).click();
}

test('celebrates a top five finish and shares it from a phone @phone', async ({ page }) => {
  const slug = await board(2);
  const sent = await listen(page, true);
  await finish(page, slug, 'ada');
  const card = page.getByRole('link', { name: /#3 of 7.*Today · \d+/ });
  await expect(card).toContainText("You're in the top 5");
  await expect(card).toHaveAttribute('data-fresh', 'true');
  expect(await fits(page)).toBe(true);

  await button(page, 'Share result').click();
  const [{ url }] = await sent();
  expect(url).toContain(`${s.url}/boards/${slug}?board=today&player=${await s.id('ada')}&day=`);
  const html = await (await page.request.get(url)).text();
  expect(html).toContain('ada is 3rd in Lucky Five');

  // Coming back later shows the place without celebrating again.
  await page.reload();
  await expect(card).toBeVisible();
  await expect(card).not.toHaveAttribute('data-fresh');

  const panel = await openPanel(page);
  await expect(panel.getByText("You're in the top 5")).toBeVisible();
  await panel.getByRole('button', { name: 'Share your place' }).click();
  expect((await sent())[0]).toEqual({ url });
  await closePanel(page);

  await page.context().clearCookies();
  await page.goto(url);
  await expect(page.getByText('ada is in 3rd place')).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.getByRole('link', { name: 'Play', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/play/${slug}`));
});

test('shows the picture and copies the link on a desktop', async ({ page }) => {
  const slug = await board(0);
  const copied = await listen(page, false);
  await finish(page, slug, 'bo');
  await expect(page.getByText("You're in 1st place")).toBeVisible();
  const side = PICTURE.side;
  const face = encodeSquare(Buffer.alloc(side * side * 3, 120), side).toString('base64');
  const added = await page.request.post(`${s.url}/api/account/picture`, {
    data: { image: face },
  });
  expect(added.ok()).toBe(true);
  await button(page, 'Share result').click();
  const dialog = page.getByRole('dialog', { name: 'Share' });
  const image = dialog.getByRole('img', { name: /bo is 1st in Lucky Five/ });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1200);
  // Cards that show a profile picture are kept only briefly.
  const card = await page.request.get(s.url + (await image.getAttribute('src')));
  expect(card.headers()['cache-control']).toBe('private, max-age=600');
  await expect(dialog.getByRole('link', { name: 'Save image' })).toHaveAttribute(
    'download',
    `${slug}-top-5.png`,
  );
  await dialog.getByRole('button', { name: 'Copy' }).click();
  expect((await copied())[0]).toContain(`/boards/${slug}?board=today&player=`);
  await dialog.getByRole('button', { name: 'Close' }).click();

  // From inside the Scores dialog, and when the picture can't be had.
  await page.route('**/api/preview*', (r) => r.fulfill({ status: 503, json: { error: 'Busy' } }));
  const panel = await openPanel(page);
  await panel.getByRole('button', { name: 'Share your place' }).click();
  await expect(dialog.getByLabel('Link')).toHaveValue(/player=/);
  await expect(dialog.locator('.share-preview')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(panel).toBeVisible();
});

test('leaves places below the top five as they were', async ({ page }) => {
  const slug = await board(5);
  await finish(page, slug, 'cy');
  await expect(page.getByRole('link', { name: /#6 of 10/ })).toBeVisible();
  await expect(page.locator('.top-place')).toHaveCount(0);
  const panel = await openPanel(page);
  await expect(panel.getByText('10 players')).toBeVisible();
  await expect(panel.locator('.top-line')).toHaveCount(0);
});
