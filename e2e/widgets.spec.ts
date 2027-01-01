import { expect, type Page, test } from '@playwright/test';

const board = (page: Page) => {
  const widget = page.locator('section.widget');
  return {
    widget,
    status: widget.getByRole('status'),
    bar: widget.locator('.widget-open'),
    words: widget.locator('.widget-middle'),
    sq: (name: string) => widget.getByRole('button', { name: new RegExp(`^${name}(,|$)`) }),
  };
};

const choice = (page: Page, id: string) => page.locator(`a[href="/widget/pick/${id}"]`);

test('plays chess in a widget @phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/widget/chess');
  const { widget, status, words, sq } = board(page);
  await expect(status).toHaveText('Your turn');
  await expect(words).toHaveText('Chess');
  await expect(board(page).bar).toHaveAccessibleName('Chess. Your turn. Opens Chess in Zolvery');
  await expect(widget.locator('.widget-side').first()).toHaveAttribute('data-look', 'active');
  await expect(widget.locator('.widget-ring img')).toHaveCount(2);
  await expect(widget.locator('.widget-cells button')).toHaveCount(64);
  expect(
    await widget.locator('.widget-board img').evaluate((i: HTMLImageElement) => i.naturalWidth),
  ).toBeGreaterThan(0);

  await sq('e2').click();
  await expect(status).toHaveText('Choose where to move');
  // Tapping elsewhere puts the piece down.
  await sq('a5').click({ force: true });
  await expect(status).toHaveText('Your turn');

  await sq('e2').click();
  await expect(status).toHaveText('Choose where to move');
  await sq('e4').click();
  await expect(sq('e4')).toHaveAccessibleName('e4, white pawn');
  await expect(status).toHaveText('Your turn');

  await page.reload();
  await expect(sq('e4')).toHaveAccessibleName('e4, white pawn');

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await widget.getByRole('button', { name: 'New game' }).click();
  await expect(sq('e2')).toHaveAccessibleName('e2, white pawn');
  expect(errors).toEqual([]);
});

test('finishes a game and switches to another', async ({ page }) => {
  await page.goto('/widget/tic-tac-toe');
  const { widget, status, bar } = board(page);
  const again = widget.getByRole('button', { name: 'Play again' });
  const open = widget.locator('.widget-cells button:not([aria-disabled])');
  await expect(status).toHaveText('Your turn');
  for (let i = 0; i < 5 && !(await again.isVisible()); i++) {
    const left = await open.count();
    await open.first().click();
    await expect
      .poll(async () => (await again.isVisible()) || ((await open.count()) || left) < left)
      .toBe(true);
  }
  await expect(widget.locator('.widget-middle')).toHaveText(/^(You won|Computer won|Draw)$/);
  await again.click();
  await expect(open).toHaveCount(9);

  await widget.getByRole('link', { name: 'Choose a game' }).click();
  await expect(page).toHaveURL(/\/widget\/pick\?current=tic-tac-toe$/);
  await expect(choice(page, 'tic-tac-toe')).toHaveAttribute('aria-current', 'true');
  await choice(page, 'reversi').click();
  await expect(page).toHaveURL(/\/widget\/reversi$/);
  await expect(widget.locator('.widget-cells button')).toHaveCount(64);
  await expect(widget.locator('.widget-side b')).toHaveText(['2', '2']);
  await bar.click();
  await expect(page).toHaveURL(/\/play\/reversi/);
});

test('explains a missing widget and a failed tap', async ({ page }) => {
  await page.goto('/widget/no-such-game');
  await expect(page.getByText('No widget for this game')).toBeVisible();

  let fail = true;
  await page.route('**/api/widgets/chess', (route) =>
    fail ? route.fulfill({ status: 503, json: { error: 'Busy for a moment' } }) : route.fallback(),
  );
  await page.goto('/widget/chess');
  await expect(page.getByText('Zolvery is busy')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: /Tap to try again/ }).click();
  const { widget, status, words, sq } = board(page);
  await expect(status).toHaveText('Your turn');
  fail = true;
  await sq('e2').click();
  await expect(status).toContainText('Busy for a moment');
  await expect(words).toHaveText('Try again soon');
  fail = false;
  await sq('e2').click();
  await expect(status).toHaveText('Choose where to move');
  await page.route('**/api/widgets/chess', (route) =>
    route.fulfill({ status: 422, json: { error: 'Broken' } }),
  );
  await sq('e4').click();
  await expect(words).toHaveText('Game stopped');
  await expect(widget.getByRole('button', { name: 'New game' })).toHaveAttribute('data-filled');
});

test('shows pieces, scores, and endings in the bar @phone', async ({ page }) => {
  let extra: Record<string, unknown> = { up: 0, scores: [14, 9] };
  await page.route('**/api/widgets/chess', async (route) => {
    const res = await route.fetch();
    const { before: _, wait: __, ...s } = await res.json();
    await route.fulfill({ json: { ...s, pieces: [s.image, s.image], ...extra } });
  });
  await page.goto('/widget/chess');
  const { widget, bar, words, sq } = board(page);
  await expect(widget.locator('.widget-side b')).toHaveText(['14', '9']);
  await expect(widget.locator('.widget-ring img')).toHaveCount(2);
  const high = (await bar.boundingBox())!.height;

  extra = { over: true, taps: [], winner: 1, scores: [14, 19], status: 'Computer won' };
  await sq('e2').click();
  await expect(words).toHaveText('Computer won');
  await expect(widget.locator('.widget-side[data-far] .widget-crown')).toBeVisible();
  expect(await words.locator('span').evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  expect((await bar.boundingBox())!.height).toBe(high);

  extra = { over: true, taps: [], status: "It's a draw" };
  await widget.getByRole('button', { name: 'Play again' }).click();
  await expect(words).toHaveText('Draw');
  await expect(widget.locator('.widget-crown')).toHaveCount(0);
});

test('choosing a game leaves no extra step back', async ({ page }) => {
  await page.goto('/widget/chess');
  await page.getByRole('link', { name: 'Choose a game' }).click();
  await expect(choice(page, 'chess').locator('img')).toBeVisible();
  await expect(page.getByLabel('Search games')).toHaveCount(0);
  await choice(page, 'reversi').click();
  await expect(page).toHaveURL(/\/widget\/reversi$/);
  await expect(board(page).widget).toHaveAccessibleName('Reversi widget');
  await page.goBack();
  await expect(page).toHaveURL('about:blank');

  await page.goto('/widget/pick/chess');
  await expect(page).toHaveURL(/\/widget\/chess$/);
});

test('offers the Android app only choices @phone', async ({ page }) => {
  const { games } = await (await page.request.get('/api/widgets')).json();
  const icon = await page.request.get(games[0].icon);
  expect(icon.headers()['content-type']).toBe('image/png');
  await page.route('**/api/widgets', (route) =>
    route.fulfill({
      json: {
        v: 1,
        games: [
          {
            slug: '_latest',
            name: 'Latest game',
            icon: '/preview/tile/missing-0.png',
            path: '/tables',
            subtitle: 'Whichever game needs you next',
            section: 'Your games',
          },
          ...games.map((g: object) => ({ ...g, section: 'Against the computer' })),
        ],
      },
    }),
  );
  // Stands in for the app, which catches the address.
  let caught = '';
  await page.route('**/widget/pick/*', (route) => {
    caught = new URL(route.request().url()).pathname;
    return route.fulfill({ status: 204 });
  });
  await page.goto('/widget/pick?current=_latest&shell=android');
  await expect(page.getByRole('heading', { name: 'Choose a game' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your games' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Against the computer' })).toBeVisible();
  const latest = choice(page, '_latest');
  await expect(latest).toHaveAttribute('aria-current', 'true');
  await expect(latest).toContainText('Whichever game needs you next');
  await expect(latest.locator('.game-icon-blank')).toHaveText('L');
  await expect(page.locator('a')).toHaveCount(games.length + 1);
  await expect(page.locator('a[href^="/widget/pick/"]')).toHaveCount(games.length + 1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await choice(page, 'chess').click();
  await expect.poll(() => caught).toBe('/widget/pick/chess');
});

test('searches and filters a long list in place @phone', async ({ page }) => {
  const all: { slug: string; manifest: { name: string } }[] = await (
    await page.request.get('/api/games')
  ).json();
  const first = ['chess', 'hearts', 'tic-tac-toe'];
  const list = [
    ...first.map((s) => all.find((g) => g.slug === s)!),
    ...all.filter((g) => !first.includes(g.slug)),
  ].slice(0, 40);
  await page.route('**/api/widgets', (route) =>
    route.fulfill({
      json: {
        v: 1,
        games: list.map((g) => ({
          slug: g.slug,
          name: g.manifest.name,
          icon: null,
          path: `/play/${g.slug}`,
        })),
      },
    }),
  );
  await page.goto('/widget/pick?shell=android');
  await expect(choice(page, 'hearts')).toBeVisible();
  const here = page.url();
  const strays = page.locator('a:not([href^="/widget/pick/"])');
  const tabs = page.getByRole('group', { name: 'Filter games' });
  await tabs.getByRole('button', { name: 'Cards' }).click();
  await expect(choice(page, 'chess')).toHaveCount(0);
  await expect(choice(page, 'hearts')).toBeVisible();

  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'A–Z' }).click();
  await dialog.getByRole('button', { name: /^Show \d+ games?$/ }).click();
  await page.getByRole('button', { name: 'Remove A–Z' }).click();
  await tabs.getByRole('button', { name: 'All' }).click();

  const box = page.getByLabel('Search games');
  await box.fill('cards');
  await expect(choice(page, 'chess')).toHaveCount(0);
  await expect(strays).toHaveCount(0);
  await box.fill('zzzzqqqq');
  await expect(page.getByText('No games found')).toBeVisible();
  await expect(strays).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(choice(page, 'chess')).toBeVisible();
  expect(page.url()).toBe(here);
});
