import { expect, test } from '@playwright/test';
import { fits, signIn, unique } from './people';

test('links to the privacy page @phone', async ({ page }) => {
  const heading = page.getByRole('heading', { name: 'Privacy at Zolvery' });
  await page.goto('/');
  await page.getByRole('link', { name: 'Privacy', exact: true }).click();
  await expect(page).toHaveURL('/privacy');
  await expect(heading).toBeVisible();
  await expect(page.getByRole('link', { name: 'privacy@example.test' }).last()).toHaveAttribute(
    'href',
    'mailto:privacy@example.test',
  );
  expect(await fits(page)).toBe(true);

  await page.getByRole('link', { name: 'your account' }).click();
  await page.getByRole('link', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Privacy' }).click();
  await expect(heading).toBeVisible();

  await signIn(page.request, unique('pv'));
  await page.goto('/account');
  await page.getByRole('link', { name: /Privacy/ }).click();
  await expect(heading).toBeVisible();
});

test('points to GitHub when no contact is set', async ({ page }) => {
  await page.route('**/api/privacy', (r) => r.fulfill({ json: { contact: null } }));
  await page.goto('/privacy');
  await expect(page.getByRole('link', { name: 'GitHub' })).toBeVisible();
});

test('covers Apple and Google sign-in even when they are off or out of reach', async ({
  page,
  context,
}) => {
  const section = page.getByRole('heading', { name: 'Signing in with Apple or Google' });
  await page.goto('/privacy');
  await expect(section).toBeVisible();
  await expect(page.locator('main')).toContainText('if you set one, your password');
  await page.goto('/terms');
  const link = page.locator('main a[href="/privacy"]').first();
  await expect(link).toBeVisible();
  await context.setOffline(true);
  await link.click();
  await expect(section).toBeVisible();
});

test('explains account deletion before sign-in @phone', async ({ page }) => {
  await page.goto('/account');
  await expect(page.getByRole('heading', { name: 'Delete your Zolvery account' })).toBeVisible();
  await expect(page.getByText('Delete permanently')).toBeVisible();
  await expect(page.getByText(/permanently removes your profile/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'privacy@example.test' })).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.getByRole('link', { name: 'Privacy', exact: true }).click();
  await expect(page).toHaveURL('/privacy');
});

test('offers to finish removing an email @phone', async ({ page }) => {
  await page.goto('/signin?done=partial');
  await expect(page.getByRole('heading', { name: 'One step left' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Later' })).toHaveAttribute('href', '/');
  expect(await fits(page)).toBe(true);
  // Development accounts never leave an email behind.
  await page.getByRole('link', { name: 'Remove my email' }).click();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('That email has no unfinished deletion.')).toBeVisible();
  expect(await fits(page)).toBe(true);
});
