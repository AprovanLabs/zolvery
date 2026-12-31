import { expect, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { agree, cleanUp, draft, fits, moderator, signIn, source, unique } from './people';

test('anyone can read the terms @phone', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Terms', exact: true }).click();
  await expect(page).toHaveURL('/terms');
  await expect(
    page.getByRole('heading', { name: "Objectionable content isn't allowed" }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'privacy@example.test' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accept terms' })).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  await page.getByRole('link', { name: 'privacy page' }).click();
  await page.getByRole('link', { name: 'terms of use' }).click();
  await expect(page).toHaveURL('/terms');
});

test('new players accept the terms before choosing a name @phone', async ({ page }) => {
  const code = unique('new');
  await signIn(page.request, code, false);
  await page.goto('/welcome?next=%2F');
  await page.getByLabel('Display name').fill(code);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('alert')).toHaveText('Accept the terms of use to continue');
  expect(await fits(page)).toBe(true);

  const [aside] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('link', { name: 'terms of use' }).click(),
  ]);
  await expect(aside.getByRole('heading', { name: 'Terms of use' })).toBeVisible();
  await aside.close();

  await agree(page);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: `Account: ${code}` })).toBeVisible();
});

test('asks before sharing and carries on once accepted @phone', async ({ page }) => {
  await signIn(page.request, unique('late'), false);
  await page.goto('/welcome');
  await page.getByRole('link', { name: 'Go to your account' }).click();
  await expect(page.getByRole('button', { name: 'Delete account' })).toBeVisible();

  await page.goto('/play/yacht-dice');
  await page.getByRole('button', { name: "Play today's game" }).click();
  const dialog = page.getByRole('dialog', { name: 'Terms of use' });
  await expect(dialog).toContainText('Objectionable content');
  await dialog.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByRole('heading', { name: 'Accept the terms to play' })).toBeVisible();
  expect(await fits(page)).toBe(true);
  await expect(page.getByRole('status').getByRole('button', { name: 'Practice' })).toBeVisible();
  await page.getByRole('button', { name: 'Review terms' }).click();

  await page.route('**/api/account/terms', (r) =>
    r.fulfill({ status: 500, json: { error: 'Try later' } }),
  );
  await dialog.getByRole('button', { name: 'Accept terms' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Try later');
  await page.unroute('**/api/account/terms');
  await dialog.getByRole('button', { name: 'Accept terms' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('iframe')).toBeVisible();
});

test('asks before opening a table and before publishing', async ({ page, baseURL }) => {
  await signIn(page.request, unique('tbl'), false);
  await page.goto('/play/tic-tac-toe?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await page.getByRole('button', { name: 'Accept terms' }).click();
  await expect(page).toHaveURL(/\/table/);

  await page.context().clearCookies();
  await signIn(page.request, unique('mk'), false);
  const mod = await moderator(baseURL!);
  const { token } = await (await mod.post('/api/invites', { data: { note: 'terms' } })).json();
  await mod.dispose();
  await page.request.post('/api/invites/accept', { data: { token } });
  const name = unique('Terms');
  const d = await draft(page, { 'game.tsx': source(name) });
  await page.goto(`/make/${d.id}`);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('button', { name: 'Publish game' }).click();
  await page.getByRole('button', { name: 'Accept terms' }).click();
  await expect(page.getByRole('link', { name: `Play ${name}` })).toBeVisible();
  await cleanUp(page);
});

test('asks again when the terms change', async ({ page }) => {
  const s = await boardsServer();
  try {
    await page.context().addCookies([await s.cookie('ann')]);
    await s.outdate('ann');
    await page.goto(`${s.url}/account`);
    await page.getByLabel('Display name').fill('Annie');
    await page.getByRole('button', { name: 'Save name' }).click();
    const dialog = page.getByRole('dialog', { name: 'Updated terms of use' });
    await dialog.getByRole('button', { name: 'Accept terms' }).click();
    await expect(page.getByText('Saved')).toBeVisible();

    await s.outdate('ann');
    await page.reload();
    await page.getByRole('link', { name: /Terms of use/ }).click();
    await page.getByRole('button', { name: 'Accept terms' }).click();
    await expect(page.getByText('You accepted these terms.')).toBeVisible();
  } finally {
    await s.close();
  }
});

test('offers a reload when the app shows older terms', async ({ page }) => {
  await signIn(page.request, unique('old'));
  await page.route('**/api/session', async (r) => {
    const body = await (await r.fetch()).json();
    body.actor.terms = { version: 9999, again: true };
    await r.fulfill({ json: body });
  });
  await page.goto('/terms');
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accept terms' })).toHaveCount(0);
});
