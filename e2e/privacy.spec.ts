import { expect, test } from '@playwright/test';
import { fits, signIn, unique } from './people';

test('links to the privacy page @phone', async ({ page }) => {
  const heading = page.getByRole('heading', { name: 'Privacy at Zolvery' });
  await page.goto('/');
  await page.getByRole('link', { name: 'Privacy' }).click();
  await expect(page).toHaveURL('/privacy');
  await expect(heading).toBeVisible();
  await expect(page.getByRole('link', { name: 'privacy@example.test' })).toHaveAttribute(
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
