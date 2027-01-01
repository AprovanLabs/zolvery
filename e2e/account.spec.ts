import { expect, type Page, test } from '@playwright/test';
import { signIn as enter, fits, signInOnPage as signIn, unique } from './people';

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

/** Holds back a long list of blocked players until the returned function runs. */
async function lateBlocks(page: Page) {
  let release = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  const json = Array.from({ length: 12 }, (_, i) => ({
    id: `blocked-${i}`,
    name: `Blocked ${i}`,
    at: Date.now(),
    anonymous: true,
  }));
  await page.route('**/api/blocks', async (route) => {
    await held;
    await route.fulfill({ json });
  });
  return release;
}

test('keeps the delete box in view while the page above it loads @phone', async ({ page }) => {
  await enter(page.request, unique('ada'));
  const confirm = page.getByRole('button', { name: 'Delete permanently' });
  const blocked = page.getByText('Blocked 11', { exact: true });

  let release = await lateBlocks(page);
  await page.goto('/account?delete=1');
  await expect(confirm).toBeInViewport({ ratio: 1 });
  // Later than a fixed delay would wait.
  await page.waitForTimeout(1000);
  release();
  await expect(blocked).toBeAttached();
  await expect(confirm).toBeInViewport({ ratio: 1 });

  // A player who scrolls away stays where they went.
  release = await lateBlocks(page);
  await page.reload();
  await expect(confirm).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Home');
  await page.evaluate(() => window.scrollTo(0, 0));
  release();
  await expect(blocked).toBeAttached();
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await expect(confirm).not.toBeInViewport();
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

test('names Apple and Google where they are offered @phone', async ({ page }) => {
  await page.goto('/signin');
  await expect(page.getByRole('link', { name: 'Continue with email' })).toBeVisible();
  await page.route('**/api/session', async (route) => {
    const res = await route.fetch();
    await route.fulfill({
      response: res,
      json: { ...(await res.json()), providers: ['apple', 'google'] },
    });
  });

  await page.goto('/signin?error=unlinked');
  await expect(page.getByText(/Sign in the way you did before/)).toBeVisible();
  await page.goto('/signin');
  const go = page.getByRole('link', { name: 'Continue with Apple, Google, or email' });
  await expect(go).toBeVisible();
  expect(await fits(page)).toBe(true);
  await go.click();
  await expect(page.getByLabel('Test account')).toBeVisible();
});

test('explains how to end an Apple connection left after deleting @phone', async ({ page }) => {
  await page.goto('/signin?done=deleted&left=apple');
  await expect(page.getByRole('heading', { name: 'Account deleted' })).toBeVisible();
  await expect(page.getByText(/Sign in with Apple, choose Zolvery/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'More from Apple' })).toHaveAttribute(
    'href',
    'https://support.apple.com/102571',
  );
  expect(await fits(page)).toBe(true);
  await page.getByRole('link', { name: 'See all games' }).click();
  await expect(page).toHaveURL('/');
});
