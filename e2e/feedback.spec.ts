import { expect, type Page, test } from '@playwright/test';
import { ANDROID_SHELL, type FeedbackList, type NewFeedback, SHELL_PARAM } from 'zolvery/platform';
import {
  cleanUp,
  fits,
  foldedAction,
  gameAction,
  maker,
  moderator,
  release,
  seatTwo,
  signIn,
  source,
  unique,
} from './people';

async function open(page: Page, slug = 'chess') {
  await page.goto(`/play/${slug}?mode=local`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
}

/** The share of the game's area in the preview that isn't white. */
async function inked(page: Page) {
  const box = (await page.locator('.game-frame iframe').boundingBox())!;
  return page
    .getByAltText('Screenshot of your screen')
    .evaluate(async (img: HTMLImageElement, r) => {
      await img.decode();
      const k = img.naturalWidth / innerWidth;
      const c = document.createElement('canvas');
      c.width = Math.round(r.width * k);
      c.height = Math.round(Math.min(r.height, innerHeight - r.y) * k);
      const pen = c.getContext('2d')!;
      pen.drawImage(img, -r.x * k, -r.y * k);
      const d = pen.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 600) n++;
      return n / (d.length / 4);
    }, box);
}

const sent = async (page: Page) => {
  const req = page.waitForRequest((r) => r.url().endsWith('/feedback') && r.method() === 'POST');
  await page.getByRole('button', { name: 'Send feedback' }).click();
  const body = (await req).postDataJSON() as NewFeedback;
  await expect(page.getByRole('dialog', { name: 'Thanks for the feedback' })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  return body;
};

test('sends feedback with a screenshot to moderators @phone', async ({ page }) => {
  await open(page);
  const game = await (await page.request.get('/api/games/chess')).json();
  await (await gameAction(page, 'Feedback')).click();
  const form = page.getByRole('dialog', { name: 'Feedback', exact: true });
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(form.getByAltText('Screenshot of your screen')).toBeVisible();
  expect(await inked(page)).toBeGreaterThan(0.05);
  expect(await fits(page)).toBe(true);
  await expect(form.getByRole('button', { name: 'Send feedback' })).toBeDisabled();

  const text = `The board looks small ${unique('fb')}`;
  await form.getByLabel('Your feedback').fill(text);
  // Closing by accident keeps the words.
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);
  await (await gameAction(page, 'Feedback')).click();
  await expect(form.getByLabel('Your feedback')).toHaveValue(text);
  const body = await sent(page);
  expect(body.version).toBe(game.version);
  expect(body.viewport).toMatchObject(page.viewportSize()!);
  expect(body.shot).toBeTruthy();
  const commit = await page.locator('meta[name="zolvery-commit"]').getAttribute('content');
  expect(commit).toMatch(/^[0-9a-f]{12}$/);
  expect(body.commit).toBe(commit);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();

  await signIn(page.request, 'e2e-mod');
  await page.goto('/moderation/feedback');
  const item = page.getByRole('listitem').filter({ hasText: text });
  await expect(item).toContainText(game.version.slice(0, 8));
  await expect(item).toContainText(`${body.viewport.width} × ${body.viewport.height}`);
  await expect(item).toContainText('Website');
  await expect(item).toContainText(/Chrome \d+/);
  await expect(item).toContainText(`Build ${commit}`);
  const shot = item.getByRole('img');
  await shot.scrollIntoViewIfNeeded();
  await expect
    .poll(() => shot.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBeGreaterThan(0);
  expect(await fits(page)).toBe(true);
  await item.getByRole('button', { name: 'Delete' }).click();
  await item.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(item).toHaveCount(0);
});

test('sends feedback without the screenshot, and keeps the text after a failure', async ({
  page,
  baseURL,
}) => {
  await signIn(page.request, unique('fb'));
  await open(page);
  await (await gameAction(page, 'Feedback')).click();
  await page.getByRole('button', { name: 'Remove screenshot' }).click();
  await expect(page.getByAltText('Screenshot of your screen')).toHaveCount(0);
  const text = `Just words ${unique('fb')}`;
  await page.getByLabel('Your feedback').fill(text);

  await page.route('**/feedback', (r) =>
    r.fulfill({ status: 429, json: { error: 'Try again tomorrow.' } }),
  );
  await page.getByRole('button', { name: 'Send feedback' }).click();
  await expect(page.getByRole('alert')).toHaveText('Try again tomorrow.');
  await expect(page.getByLabel('Your feedback')).toHaveValue(text);
  await page.unroute('**/feedback');

  expect((await sent(page)).shot).toBeUndefined();
  const mod = await moderator(baseURL!);
  const { items } = (await (await mod.get('/api/feedback')).json()) as FeedbackList;
  const mine = items.find((f) => f.text === text)!;
  expect(mine.shot).toBeNull();
  expect(mine.by).not.toBeNull();
  expect(mine.meta).toMatchObject({ platform: 'web', appVersion: null });
  await mod.post(`/api/feedback/${mine.id}/delete`, { data: {} });
  await mod.dispose();
});

test('tells moderators which app feedback came from', async ({ page }) => {
  await page.goto(`/play/chess?mode=local&${SHELL_PARAM}=${ANDROID_SHELL}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await (await gameAction(page, 'Feedback')).click();
  const text = `From the app ${unique('fb')}`;
  await page.getByLabel('Your feedback').fill(text);
  await sent(page);

  await signIn(page.request, 'e2e-mod');
  await page.goto('/moderation/feedback');
  const item = page.getByRole('listitem').filter({ hasText: text });
  await expect(item).toContainText('Android app');
  await item.getByRole('button', { name: 'Delete' }).click();
  await item.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(item).toHaveCount(0);
});

test('offers feedback at tables', async ({ page, browser, baseURL }) => {
  const { close } = await seatTwo(page, browser, baseURL!, 'tic-tac-toe');
  await (await gameAction(page, 'Feedback')).click();
  await expect(page.getByAltText('Screenshot of your screen')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(await gameAction(page, 'Forfeit')).toBeVisible();
  await close();
});

test('offers no feedback on maker games', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const { slug } = await release(page, { 'game.tsx': source('Mine') });
  await page.goto(`/play/${slug}`);
  await expect(page.locator('[data-details]')).toBeVisible();
  await expect(foldedAction(page, 'Feedback')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Feedback' })).toHaveCount(0);
  await cleanUp(page);
});

test('says when an automated service reads feedback', async ({ page }) => {
  await open(page);
  await (await gameAction(page, 'Feedback')).click();
  const form = page.getByRole('dialog', { name: 'Feedback', exact: true });
  await expect(form).toContainText('Only moderators see this.');

  await page.route('**/api/privacy', (r) =>
    r.fulfill({ json: { contact: null, feedbackSent: true } }),
  );
  await open(page);
  await (await gameAction(page, 'Feedback')).click();
  await expect(form).toContainText(
    'an automated, secure internal service that helps us sort feedback',
  );
  await expect(form).not.toContainText('Only moderators');
  await page.goto('/privacy');
  await expect(page.getByRole('main')).toContainText(
    'an automated, secure internal service that helps us sort',
  );
  await expect(page.getByRole('main')).toContainText('those technical details');
});
