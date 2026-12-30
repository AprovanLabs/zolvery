import { expect, type Page, test } from '@playwright/test';
import { agree } from './people';

const unique = (p: string) => `${p}-${Math.random().toString(36).slice(2, 8)}`;

async function signIn(page: Page, code: string, name = code) {
  await page.getByRole('link', { name: /Continue with email/ }).click();
  await page.getByLabel('Test account').fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/signin'));
  if (new URL(page.url()).pathname === '/welcome') {
    await page.getByLabel('Display name').fill(name);
    await agree(page);
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.waitForURL((u) => u.pathname !== '/welcome');
  }
}

test('signs in, edits a profile, signs out, and deletes @phone', async ({ page }) => {
  const code = unique('ada');
  await page.goto('/');
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await signIn(page, code);
  await expect(page).toHaveURL('/');

  await page.getByRole('link', { name: `Account: ${code}` }).click();
  await expect(page.getByText(`${code}@example.test`)).toBeVisible();
  await expect(page.getByRole('link', { name: /Makers and invites/ })).toHaveCount(0);

  const field = page.getByLabel('Display name');
  await field.fill('Admin');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('alert')).toHaveText('That name is reserved');
  const renamed = unique('Ada');
  await field.fill(renamed);
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  await expect(page.getByRole('link', { name: `Account: ${renamed}` })).toBeVisible();

  await page.getByRole('link', { name: /View public profile/ }).click();
  await expect(page.getByRole('heading', { name: renamed })).toBeVisible();
  await expect(page.getByText('@example.test')).toHaveCount(0);
  const profile = page.url();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.getByRole('link', { name: 'Edit profile' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();

  await page.goto(profile);
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await signIn(page, code);
  await expect(page).toHaveURL(profile);

  await page.getByRole('link', { name: 'Edit profile' }).click();
  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByRole('button', { name: 'Keep account' }).click();
  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByRole('heading', { name: 'Account deleted' })).toBeVisible();
  await page.goto(profile);
  await expect(page.getByRole('heading', { name: 'Player not found' })).toBeVisible();
});

test('a moderator invites a maker @phone', async ({ page, browser, baseURL }) => {
  await page.goto('/account/makers');
  await expect(page.getByRole('heading', { name: 'Moderators only' })).toBeVisible();
  await page.goto('/signin?next=/account/makers');
  await signIn(page, 'e2e-mod');
  await expect(page.getByRole('heading', { name: 'Makers', exact: true })).toBeVisible();

  const guest = unique('maker');
  await page.getByLabel(/Who is it for/).fill(guest);
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const link = await page.getByLabel('Invite link').inputValue();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const other = await (await browser.newContext({ baseURL })).newPage();
  await other.goto(link);
  await other.getByRole('link', { name: 'Sign in to accept' }).click();
  await signIn(other, guest);
  await other.getByRole('button', { name: 'Become a maker' }).click();
  await expect(other.getByRole('heading', { name: "You're a maker" })).toBeVisible();
  await other.goto('/account');
  await expect(other.getByText(/^Maker ·/)).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: `Remove ${guest}` }).click();
  await page.getByRole('button', { name: 'Confirm removal' }).click();
  await expect(page.getByRole('button', { name: `Remove ${guest}` })).toHaveCount(0);

  await page.getByLabel(/Who is it for/).fill(`${guest}-2`);
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const second = await page.getByLabel('Invite link').inputValue();
  await page.getByRole('button', { name: `Cancel invite for ${guest}-2` }).click();
  await expect(page.getByText(`${guest}-2`)).toHaveCount(0);
  await other.goto(second);
  await expect(other.getByRole('heading', { name: "This invite doesn't work" })).toBeVisible();
  await other.context().close();
});

test('explains a failed sign-in', async ({ page }) => {
  await page.goto('/api/auth/callback?code=x&state=y');
  await expect(page.getByRole('heading', { name: "Couldn't sign in" })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Try again' })).toBeVisible();
});
