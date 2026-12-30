import { expect, type Page, test } from '@playwright/test';
import { addDays, platformDay } from 'zolvery/runtime';
import { boardsServer } from './boards-server';
import { fits, openPanel } from './people';

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer();
});
test.afterAll(() => s?.close());

const signIn = async (page: Page, name: string) =>
  page.context().addCookies([await s.cookie(name)]);
const row = (page: Page, day: string) => page.locator(`a[href$="day=${day}"]`);

test('replays a past day and leaves its leaderboard alone @phone', async ({ page }) => {
  const slug = s.add('dice');
  const day = addDays(platformDay(), -2);
  await s.score(slug, 'today', 'mira', 50, day);
  await signIn(page, 'ann');
  await page.goto(`${s.url}/play/${slug}`);
  await expect(page.getByRole('heading', { name: /Past days/ })).toBeVisible();
  expect(await fits(page)).toBe(true);
  await row(page, day).click();

  await expect(page.getByText(/^Replay of /)).toBeVisible();
  await expect(page.getByText('Not ranked')).toBeVisible();
  const game = page.frameLocator('iframe');
  const bank = async (n: number) => {
    await expect(game.getByText(`Round ${n} of 3`)).toBeVisible();
    await game.getByRole('button', { name: /^Bank/ }).click();
  };
  await bank(1);
  await expect(game.getByText('Round 2 of 3')).toBeVisible();

  await page.goto(`${s.url}/play/${slug}`);
  await expect(page.getByRole('button', { name: "Play today's game" })).toBeVisible();
  await page.getByRole('link', { name: /Game from .* Continue/ }).click();
  await bank(2);
  await bank(3);
  await expect(page.getByText(/^Banked/)).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d of/ })).toHaveCount(0);

  await openPanel(page);
  const board = page.getByRole('list', { name: 'Today' });
  await expect(board).toContainText('mira');
  await expect(board.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('link', { name: 'Full leaderboard' }).click();
  await expect(board).toContainText('mira');

  await page.goBack();
  await expect(page.getByText(/^Banked/)).toBeVisible();
  await page.getByRole('link', { name: 'Past days', exact: true }).click();
  await expect(page).toHaveURL(/\/archive\//);
  await expect(row(page, day)).toContainText('Replayed');
  await expect(row(page, day)).toContainText('Banked');
  expect(await fits(page)).toBe(true);
  const rows = page.locator('.rows li');
  await expect(rows).toHaveCount(28);
  await page.getByRole('button', { name: 'Show earlier days' }).click();
  await expect(rows.nth(28)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show earlier days' })).toHaveCount(0);
  await row(page, day).click();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(game.getByText('Round 1 of 3')).toBeVisible();
});

test('asks guests to sign in and explains missing days', async ({ page }) => {
  const slug = s.add('dice');
  await page.goto(`${s.url}/play/${slug}`);
  await page.getByRole('link', { name: 'See all' }).click();
  await expect(page.locator('.rows a').first()).toHaveAttribute('href', /^\/signin\?next=/);

  await signIn(page, 'bo');
  await page.goto(`${s.url}/play/${slug}?mode=archive&day=${platformDay()}`);
  await expect(page.getByRole('heading', { name: 'Nothing to play for that day' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'More past days' })).toHaveAttribute(
    'href',
    `/archive/${slug}`,
  );
  await page.goto(`${s.url}/archive/${s.add('poem')}`);
  await expect(page.getByRole('heading', { name: 'No past days' })).toBeVisible();
});

test('shows locked days, empty archives, and failures @phone', async ({ page }) => {
  const slug = s.add('dice');
  await signIn(page, 'cy');
  s.archive.setPolicy({ freeDays: 3, full: (_, game) => game !== slug });
  await page.route('**/archive?*', (r) => r.fulfill({ status: 500, json: { error: 'Busy now' } }));
  await page.goto(`${s.url}/archive/${slug}`);
  await expect(page.getByText('Busy now')).toBeVisible();
  await page.unroute('**/archive?*');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('The last 3 days are open to you.')).toBeVisible();
  await expect(page.getByText('Locked').first()).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.goto(`${s.url}/play/${slug}?mode=archive&day=${addDays(platformDay(), -6)}`);
  await expect(page.getByRole('heading', { name: 'That day is locked' })).toBeVisible();

  const other = s.add('dice');
  s.archive.startOn(other, platformDay());
  await page.goto(`${s.url}/archive/${other}`);
  await expect(page.getByRole('heading', { name: 'No past days yet' })).toBeVisible();
  await page.goto(`${s.url}/play/${other}`);
  await expect(page.getByRole('button', { name: "Play today's game" })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Past days/ })).toHaveCount(0);
});

test('replays a real-time run', async ({ page }) => {
  const slug = s.add('dash');
  await signIn(page, 'dee');
  await page.goto(`${s.url}/play/${slug}?mode=archive&day=${addDays(platformDay(), -2)}`);
  const game = page.frameLocator('iframe');
  await game.getByRole('button', { name: 'Go' }).click();
  await game.getByRole('button', { name: 'Dash' }).click();
  await expect(game.getByText('Dashes: 1')).toBeVisible();
  await game.getByRole('button', { name: 'Dash' }).click();
  await expect(page.getByText('Dashed')).toBeVisible();
  await expect(page.getByRole('link', { name: 'More past days' })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Dashed')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(game.getByRole('button', { name: 'Go' })).toBeVisible();
});
