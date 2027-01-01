import { expect, test } from '@playwright/test';
import { fits } from './people';

test('features a turn-based daily game and labels daily games @phone', async ({ page }) => {
  await page.goto('/');
  const featured = page.locator('.featured h3');
  await expect(featured).toBeVisible();
  await expect(featured).not.toHaveText('Hop');
  expect(await fits(page)).toBe(true);

  await page.getByRole('link', { name: 'All daily games' }).click();
  const rows = page.locator('.rows .row');
  await expect(page.locator('.rows a[href="/play/hop"]')).toContainText('Daily');
  await expect(page.locator('.rows a[href="/play/sudoku"]')).toContainText('Daily');
  await expect(page.locator('.rows a[href="/play/blackjack"]')).toContainText(
    'Daily · 1–4 players',
  );
  const others = rows.filter({ hasNotText: /Daily|Weekly|Monthly/ });
  await expect(others).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove Daily game' }).click();
  await expect(others.first()).toBeVisible();
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(featured).toBeVisible();
});

test('browses categories and the featured tag @phone', async ({ page }) => {
  await page.goto('/');
  const grid = page.getByRole('navigation', { name: 'Categories' });
  await expect(grid.getByRole('link', { name: /^Trivia/ })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Filter games' })).toHaveCount(0);

  const spot = page
    .locator('section.section', { has: page.getByRole('heading', { name: 'Featured' }) })
    .getByRole('link')
    .first();
  const name = (await spot.locator('h3').textContent())!;
  await spot.click();
  await expect(page).toHaveURL(/\/browse\//);
  await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible();
  await page.locator('.topbar a.back').click();

  await page.getByRole('link', { name: 'All categories' }).click();
  await expect(page).toHaveURL(/\/browse$/);
  await expect(
    page.getByRole('navigation', { name: 'Cards tags' }).getByRole('link', { name: 'Solitaire' }),
  ).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.getByRole('link', { name: /^Cards \d+ games/ }).click();
  await expect(page).toHaveURL(/\/browse\/cards$/);

  await expect(page.getByRole('heading', { name: /Start here/ })).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.getByRole('link', { name: 'See all: Solitaire' }).click();
  await expect(page).toHaveURL(/\/browse\/cards\?tag=solitaire$/);
  await expect(page.locator('.rows a[href="/play/freecell"]')).toBeVisible();
  await expect(page.locator('.rows a[href="/play/hearts"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByRole('dialog').getByLabel('Link')).toHaveValue(/\/browse\/cards$/);
  await page.keyboard.press('Escape');
  await page.locator('.topbar a.back').click();
  await expect(page).toHaveURL(/\/browse$/);
});

test('searches, filters, and sorts every game in one place @phone', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /^See all \d+ games$/ }).click();
  await expect(page).toHaveURL(/all=1/);
  const box = page.getByLabel('Search games');
  await expect(box).toBeVisible();
  await expect(page.locator('.rows a[href="/play/tic-tac-toe"]')).toBeAttached();
  expect(await fits(page)).toBe(true);

  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Board', exact: true }).click();
  await dialog.getByRole('button', { name: '2 players', exact: true }).click();
  await dialog.getByRole('button', { name: 'A–Z' }).click();
  await dialog.getByRole('button', { name: /^Show \d+ games$/ }).click();
  await expect(page).toHaveURL(/category=board/);
  await expect(page.locator('.rows a[href="/play/hearts"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Filter, 1 on' })).toBeVisible();

  await box.fill('chess');
  await expect(page.locator('.rows a[href="/play/chess"]')).toBeVisible();
  await expect(page.locator('.rows a[href="/play/backgammon"]')).toHaveCount(0);
  await box.press('Escape');
  await expect(page.locator('.rows a[href="/play/backgammon"]')).toBeAttached();
  await box.press('Escape');
  await expect(page.locator('.featured')).toBeVisible();
});

test('turns through the featured tags and comes back to the same one @phone', async ({ page }) => {
  await page.goto('/');
  const cards = page.locator('.spots .spot');
  const now = page.locator('.spot[data-current]');
  const before = page.getByRole('button', { name: 'Previous featured' });
  const after = page.getByRole('button', { name: 'Next featured' });
  await expect(now).toHaveAttribute('href', (await cards.first().getAttribute('href'))!);
  await expect(before).toBeDisabled();
  const total = await cards.count();
  expect(total).toBeGreaterThan(3);
  const href = async (i: number) => (await cards.nth(i).getAttribute('href'))!;
  const shows = async (i: number) => {
    await expect(now).toHaveAttribute('href', await href(i));
    await expect(now).toBeInViewport({ ratio: 0.95 });
    // Settled in its place along the row.
    await expect
      .poll(() =>
        now.evaluate((el, i) => {
          const row = el.parentElement!;
          const [one, two] = row.children as unknown as HTMLElement[];
          const end = row.scrollWidth - row.clientWidth;
          const want = Math.min(end, i * (two.offsetLeft - one.offsetLeft));
          return Math.abs(row.scrollLeft - want);
        }, i),
      )
      .toBeLessThan(2);
  };

  await page.locator('.spots').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await after.click();
  await shows(1);
  await after.click();
  await shows(2);
  await before.click();
  await shows(1);

  await now.focus();
  await page.keyboard.press('ArrowRight');
  await shows(2);
  await expect(now).toBeFocused();

  // Scrolling sideways, as a swipe does.
  await page.locator('.spots').evaluate((el) => {
    const [a, b] = el.children as unknown as HTMLElement[];
    el.scrollLeft = (b.offsetLeft - a.offsetLeft) * 3;
  });
  await shows(3);
  expect(await fits(page)).toBe(true);

  const name = (await now.locator('h3').textContent())!;
  await now.click();
  await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible();
  await page.locator('.topbar a.back').click();
  await shows(3);

  await page.locator('.spots').evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await shows(total - 1);
  await expect(after).toBeDisabled();
});
