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
