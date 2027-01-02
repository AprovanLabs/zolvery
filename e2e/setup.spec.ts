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
const resume = (page: Page) =>
  page.getByRole('link', { name: /^Continue (ranked |casual )?game$/ });

test('sets up, leaves, and continues a local game @phone', async ({ page }) => {
  await page.goto('/play/tic-tac-toe');
  await expect(page.getByRole('heading', { name: 'Tic Tac Toe', level: 2 })).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(resume(page)).toHaveCount(0);
  expect(await fits(page)).toBe(true);

  await choose(page, 'Opponent', 'person');
  await expect(page.getByRole('combobox', { name: 'Difficulty' })).toHaveCount(0);
  await startGame(page);
  await expect(page).toHaveURL(/mode=local/);
  await cell(page).click();
  await expect(cell(page)).toHaveAccessibleName(/X$/);

  // The browser's back button returns to setup.
  await page.goBack();
  await expect(resume(page)).toHaveAccessibleDescription(
    'Pass and play, the match ends Last played just now',
  );
  await expect(resume(page)).toHaveAttribute('data-primary', 'true');
  expect(await fits(page)).toBe(true);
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
  await expect(resume(page)).toHaveAccessibleName('Continue ranked game');
  await resume(page).click();
  await expect(game.getByText('Round 2 of 3')).toBeVisible();

  // A second unfinished game joins the list, and the latest one leads.
  await toSetup(page);
  await page.getByRole('switch', { name: 'Ranked' }).uncheck();
  await expect(resume(page)).not.toHaveAttribute('data-primary');
  await startGame(page);
  await expect(page).toHaveURL(/mode=local/);
  await game.getByRole('button', { name: /^Bank/ }).click();
  await game.getByRole('button', { name: /^Bank/ }).click();
  await expect(game.getByText('Round 3 of 3')).toBeVisible();
  await toSetup(page);
  await expect(resume(page)).toHaveCount(2);
  await expect(resume(page).first()).toHaveAccessibleName('Continue casual game');
  await expect(resume(page).first()).toHaveAttribute('data-primary', 'true');
  await expect(resume(page).last()).not.toHaveAttribute('data-primary');
  expect(await fits(page)).toBe(true);
  await resume(page).first().click();
  await expect(game.getByText('Round 3 of 3')).toBeVisible();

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

test('discards unfinished games from their menu @phone', async ({ page }) => {
  const slug = s.add('dice');
  await page.context().addCookies([await s.cookie('eve')]);
  const game = page.frameLocator('iframe');
  const item = (name: string) => page.locator('.menu-list').getByRole('button', { name });
  const ask = page.getByRole('dialog');
  await page.goto(`${s.url}/play/${slug}`);
  await startGame(page);
  await game.getByRole('button', { name: /^Bank/ }).click();
  await expect(game.getByText('Round 2 of 3')).toBeVisible();
  await toSetup(page);
  await page.getByRole('switch', { name: 'Ranked' }).uncheck();
  await startGame(page);
  await game.getByRole('button', { name: /^Bank/ }).click();
  await expect(game.getByText('Round 2 of 3')).toBeVisible();
  await toSetup(page);
  await expect(resume(page)).toHaveCount(2);

  // The keyboard opens and closes the menu, and keeping the game changes nothing.
  const ranked = page.getByRole('button', { name: 'Options for this ranked game' });
  await ranked.focus();
  await page.keyboard.press('Enter');
  await expect(item('Continue')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu-list')).toHaveCount(0);
  await expect(ranked).toBeFocused();
  await ranked.click();
  expect(await fits(page)).toBe(true);
  await item('Discard ranked game').click();
  await expect(ask).toContainText("won't count on the leaderboard");
  await ask.getByRole('button', { name: 'Keep it' }).click();
  await expect(resume(page)).toHaveCount(2);

  // A failure leaves the game where it was.
  await page.route(/\/close$/, (r) => r.fulfill({ status: 500, json: { error: 'Busy' } }));
  await ranked.click();
  await item('Discard ranked game').click();
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(resume(page)).toHaveCount(2);
  await page.unroute(/\/close$/);

  await ranked.click();
  await item('Discard ranked game').click();
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(resume(page)).toHaveCount(1);
  await page.reload();
  await expect(resume(page)).toHaveAccessibleName('Continue game');

  const casual = page.getByRole('button', { name: 'Options for this game' });
  await casual.click();
  await item('Continue').click();
  await expect(game.getByText('Round 2 of 3')).toBeVisible();
  await toSetup(page);
  await casual.click();
  await item('Discard game').click();
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(resume(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible();
  await expect(resume(page)).toHaveCount(0);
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

test('explains settings that have a description @phone', async ({ page }) => {
  const slug = await s.custom(`
import { Board, Button, defineGame } from 'zolvery';
export const game = defineGame({
  name: 'Explained',
  seats: 1,
  settings: {
    wind: { type: 'choice', label: 'Wind', description: 'Pushes every throw sideways.', default: 'calm', options: [{ value: 'calm', label: 'Calm' }, { value: 'gale', label: 'A strong gale from the west' }] },
    rounds: { type: 'number', label: 'Rounds', description: 'How many throws you get.', min: 1, max: 9, default: 3 },
    fog: { type: 'toggle', label: 'Fog', description: 'Hides the target until you throw.', default: false },
    plain: { type: 'toggle', label: 'Plain', default: false },
  },
  setup: () => ({ n: 0 }),
  moves: { go(s) { s.n++; } },
  end: (s) => (s.n >= 2 ? { winners: [0] } : null),
});
export default function View({ move }) {
  return <Board><Button onClick={() => move('go')}>Go</Button></Board>;
}`);
  await page.goto(`${s.url}/play/${slug}`);
  const wind = page.getByRole('combobox', { name: 'Wind', exact: true });
  await expect(wind).toHaveAccessibleDescription('Pushes every throw sideways.');
  await expect(page.getByText('Hides the target until you throw.')).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Fog', exact: true })).toHaveAccessibleDescription(
    'Hides the target until you throw.',
  );
  const rounds = page.getByRole('spinbutton', { name: 'Rounds', exact: true });
  await expect(rounds).toHaveAccessibleDescription('How many throws you get.');
  await expect(page.getByRole('switch', { name: 'Plain' })).toHaveAccessibleDescription('');
  await rounds.fill('12');
  await rounds.press('Enter');
  await expect(rounds).toHaveValue('9');
  // The whole row opens the menu.
  const box = (await page.getByText('Wind', { exact: true }).boundingBox())!;
  await page.mouse.click(box.x + 4, box.y + 4);
  const list = page.getByRole('listbox', { name: 'Wind' });
  await expect(list.getByRole('option', { name: 'Calm' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await choose(page, 'Wind', 'gale');
  expect(await fits(page)).toBe(true);
  await startGame(page);
});

test('chooses a setting from the keyboard or by pointing @phone', async ({ page }) => {
  await page.goto('/play/tic-tac-toe');
  const level = page.getByRole('combobox', { name: 'Difficulty', exact: true });
  const list = page.getByRole('listbox', { name: 'Difficulty' });
  await expect(level).toHaveText('Medium');
  await expect(level).toHaveAttribute('aria-expanded', 'false');
  await level.focus();
  await page.keyboard.press('Enter');
  await expect(list).toBeFocused();
  await expect(list.getByRole('option')).toHaveText(['Easy', 'Medium', 'Hard']);
  expect(await fits(page)).toBe(true);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(list).toHaveCount(0);
  await expect(level).toHaveText('Hard');
  await expect(level).toBeFocused();

  // Escape leaves the choice alone.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Home');
  await page.keyboard.press('Escape');
  await expect(level).toHaveText('Hard');
  await expect(level).toBeFocused();

  await page.keyboard.press('Space');
  await page.keyboard.press('e');
  await page.keyboard.press('Space');
  await expect(level).toHaveText('Easy');

  // So does pressing outside the list.
  await level.click();
  await expect(list).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(list).toHaveCount(0);
  await expect(level).toHaveText('Easy');
  await level.click();
  await list.getByRole('option', { name: 'Medium' }).click();
  await expect(level).toHaveText('Medium');
});
