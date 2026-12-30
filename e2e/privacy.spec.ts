import { expect, test } from '@playwright/test';
import { fits, signIn, unique } from './people';

test('links to the privacy page @phone', async ({ page }) => {
  const heading = page.getByRole('heading', { name: 'Privacy at Zolvery' });
  await page.goto('/');
  await page.getByRole('link', { name: 'Privacy' }).click();
  await expect(page).toHaveURL('/privacy');
  await expect(heading).toBeVisible();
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
