import { expect, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { choose, fits, startGame, toSetup } from './people';

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer();
});
test.afterAll(() => s?.close());

const cell = (page: Page, r = 1, c = 1) =>
  page.frameLocator('iframe').getByRole('button', { name: new RegExp(`Row ${r}, column ${c}`) });
const resume = (page: Page) => page.getByRole('button', { name: 'Continue', exact: true });

test('sets up, leaves, and continues a local game @phone', async ({ page }) => {
  await page.goto('/play/tic-tac-toe');
  await expect(page.getByRole('heading', { name: 'Tic Tac Toe', level: 2 })).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(resume(page)).toHaveCount(0);
  expect(await fits(page)).toBe(true);

  await choose(page, 'Opponent', 'person');
  await expect(page.getByRole('group', { name: 'Difficulty' })).toHaveCount(0);
  await startGame(page);
  await expect(page).toHaveURL(/mode=local/);
  await cell(page).click();
  await expect(cell(page)).toHaveAccessibleName(/X$/);

  // The browser's back button returns to setup.
  await page.goBack();
  await expect(page.getByText('Pass and play · The match ends')).toBeVisible();
  await expect(resume(page)).toHaveClass(/btn-primary/);
  await resume(page).click();
  await expect(cell(page)).toHaveAccessibleName(/X$/);
  await page.reload();
  await expect(cell(page)).toHaveAccessibleName(/X$/);

  await toSetup(page);
  await startGame(page);
  await expect(cell(page)).not.toHaveAccessibleName(/X$/);
  await toSetup(page);
  await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible();
  await expect(resume(page)).toHaveCount(0);

  await startGame(page);
  for (const [r, c] of [
    [1, 1],
    [2, 1],
    [1, 2],
    [2, 2],
    [1, 3],
  ])
    await cell(page, r, c).click();
  await page.getByRole('button', { name: 'Change settings' }).click();
  await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible();
  await expect(resume(page)).toHaveCount(0);
});

test('chooses multiplayer and comes back to the table @phone', async ({ page }) => {
  const slug = await s.real('hearts');
  await page.context().addCookies([await s.cookie('ada')]);
  await page.goto(`${s.url}/play/${slug}`);
  await page.getByRole('button', { name: /^Multiplayer/ }).click();
  await choose(page, 'Length', 'single');
  expect(await fits(page)).toBe(true);
  await page.getByRole('button', { name: 'Open a table' }).click();
  await expect(page).toHaveURL(/\/table\//);
  const id = page.url().split('/').pop();
  const table = await (await page.request.get(`${s.url}/api/tables/${id}`)).json();
  expect(table.settings.length).toBe('single');

  await page.goto(`${s.url}/play/${slug}`);
  await page.getByRole('link', { name: /No one else yet/ }).click();
  await expect(page).toHaveURL(new RegExp(`/table/${id}`));
});

test('continues a ranked game and offers another attempt @phone', async ({ page }) => {
  const slug = s.add('dice');
  await page.context().addCookies([await s.cookie('bo')]);
  await page.goto(`${s.url}/play/${slug}`);
  await expect(page.getByRole('switch', { name: 'Ranked' })).toBeChecked();
  await startGame(page);
  await expect(page).toHaveURL(/mode=ranked/);
  const game = page.frameLocator('iframe');
  await game.getByRole('button', { name: /^Bank/ }).click();
  await expect(game.getByText('Round 2 of 3')).toBeVisible();
  await toSetup(page);
  await resume(page).click();
  await expect(game.getByText('Round 2 of 3')).toBeVisible();

  const dash = s.add('dash');
  await page.goto(`${s.url}/play/${dash}`);
  await page.getByRole('button', { name: "Play today's game" }).click();
  await game.getByRole('button', { name: 'Go' }).click();
  await game.getByRole('button', { name: 'Dash' }).click();
  await expect(game.getByText('Dashes: 1')).toBeVisible();
  await game.getByRole('button', { name: 'Dash' }).click();
  await expect(page.getByText('Dashed')).toBeVisible();
  await toSetup(page);
  await expect(page.getByText('1 attempt left')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Attempt 2 of 2')).toBeVisible();
});

test('still starts a game when its status fails to load', async ({ page }) => {
  const slug = s.add('dice');
  await page.context().addCookies([await s.cookie('cy')]);
  await page.route(/\/(today|unfinished)$/, (r) =>
    r.fulfill({ status: 500, json: { error: 'Busy' } }),
  );
  await page.goto(`${s.url}/play/${slug}?mode=unknown`);
  await page.getByRole('button', { name: "Play today's game" }).click();
  await expect(page.getByText('One attempt a day')).toBeVisible();
});

test('goes straight to multiplayer for a game played only at tables @phone', async ({ page }) => {
  const slug = await s.custom(`
import { Board, Button, defineGame } from 'zolvery';
export const game = defineGame({
  name: 'Together',
  seats: [4, 6],
  onlineOnly: true,
  bot: () => ['go'],
  boards: { wins: { title: 'Wins', keep: 'sum', score: () => 1 } },
  settings: { long: { type: 'toggle', label: 'Long game', default: false } },
  setup: () => ({ n: 0 }),
  moves: { go(s) { s.n++; } },
  end: (s) => (s.n >= 4 ? { winners: [0] } : null),
});
export default function View({ move }) {
  return <Board><Button onClick={() => move('go')}>Go</Button></Board>;
}`);
  await page.goto(`${s.url}/play/${slug}`);
  await expect(page.getByRole('heading', { name: 'Multiplayer' })).toBeVisible();
  await expect(page.getByText(/starts as soon as 3 friends accept/)).toBeVisible();
  await expect(page.getByText(/fill seats with computer players/)).toBeVisible();
  await expect(page.getByRole('group', { name: 'How to play' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Invite friends', exact: true })).toBeVisible();
  expect(await fits(page)).toBe(true);

  await page.context().addCookies([await s.cookie('dee')]);
  await page.goto(`${s.url}/play/${slug}?mode=local`);
  await expect(page.getByText('4–6 players, each on their own device.')).toBeVisible();
  await expect(page.getByText('Computer players can fill empty seats.')).toBeVisible();
  await page.getByRole('switch', { name: 'Long game' }).check();
  await page.getByRole('button', { name: 'Open a table' }).click();
  await expect(page).toHaveURL(/\/table\//);
});
