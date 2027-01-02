import { expect, type Page, request, test } from '@playwright/test';
import type { FlagsStatus } from 'zolvery/platform';
import { fits, idOf, signIn, unique } from './people';

const section = (page: Page) =>
  page.locator('section', { has: page.getByRole('heading', { name: 'Feature flags' }) });

test('moderators see flags and get a flag id @phone', async ({ page, baseURL }) => {
  const name = unique('flag');
  const other = await request.newContext({ baseURL });
  await signIn(other, name);
  const id = await idOf(other);
  expect((await other.get('/api/flags')).status()).toBe(403);
  await other.dispose();

  await signIn(page.request, 'e2e-mod');
  await page.goto('/moderation/settings');
  const s = section(page);
  await expect(s.getByText('No flag service is connected')).toBeVisible();
  const flag = s.getByRole('article', { name: 'Flag zolvery-billing' });
  await expect(flag.getByRole('heading', { name: 'Paid plans' })).toBeVisible();
  await expect(flag).toContainText('zolvery-billing');
  await expect(flag).toContainText('Off');
  await expect(s.getByRole('article', { name: 'Flag zolvery-friends' })).toContainText('Website');

  const field = s.getByLabel('Player name or profile link');
  const get = s.getByRole('button', { name: 'Get flag id' });
  await expect(get).toBeDisabled();
  await field.fill('nobody-here');
  await get.click();
  await expect(s.getByRole('alert')).toContainText('No account has that name');

  await field.fill(name);
  await get.click();
  const shown = s.getByLabel(`Flag id for ${name}`);
  await expect(shown).toHaveValue(/^zolvery-[0-9a-f]{16,}$/);
  await expect(s.getByText(`No flags are on for ${name}.`)).toBeVisible();
  const first = await shown.inputValue();

  await field.fill(`${baseURL}/players/${id}`);
  await field.press('Enter');
  await expect(shown).toHaveValue(first);

  const group = s.getByText('zolvery-makers');
  await expect(group).toBeHidden();
  await s.getByText('How to set conditions in PostHog').click();
  await expect(group).toBeVisible();
  expect(await fits(page)).toBe(true);
});

test('shows who has a flag and what went wrong @phone', async ({ page }) => {
  await signIn(page.request, 'e2e-mod');
  const me = await idOf(page.request);
  const status: FlagsStatus = {
    source: { name: 'PostHog', url: 'https://us.posthog.com/feature_flags' },
    checked: Date.now(),
    failure: 'PostHog answered 401',
    groups: ['zolvery-moderators', 'zolvery-makers'],
    flags: [
      {
        name: 'zolvery-billing',
        title: 'Paid plans',
        about: 'Opens the plans page.',
        owner: 'zolvery',
        review: '2026-01-15',
        overdue: true,
        mode: 'some',
        groups: ['zolvery-moderators'],
        accounts: [{ id: me, name: 'Tester' }],
        refused: 'Set each rollout to 0% or 100%.',
      },
    ],
  };
  await page.route('**/api/flags', (r) => r.fulfill({ status: 500, json: { error: 'Down' } }));
  await page.goto('/moderation/settings');
  const s = section(page);
  await expect(s.getByText('Down')).toBeVisible();
  await page.route('**/api/flags', (r) => r.fulfill({ json: status }));
  await s.getByRole('button', { name: 'Try again' }).click();

  await expect(s.getByRole('link', { name: 'PostHog' })).toHaveAttribute(
    'href',
    'https://us.posthog.com/feature_flags',
  );
  await expect(s.getByText('Last checked just now')).toBeVisible();
  await expect(s.getByText('1 of 1 on')).toBeVisible();
  await expect(s.getByText('PostHog answered 401')).toBeVisible();
  const flag = s.getByRole('article', { name: 'Flag zolvery-billing' });
  await expect(flag).toContainText('Opens the plans page.');
  await expect(flag).toContainText('On for some');
  await expect(flag.getByRole('list', { name: 'On for' })).toContainText('Moderators');
  await expect(flag).toContainText('Latest change refused');
  await expect(flag).toContainText('Set each rollout');
  await expect(flag).toContainText('Review was due');
  await expect(flag.getByRole('link', { name: 'Tester' })).toHaveAttribute(
    'href',
    `/players/${me}`,
  );

  await page.route('**/api/flags/id', (r) =>
    r.fulfill({
      json: { id: 'zolvery-abc', player: { id: me, name: 'Tester' }, on: ['zolvery-billing'] },
    }),
  );
  await s.getByLabel('Player name or profile link').fill('Tester');
  await s.getByRole('button', { name: 'Get flag id' }).click();
  await expect(s.getByRole('list', { name: 'On for Tester' })).toContainText('Paid plans');

  const many = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, name: `Player ${i}` }));
  await page.route('**/api/flags', (r) =>
    r.fulfill({
      json: { ...status, flags: [{ ...status.flags[0], groups: [], accounts: many }] },
    }),
  );
  await s.getByRole('button', { name: 'Refresh' }).click();
  await expect(flag.getByRole('link')).toHaveCount(8);
  await flag.getByRole('button', { name: 'Show 4 more' }).click();
  await expect(flag.getByRole('link')).toHaveCount(12);
  expect(await fits(page)).toBe(true);

  await page.route('**/api/flags', (r) =>
    r.fulfill({ json: { ...status, failure: null, flags: [] } }),
  );
  await s.getByRole('button', { name: 'Refresh' }).click();
  await expect(s.getByText('There are no feature flags.')).toBeVisible();
  await expect(s.getByText('PostHog answered 401')).toHaveCount(0);
});

test('the privacy page mentions flag ids', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'New features' })).toBeVisible();
  await expect(page.getByText('random identifier for your account with PostHog')).toBeVisible();
  await expect(
    page.getByText('never contact PostHog. PostHog receives only limited information'),
  ).toBeVisible();
  await expect(page.getByText('OpenRouter tells PostHog when it happened')).toBeVisible();
});
