import { expect, type Page, test } from '@playwright/test';
import { platformDay } from 'zolvery/runtime';
import { boardsServer } from './boards-server';

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer();
});
test.afterAll(() => s?.close());

const signIn = async (page: Page, name: string) =>
  page.context().addCookies([await s.cookie(name)]);
const details = async (page: Page) => {
  const b = page.getByRole('button', { name: 'Scores' });
  if ((await b.getAttribute('aria-expanded')) !== 'false') return;
  await b.click();
  // On phones the page scrolls down to the panel.
  await expect(page.locator('#game-panel')).toBeInViewport({ ratio: 0.5 });
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
};
const mode = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Mode' }).getByRole('button', { name }).click();
async function bank(page: Page, rounds = 3) {
  const game = page.frameLocator('iframe');
  for (let i = 0; i < rounds; i++) {
    const left = await game.getByText(/^Round/).textContent();
    await game.getByRole('button', { name: /^Bank/ }).click();
    await expect(game.getByText(left!)).toHaveCount(0);
  }
}

test('plays the daily match and an ordinary ranked one @phone', async ({ page }) => {
  const slug = s.add('dice');
  for (let i = 0; i < 9; i++) await s.score(slug, 'today', `p${i}`, 200 - i);
  await signIn(page, 'ann');
  await page.goto(`${s.url}/play/${slug}`);

  await bank(page, 1);
  await page.reload();
  await expect(page.frameLocator('iframe').getByText('Round 2 of 3')).toBeVisible();
  await expect(page.getByText('One attempt a day')).toBeVisible();
  await details(page);
  await expect(page.getByRole('button', { name: 'Restart' })).toHaveCount(0);

  await bank(page, 2);
  await expect(page.getByText(/^Banked/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play again' })).toHaveCount(0);
  await expect(page.getByText('Done for today')).toBeVisible();
  await expect(page.getByRole('link', { name: /#10 of 10/ })).toBeVisible();
  const rows = page.getByRole('list', { name: 'Today' }).getByRole('listitem');
  await expect(rows).toHaveCount(7);
  await expect(rows.last()).toContainText('10You');

  await page.getByRole('button', { name: 'Play another ranked game' }).click();
  await expect(page).toHaveURL(/mode=ranked/);
  await expect(page.getByRole('button', { name: 'All time' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Total' }).click();
  await expect(page.getByText('No results yet.')).toBeVisible();
  await bank(page);
  await expect(page.getByRole('list', { name: 'Total' })).toContainText('You');
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(page.frameLocator('iframe').getByText('Round 1 of 3')).toBeVisible();

  await mode(page, 'Daily');
  await expect(page.getByText(/^Banked/)).toBeVisible();

  s.add('dice', 'Other Dice');
  await page.getByRole('link', { name: 'Games', exact: true }).click();
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByLabel('Search games').fill('Lucky');
  await expect(page.getByText('#10 today')).toBeVisible();

  await page.goto(`${s.url}/players/${await s.id('ann')}`);
  const played = page.getByRole('link', { name: /Lucky Five/ });
  await expect(played).toHaveCount(2);
  await expect(played.first()).toContainText('Banked');
});

test('shows guests the board and pages through earlier days @phone', async ({ page }) => {
  const slug = s.add('dice');
  await s.score(slug, 'today', 'mira', 50);
  await s.score(slug, 'today', 'otto', 40, platformDay(Date.now() - 86400_000));
  await page.goto(`${s.url}/play/${slug}`);
  const invite = page.getByRole('link', { name: 'Sign in to compete' });
  await expect(invite).toHaveAttribute('href', `/signin?next=%2Fplay%2F${slug}%3Fmode%3Ddaily`);
  await details(page);
  await expect(invite).toHaveCount(1);
  await expect(page.getByText('mira')).toBeVisible();
  await expect(page.getByLabel('Mode')).toHaveCount(0);
  await page.getByRole('link', { name: 'Full leaderboard' }).click();
  await expect(page.getByText('1 player')).toBeVisible();
  await page.getByRole('button', { name: 'Earlier' }).click();
  await expect(page.getByText('otto')).toBeVisible();
  await page.getByRole('button', { name: 'Later' }).click();
  await expect(page.getByText('mira')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Later' })).toBeDisabled();
  await expect(invite).toBeVisible();
});

test('signs in from the game page and switches modes @phone', async ({ page }) => {
  const slug = s.add('dice');
  await page.goto(`${s.url}/play/${slug}?mode=local`);
  await page.getByRole('link', { name: 'Sign in to compete' }).click();
  await page.getByRole('link', { name: /Continue with email/ }).click();
  await page.getByLabel('Test account').fill(`guest-${slug}`);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Display name').fill(`guest-${slug}`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('One attempt a day')).toBeVisible();

  await mode(page, 'Practice');
  await details(page);
  await page.getByRole('button', { name: "Play today's game" }).click();
  await expect(page.getByText('One attempt a day')).toBeVisible();
});

test('asks guests to sign in once for a game played only online', async ({ page }) => {
  await page.goto(`${s.url}/play/${s.add('poem')}`);
  await expect(page.getByRole('heading', { name: 'Sign in to play' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in to compete' })).toHaveCount(0);
});

test('recovers from a failed board', async ({ page }) => {
  const slug = s.add('dice');
  await s.score(slug, 'today', 'mira', 50);
  await page.route('**/boards/today*', (r) => r.fulfill({ status: 503, json: { error: 'Busy' } }));
  await page.goto(`${s.url}/boards/${slug}`);
  await expect(page.getByText('Busy')).toBeVisible();
  await page.unroute('**/boards/today*');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('mira')).toBeVisible();
});

test('schedules content, enters, votes, and moderates @phone', async ({ page }) => {
  const slug = s.add('poem');
  await signIn(page, 'ann');
  await page.goto(`${s.url}/play/${slug}`);
  await expect(page.getByRole('heading', { name: 'Nothing to play today' })).toBeVisible();

  await signIn(page, 'mod');
  await page.reload();
  await details(page);
  await page.getByRole('link', { name: 'Daily content' }).click();
  await page.getByLabel('Content').fill('{"a":1}');
  await page.getByRole('button', { name: 'Save content' }).click();
  await expect(page.getByRole('alert')).toContainText('The prompt must be text');
  await page.getByLabel('Content').fill('Rain');
  await page.getByRole('button', { name: 'Save content' }).click();
  await expect(page.getByText(/^Saved/)).toBeVisible();
  await s.enter(slug, 'bob', 'Drops on the roof');

  await signIn(page, 'ann');
  await page.goto(`${s.url}/play/${slug}`);
  const game = page.frameLocator('iframe');
  await game.getByLabel('Your line').fill('Wet socks again');
  await game.getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByText('Entered')).toBeVisible();
  await page.getByRole('link', { name: 'Vote on entries' }).click();
  await expect(page.getByText('Your entry')).toBeVisible();
  const four = page.getByRole('group', { name: 'Rate entry 1' }).getByRole('button', { name: '4' });
  await four.click();
  await expect(four).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('4 votes left')).toBeVisible();
  await page.getByRole('button', { name: 'Standings' }).click();
  const list = page.getByRole('list', { name: 'Crowd favorite' });
  await expect(list).toContainText('Drops on the roof');

  await signIn(page, 'mod');
  await page.goto(`${s.url}/boards/${slug}`);
  await page.getByRole('button', { name: 'Hide bob' }).click();
  await expect(list).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(list).toContainText('bob');
});
