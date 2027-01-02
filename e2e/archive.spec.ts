import { expect, type Page, test } from '@playwright/test';
import { addDays, platformDay } from 'zolvery/runtime';
import { boardsServer } from './boards-server';
import { nativeApp } from './native-app';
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
  const again = page.getByRole('link', { name: 'Continue replay' });
  await expect(again).toHaveAccessibleDescription(/^Game from /);
  await again.click();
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

test('discards an unfinished replay @phone', async ({ page }) => {
  const slug = s.add('dice');
  const day = addDays(platformDay(), -2);
  await signIn(page, 'cal');
  const game = page.frameLocator('iframe');
  const begin = async () => {
    await page.goto(`${s.url}/play/${slug}?mode=archive&day=${day}`);
    await expect(game.getByText('Round 1 of 3')).toBeVisible();
    await game.getByRole('button', { name: /^Bank/ }).click();
    await expect(game.getByText('Round 2 of 3')).toBeVisible();
  };
  const discard = async () => {
    await page.getByRole('button', { name: /^Options for .*replay/ }).click();
    await page.getByRole('button', { name: 'Discard replay' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click();
  };

  await begin();
  await page.goto(`${s.url}/play/${slug}`);
  const again = page.getByRole('link', { name: 'Continue replay' });
  await expect(again).toBeVisible();
  await expect(page.locator('.rows').getByText('In progress')).toBeVisible();
  await discard();
  await expect(again).toHaveCount(0);
  await expect(page.getByText('In progress')).toHaveCount(0);

  await begin();
  await page.goto(`${s.url}/archive/${slug}`);
  await expect(row(page, day)).toContainText('In progress');
  expect(await fits(page)).toBe(true);
  await discard();
  await expect(row(page, day)).not.toContainText('In progress');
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

test('shows empty archives and failures @phone', async ({ page }) => {
  const slug = s.add('dice');
  await signIn(page, 'cy');
  await page.route('**/archive?*', (r) => r.fulfill({ status: 500, json: { error: 'Busy now' } }));
  await page.goto(`${s.url}/archive/${slug}`);
  await expect(page.getByText('Busy now')).toBeVisible();
  await page.unroute('**/archive?*');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(row(page, addDays(platformDay(), -12))).toBeVisible();
  await expect(page.getByText('Locked')).toHaveCount(0);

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

test.describe('with paid plans', () => {
  let paid: typeof s;
  test.beforeAll(async () => {
    paid = await boardsServer({ billing: true });
  });
  test.afterAll(() => paid?.close());

  test('older days open after subscribing @phone', async ({ page }) => {
    const slug = paid.add('dice');
    const old = addDays(platformDay(), -12);
    await page.context().addCookies([await paid.cookie('eve')]);
    await page.goto(`${paid.url}/archive/${slug}`);
    await expect(page.getByText('The last 7 days are free to play.')).toBeVisible();
    await expect(page.getByText('The full archive')).toBeVisible();
    await expect(page.getByText('Locked').first()).toBeVisible();
    await expect(row(page, old)).toHaveCount(0);
    expect(await fits(page)).toBe(true);

    await page.goto(`${paid.url}/play/${slug}?mode=archive&day=${old}`);
    await expect(page.getByRole('heading', { name: 'That day is locked' })).toBeVisible();
    await page.getByRole('link', { name: 'See Pro' }).click();
    await page.getByRole('button', { name: 'Get Pro' }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Continue to payment' }).click();
    await page.getByRole('button', { name: 'Pay $5' }).click();
    await page.getByRole('link', { name: 'Back to your game' }).click();
    await expect(page.getByText(/^Replay of /)).toBeVisible();
    await page.goto(`${paid.url}/archive/${slug}`);
    await expect(row(page, old)).toBeVisible();
    await expect(page.getByText('Locked')).toHaveCount(0);
  });

  test('mentions the archive after a daily game, once a week', async ({ page }) => {
    const slug = paid.add('dice');
    await page.context().addCookies([await paid.cookie('hal')]);
    await page.goto(`${paid.url}/play/${slug}?mode=daily`);
    const game = page.frameLocator('iframe');
    for (const n of [1, 2, 3]) {
      await expect(game.getByText(`Round ${n} of 3`)).toBeVisible();
      await game.getByRole('button', { name: /^Bank/ }).click();
    }
    await expect(page.getByText('Want more? Earlier days come with Zolvery Pro.')).toBeVisible();
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(page.getByText('Earlier days come with')).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(/^Banked/)).toBeVisible();
    await expect(page.getByText('Earlier days come with')).toHaveCount(0);
  });

  test('explains a used-up daily limit @phone', async ({ page }) => {
    const slug = paid.add('dice');
    await page.context().addCookies([await paid.cookie('gus')]);
    await paid.exhaust('gus');
    await page.goto(`${paid.url}/play/${slug}?mode=ranked`);
    await expect(page.getByRole('heading', { name: "That's all for today" })).toBeVisible();
    expect(await fits(page)).toBe(true);
    await page.goto(`${paid.url}/play/${slug}?mode=archive&day=${addDays(platformDay(), -2)}`);
    await expect(page.getByRole('heading', { name: "That's all for today" })).toBeVisible();
    await page.getByRole('link', { name: 'More past days' }).click();
    await expect(page).toHaveURL(/\/archive\//);
  });

  test('offers no upgrade inside the Android app', async ({ page }) => {
    const slug = paid.add('dice');
    await page.context().addCookies([await paid.cookie('fay')]);
    await page.goto(`${paid.url}/archive/${slug}?shell=android`);
    await expect(page.getByText('Earlier days come with Zolvery Pro.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'See Pro' })).toHaveCount(0);
  });

  test('offers no upgrade inside the iOS app', async ({ page }) => {
    const slug = paid.add('dice');
    await page.context().addCookies([await paid.cookie('fay')]);
    await nativeApp(page, paid.url, 'app');
    await page.goto(`${paid.url}/archive/${slug}`);
    await expect(page.getByText('Earlier days come with Zolvery Pro.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'See Pro' })).toHaveCount(0);
  });
});
