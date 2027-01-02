import { type Browser, expect, type Page, test, type WebSocketRoute } from '@playwright/test';
import { CATEGORIES } from '../games/yacht-dice/sheet';
import { boardsServer } from './boards-server';
import { agree, fits, foldedAction, gameAction, pick, player as someone } from './people';

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer();
});
test.afterAll(() => s?.close());

const player = (browser: Browser, like: Page, name: string) => someone(s, browser, like, name);
const ranked = (p: Page) => p.getByRole('switch', { name: 'Ranked' }).check();
const ways = (p: Page) => p.getByRole('group', { name: 'How to play' }).getByRole('button');

const game = (p: Page) => p.frameLocator('iframe');
const hint = (p: Page) => game(p).getByRole('status');
const button = (p: Page, name: string | RegExp) => p.getByRole('button', { name });

async function openTable(p: Page, slug: string) {
  await p.goto(`${s.url}/play/${slug}`);
  await ways(p).filter({ hasText: 'Multiplayer' }).click();
  await ranked(p);
  await button(p, 'Open a table').click();
  return p.getByLabel('Invite link').inputValue();
}

async function join(p: Page, link: string) {
  await p.goto(link);
  await button(p, 'Join table').click();
}

async function turn(p: Page, box: string) {
  await game(p).getByRole('button', { name: /Roll/ }).click();
  await game(p)
    .getByRole('button', { name: new RegExp(`^${box},`) })
    .click();
  await game(p)
    .getByRole('button', { name: /^Score/ })
    .click();
}

/** Plays every turn but the last through the API. */
async function rush(link: string, pages: Page[]) {
  const id = link.split('/').pop();
  const post = async (p: Page, path: string, data: object) =>
    (await p.request.post(`${s.url}/api${path}`, { data })).json();
  const t = await (await pages[0].request.get(`${s.url}/api/tables/${id}`)).json();
  let seq = t.match.observation.seq;
  const moves = CATEGORIES.slice(1).flatMap((c) =>
    pages.flatMap(
      (p) =>
        [
          [p, ['roll', []]],
          [p, ['score', c.id]],
        ] as const,
    ),
  );
  for (const [p, move] of moves.slice(0, -2)) {
    const r = await post(p, `/matches/${t.match.id}/moves`, { move, seq: seq++ });
    expect(r.ok).toBe(true);
  }
}

test('plays Yacht Dice across two browsers @phone', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const slug = await s.real('yacht-dice');
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  const errors: string[] = [];
  for (const p of [ada.page, bo.page]) p.on('pageerror', (e) => errors.push(e.message));

  const link = await openTable(ada.page, slug);
  await expect(ada.page.getByRole('heading', { name: 'Waiting for players' })).toBeVisible();
  await expect(button(ada.page, 'Need 1 more')).toBeDisabled();

  await bo.page.goto(link);
  await expect(bo.page.getByRole('heading', { name: `${ada.name} invited you` })).toBeVisible();
  await button(bo.page, 'Join table').click();
  await expect(bo.page.getByText(`${ada.name} will start the game.`)).toBeVisible();
  await expect(ada.page.getByRole('list', { name: 'Players' })).toContainText(bo.name);
  await button(ada.page, 'Start with 2 players').click();

  await expect(hint(ada.page)).toHaveText('Your turn. Roll the dice.');
  await expect(hint(bo.page)).toHaveText('Waiting…');
  await turn(ada.page, 'Ones');
  await expect(hint(bo.page)).toContainText(`${ada.name} scored`);
  await turn(bo.page, 'Ones');
  await expect(hint(ada.page)).toContainText(`${bo.name} scored`);
  expect(await fits(bo.page)).toBe(true);

  // Leaving and coming back from the home page.
  await bo.page.goto(s.url);
  await expect(ada.page.getByText(`${bo.name} is away`)).toBeVisible();
  await bo.page.getByRole('link', { name: new RegExp(`With ${ada.name}`) }).click();
  await expect(ada.page.getByText(`${bo.name} is away`)).toHaveCount(0);
  await expect(game(bo.page).getByText('Round 2 of 15')).toBeVisible();

  await rush(link, [ada.page, bo.page]);
  await turn(bo.page, 'Five of a kind');
  for (const p of [ada.page, bo.page])
    await expect(game(p).getByRole('table', { name: 'Final sheets' })).toBeVisible();
  await expect(ada.page.getByRole('link', { name: /#\d of \d/ })).toBeVisible();

  await button(ada.page, 'Rematch').click();
  await expect(ada.page.getByText(`Waiting for ${bo.name}`)).toBeVisible();
  await expect(bo.page.getByText(`${ada.name} wants a rematch.`)).toBeVisible();
  await button(bo.page, 'Accept rematch').click();
  // The other player starts the rematch.
  await expect(hint(bo.page)).toHaveText('Your turn. Roll the dice.');

  await (await gameAction(bo.page, 'Forfeit')).click();
  await bo.page.getByRole('dialog').getByRole('button', { name: 'Forfeit' }).click();
  await expect(bo.page.getByText('You forfeited')).toBeVisible();
  await expect(ada.page.getByText('You won by forfeit')).toBeVisible();
  await expect(ada.page.getByRole('link', { name: /Most wins/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('reconnects after losing the connection', async ({ page, browser }) => {
  const slug = await s.real('tic-tac-toe');
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  let down = false;
  let live: WebSocketRoute | undefined;
  await bo.page.routeWebSocket(/\/api\/live/, (ws) => {
    if (down) return void ws.close();
    live = ws;
    ws.connectToServer();
  });

  await ada.page.goto(`${s.url}/play/${slug}`);
  // Only games between two people count, so there is no solo ranked mode.
  await expect(ways(ada.page)).toHaveText([/^Local/, /^Multiplayer/]);
  await expect(ada.page.getByRole('switch', { name: 'Ranked' })).toHaveCount(0);
  await ways(ada.page).filter({ hasText: 'Multiplayer' }).click();
  await ranked(ada.page);
  await button(ada.page, 'Open a table').click();
  await pick(ada.page.getByLabel(/tie/i), { index: 1 });
  await join(bo.page, await ada.page.getByLabel('Invite link').inputValue());

  const cell = (p: Page, r: number, c: number) =>
    game(p).getByRole('button', { name: new RegExp(`Row ${r}, column ${c}`) });
  await expect(cell(bo.page, 1, 1)).toBeVisible();
  down = true;
  await live!.close();
  await expect(bo.page.getByText(/Reconnecting/)).toBeVisible();
  await expect(ada.page.getByText(`${bo.name} is away`)).toBeVisible();
  await cell(ada.page, 1, 1).click();
  await expect(cell(ada.page, 1, 1)).toHaveAccessibleName(/X$/);
  down = false;
  await expect(cell(bo.page, 1, 1)).toHaveAccessibleName(/X$/, { timeout: 15_000 });
  await expect(bo.page.getByText(/Reconnecting/)).toHaveCount(0);
  await cell(bo.page, 2, 2).click();
  await expect(cell(ada.page, 2, 2)).toHaveAccessibleName(/O$/);

  // Anyone else with the link watches.
  await page.goto(bo.page.url());
  await expect(page.getByText('Watching')).toBeVisible();
  await expect(cell(page, 2, 2)).toHaveAccessibleName(/O$/);
  await expect(foldedAction(page, 'Forfeit')).toHaveCount(0);
});

test('brings guests back to the table and explains closed ones @phone', async ({
  page,
  browser,
}) => {
  const slug = await s.real('yacht-dice');
  await page.goto(`${s.url}/play/${slug}?mode=online`);
  await expect(button(page, 'Invite a friend')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in to compete' })).toHaveCount(0);

  const ada = await player(browser, page, 'Ada');
  const link = await openTable(ada.page, slug);
  await page.goto(link);
  await page.getByRole('link', { name: 'Sign in to join' }).click();
  await page.getByRole('link', { name: /Continue with email/ }).click();
  await page.getByLabel('Test account').fill(`guest-${slug}`);
  await button(page, 'Sign in').click();
  await page.getByLabel('Display name').fill(`guest-${slug}`);
  await agree(page);
  await button(page, 'Continue').click();
  await button(page, 'Join table').click();
  await expect(ada.page.getByText(`guest-${slug}`)).toBeVisible();

  await button(page, 'Leave table').click();
  await expect(page).toHaveURL(/mode=online/);
  await expect(ada.page.getByRole('heading', { name: 'Waiting for players' })).toBeVisible();
  await button(ada.page, 'Close table').click();
  await expect(ada.page).toHaveURL(/mode=online/);
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'This table has closed' })).toBeVisible();
});

test('manages seats and hands over hosting @phone', async ({ page, browser }) => {
  const slug = await s.real('yacht-dice');
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  await ada.page.goto(`${s.url}/play/${slug}?mode=online`);
  await button(ada.page, 'Open a table').click();
  const link = await ada.page.getByLabel('Invite link').inputValue();
  const seats = ada.page.getByRole('list', { name: 'Players' });
  await button(ada.page, 'Add computer').click();
  await expect(seats).toContainText('Medium computer');
  await button(ada.page, 'Remove Bot').click();
  await expect(button(ada.page, 'Need 1 more')).toBeDisabled();

  await join(bo.page, link);
  await expect(seats).toContainText(bo.name);
  expect(await fits(ada.page)).toBe(true);
  await button(ada.page, 'Leave table').click();
  const ask = ada.page.getByRole('dialog');
  await expect(ask).toContainText(`${bo.name} becomes the host.`);
  await ask.getByRole('button', { name: 'Leave table' }).click();
  await expect(ada.page).toHaveURL(/mode=online/);
  await expect(bo.page.getByRole('list', { name: 'Players' })).toContainText('Host');
});

test('closes and forfeits tables from a list @phone', async ({ page, browser }) => {
  const slug = await s.real('tic-tac-toe');
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  const menu = (p: Page) => button(p, 'Options for Tic Tac Toe table');
  const item = (p: Page, name: string) => p.locator('.menu-list').getByRole('button', { name });

  await openTable(ada.page, slug);
  await ada.page.goto(`${s.url}/play/${slug}`);
  await menu(ada.page).click();
  await item(ada.page, 'Close table').click();
  await expect(menu(ada.page)).toHaveCount(0);

  await join(bo.page, await openTable(ada.page, slug));
  await expect(game(ada.page).getByRole('button', { name: /Row 1, column 1/ })).toBeVisible();
  await bo.page.goto(`${s.url}/tables`);
  await menu(bo.page).click();
  expect(await fits(bo.page)).toBe(true);
  await item(bo.page, 'Forfeit').click();
  const ask = bo.page.getByRole('dialog');
  await expect(ask).toContainText(`${ada.name} wins and the game ends now.`);
  await ask.getByRole('button', { name: 'Keep playing' }).click();
  await expect(menu(bo.page)).toBeVisible();
  await menu(bo.page).click();
  await item(bo.page, 'Forfeit').click();
  await ask.getByRole('button', { name: 'Forfeit' }).click();
  await expect(bo.page.getByText('No games waiting')).toBeVisible();
  await expect(ada.page.getByText('You won by forfeit')).toBeVisible();
});

test('shows why a table could not open', async ({ page, browser }) => {
  const ada = await player(browser, page, 'Ada');
  await ada.page.route('**/api/tables', (r) =>
    r.request().method() === 'POST'
      ? r.fulfill({ status: 409, json: { error: 'Too many tables' } })
      : r.continue(),
  );
  await ada.page.goto(`${s.url}/play/${await s.real('yacht-dice')}?mode=online`);
  await button(ada.page, 'Open a table').click();
  await expect(ada.page.getByRole('alert')).toHaveText('Too many tables');
});

test('handles reset leaderboards and a removed game @phone', async ({ page, browser }) => {
  const slug = await s.real('tic-tac-toe');
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  const both = [ada.page, bo.page];
  await join(bo.page, await openTable(ada.page, slug));
  const cell = (p: Page) => game(p).getByRole('button', { name: /Row 1, column 1/ });
  await cell(ada.page).click();
  await expect(cell(bo.page)).toHaveAccessibleName(/X$/);

  s.reset(slug);
  for (const p of both) await expect(p.getByText(/this game won't count/)).toBeVisible();
  await button(ada.page, 'New ranked game').click();
  await expect(ada.page.getByText(`Waiting for ${bo.name}`)).toBeVisible();
  await button(ada.page, 'Cancel').click();
  await expect(button(bo.page, 'New ranked game')).toBeVisible();
  await button(ada.page, 'New ranked game').click();
  await expect(bo.page.getByText(`${ada.name} wants to start over`)).toBeVisible();
  await button(bo.page, 'Accept').click();
  for (const p of both) await expect(cell(p)).not.toHaveAccessibleName(/X$/);
  await expect(ada.page.getByText(/Leaderboards were reset/)).toHaveCount(0);

  // Players may also finish the match.
  s.reset(slug);
  await expect(bo.page.getByText(/this game won't count/)).toBeVisible();
  await cell(bo.page).click();
  await expect(cell(ada.page)).toHaveAccessibleName(/X$/);
  await (await gameAction(ada.page, 'Forfeit')).click();
  await ada.page.getByRole('dialog').getByRole('button', { name: 'Forfeit' }).click();
  for (const p of both) await expect(p.getByText(/this game didn't count/)).toBeVisible();

  s.remove(slug);
  for (const p of both)
    await expect(p.getByRole('heading', { name: 'This game was removed' })).toBeVisible();
  await ada.page.getByRole('link', { name: 'See all games' }).click();
  await expect(ada.page).toHaveURL(`${s.url}/`);
});

test('offers an online-only game only at tables', async ({ page }) => {
  const slug = await s.custom(`
import { Board, Button, defineGame, Seats } from 'zolvery';
export const game = defineGame({
  name: 'Only Together',
  seats: 3,
  onlineOnly: true,
  setup: () => ({ turn: 0, n: 0 }),
  turn: (s) => s.turn,
  moves: { go(s) { s.n++; s.turn = (s.turn + 1) % 3; } },
  end: (s) => (s.n >= 6 ? { winners: [2] } : null),
  bot: () => ['go'],
});
export default function View({ state, move, myTurn }) {
  return <Board><Seats /><p>Moved {state.n}</p>
    <Button disabled={!myTurn} onClick={() => move('go')}>Go</Button></Board>;
}`);
  await page.context().addCookies([await s.cookie('Solo')]);
  await page.goto(`${s.url}/embed/${slug}`);
  await expect(page.getByText('This game is played online')).toBeVisible();
  await page.goto(`${s.url}/play/${slug}?mode=local`);
  await expect(button(page, 'Open a table')).toBeVisible();
  await expect(page.locator('.game-frame')).toHaveCount(0);

  const post = async (path: string, data: object = {}) =>
    (await page.request.post(`${s.url}/api${path}`, { data })).json();
  const { id } = await post('/tables', { game: slug, direct: false });
  await post(`/tables/${id}/setup`, { bots: { strength: 'easy', seats: 3 } });
  await post(`/tables/${id}/start`);
  await page.goto(`${s.url}/table/${id}`);
  await game(page).getByRole('button', { name: 'Go' }).click();
  await expect(game(page).getByText('Moved 3')).toBeVisible();
});

test('plays at an unhurried table @phone', async ({ page, browser }) => {
  const slug = await s.real('tic-tac-toe');
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  const pace = ada.page.getByRole('group', { name: 'When to play' });
  const live = pace.getByRole('button', { name: /^Live/ });
  const turns = pace.getByRole('button', { name: /^Turn-based/ });
  await ada.page.goto(`${s.url}/play/${slug}?mode=online`);
  await expect(ada.page.getByText(/IP address/)).toBeVisible();
  await expect(live).toHaveAttribute('aria-pressed', 'true');
  await expect(turns).toContainText('Up to 3 days a turn');
  await turns.click();
  await expect(turns).toHaveAttribute('aria-pressed', 'true');
  await expect(ada.page.getByText(/IP address/)).toHaveCount(0);
  expect(await fits(ada.page)).toBe(true);
  await live.click();
  await button(ada.page, 'Open a table').click();
  await expect(button(ada.page, 'Connection settings')).toBeVisible();
  // Ranked invitations wait for the other player.
  const rank = ada.page.getByRole('switch', { name: 'Ranked' });
  await rank.click();
  await expect(rank).toBeChecked();
  await turns.click();
  await expect(ada.page.getByText(/starts as soon as they accept/)).toBeVisible();
  await expect(button(ada.page, 'Connection settings')).toHaveCount(0);
  await live.click();
  await expect(ada.page.getByLabel('Invite link')).toBeVisible();
  await turns.click();
  await expect(button(ada.page, 'Copy invite')).toBeVisible();
  const link = ada.page.url();
  expect(await fits(ada.page)).toBe(true);

  await ada.page.goto(s.url);
  await bo.page.goto(link);
  await expect(bo.page.getByText('Turn-based · 3 days a move')).toBeVisible();
  await expect(bo.page.getByText('Away')).toHaveCount(0);
  await button(bo.page, 'Accept invite').click();
  await expect(game(bo.page).getByRole('button', { name: /Row 1, column 1/ })).toBeVisible();
  // Coming back to the page brings the list up to date.
  await ada.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await ada.page.getByRole('link', { name: /Your turn/ }).click();
  await game(ada.page)
    .getByRole('button', { name: /Row 1, column 1/ })
    .click();
  await expect(game(bo.page).getByRole('button', { name: /Row 1, column 1/ })).toHaveAccessibleName(
    /X$/,
  );
  await ada.page.goto(s.url);
  await expect(ada.page.getByRole('link', { name: /Their turn/ })).toBeVisible();
});
