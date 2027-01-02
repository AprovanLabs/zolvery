import { type Browser, expect, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { choose, closePanel, fits, gameAction, openPanel, player as someone } from './people';

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer({ split: true });
});
test.afterAll(() => s?.close());

const player = (browser: Browser, like: Page, name: string) => someone(s, browser, like, name);
const game = (p: Page) => p.frameLocator('iframe');
const hint = (p: Page) => game(p).getByRole('status');
const button = (p: Page, name: string | RegExp) => p.getByRole('button', { name });
const cell = (p: Page, r: number, c: number) =>
  game(p).getByRole('button', { name: new RegExp(`Row ${r}, column ${c}`) });
const wire = (p: Page, how: string) =>
  expect(p.locator('.play-top')).toHaveAttribute('data-direct', how, { timeout: 20_000 });

const get = async (p: Page, path: string) => (await p.request.get(`${s.url}/api${path}`)).json();
const post = async (p: Page, path: string, data: object = {}) =>
  (await p.request.post(`${s.url}/api${path}`, { data })).json();
const idOf = (link: string) => link.split('/').pop()!;

async function openTable(p: Page, slug: string) {
  await p.goto(`${s.url}/play/${slug}?mode=online`);
  await button(p, 'Open a table').click();
  return p.getByLabel('Invite link').inputValue();
}

async function join(p: Page, link: string) {
  await p.goto(link);
  await button(p, 'Join table').click();
}

/** Paths of the moves and commits a page sends the server. */
function sent(p: Page) {
  const paths: string[] = [];
  p.on('request', (r) => {
    if (r.method() === 'POST') paths.push(new URL(r.url()).pathname);
  });
  return {
    moves: () => paths.filter((x) => x.endsWith('/moves')).length,
    commits: () => paths.filter((x) => x.endsWith('/peer/commit')).length,
  };
}

test('plays a casual game directly between browsers @phone', async ({ page, browser }) => {
  const slug = await s.real('tic-tac-toe');
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  const errors: string[] = [];
  for (const p of [ada.page, bo.page]) p.on('pageerror', (e) => errors.push(e.message));
  const fromAda = sent(ada.page);
  const fromBo = sent(bo.page);

  await ada.page.goto(`${s.url}/play/${slug}?mode=online`);
  await expect(ada.page.getByRole('switch', { name: 'Ranked' })).not.toBeChecked();
  await expect(ada.page.getByText(/Just for fun/)).toBeVisible();
  expect(await fits(ada.page)).toBe(true);
  await button(ada.page, 'Open a table').click();
  const link = await ada.page.getByLabel('Invite link').inputValue();

  await bo.page.goto(link);
  await expect(bo.page.getByText(/can see your IP address/)).toBeVisible();
  expect(await fits(bo.page)).toBe(true);
  await button(bo.page, 'Join table').click();
  await wire(ada.page, 'direct');
  await wire(bo.page, 'direct');

  await cell(ada.page, 1, 1).click();
  await cell(bo.page, 2, 1).click();
  await cell(ada.page, 1, 2).click();
  await cell(bo.page, 2, 2).click();
  await cell(ada.page, 1, 3).click();
  await expect(button(bo.page, 'Rematch')).toBeVisible();
  expect(fromAda.commits()).toBe(5);
  expect(fromAda.moves() + fromBo.moves()).toBe(0);
  expect((await get(ada.page, `/tables/${idOf(link)}`)).ranked).toBe(false);
  await expect(ada.page.getByRole('link', { name: /#\d of \d/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('plays through the server when browsers cannot connect', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const slug = await s.real('tic-tac-toe');
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  await bo.page.route('**/peer/signal', (r) => r.fulfill({ json: { ok: true } }));
  const fromAda = sent(ada.page);
  const fromBo = sent(bo.page);
  await join(bo.page, await openTable(ada.page, slug));

  await cell(ada.page, 1, 1).click();
  await cell(bo.page, 2, 2).click();
  await expect(cell(ada.page, 2, 2)).toHaveAccessibleName(/O$/);
  expect(fromBo.moves()).toBe(1);
  await expect.poll(fromAda.commits).toBe(2);
  await wire(bo.page, 'server');

  // Turning the direct connection off hands the match back to the server.
  await openPanel(ada.page);
  await button(ada.page, 'Connection settings').click();
  await ada.page.getByRole('switch', { name: 'Direct connection' }).uncheck();
  await expect(ada.page.getByText(/other players don't see your IP address/)).toBeVisible();
  await wire(ada.page, 'server');
  await closePanel(ada.page);
  await cell(ada.page, 3, 3).click();
  await expect(cell(bo.page, 3, 3)).toHaveAccessibleName(/X$/);
  expect(fromAda.moves()).toBe(1);
});

test('hands the match to another player and takes the host back', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const slug = await s.real('yacht-dice');
  const [ada, bo, cy] = await Promise.all(['Ada', 'Bo', 'Cy'].map((n) => player(browser, page, n)));
  const link = await openTable(ada.page, slug);
  const host = async () => (await get(bo.page, `/tables/${idOf(link)}`)).peers?.host;
  await join(bo.page, link);
  await join(cy.page, link);
  await button(ada.page, 'Start with 3 players').click();
  for (const p of [ada, bo, cy]) await wire(p.page, 'direct');
  expect(await host()).toBe(await s.id(ada.name));

  await game(ada.page).getByRole('button', { name: /Roll/ }).click();
  // Leaving before the server has the roll would lose it.
  await expect
    .poll(async () => (await get(bo.page, `/tables/${idOf(link)}`)).match.observation.state.rolls)
    .toBe(1);
  await ada.page.goto('about:blank');
  await expect.poll(host, { timeout: 15_000 }).toBe(await s.id(bo.name));
  await wire(bo.page, 'direct');
  await wire(cy.page, 'direct');

  const fromAda = sent(ada.page);
  const fromBo = sent(bo.page);
  await ada.page.goto(link);
  await wire(ada.page, 'direct');
  await game(ada.page)
    .getByRole('button', { name: /^Ones,/ })
    .click();
  await game(ada.page)
    .getByRole('button', { name: /^Score/ })
    .click();
  await expect(hint(bo.page)).toContainText(`${ada.name} scored`);
  await expect.poll(fromBo.commits).toBe(1);
  expect(fromAda.moves()).toBe(0);
});

test('fills seats with bots @phone', async ({ page, browser }) => {
  const slug = await s.real('yacht-dice');
  const ada = await player(browser, page, 'Ada');
  const link = await openTable(ada.page, slug);
  await choose(ada.page, 'Computer players', 'easy');
  await choose(ada.page, 'Players in total', '3');
  await expect(ada.page.getByRole('list', { name: 'Players' })).toContainText('Bot 2');
  expect(await fits(ada.page)).toBe(true);
  await button(ada.page, 'Start with 2 computer players').click();
  await wire(ada.page, 'direct');

  await game(ada.page).getByRole('button', { name: /Roll/ }).click();
  await game(ada.page)
    .getByRole('button', { name: /^Ones,/ })
    .click();
  await game(ada.page)
    .getByRole('button', { name: /^Score/ })
    .click();
  await expect(game(ada.page).getByText('Round 2 of 15')).toBeVisible({ timeout: 15_000 });
  await expect(hint(ada.page)).toContainText('Bot 2 scored');
  await expect
    .poll(async () => (await get(ada.page, `/tables/${idOf(link)}`)).match.observation.turn)
    .toEqual([0]);

  await (await gameAction(ada.page, 'Forfeit')).click();
  await ada.page.getByRole('dialog').getByRole('button', { name: 'Forfeit' }).click();
  await button(ada.page, 'Rematch').click();
  await expect(hint(ada.page)).toHaveText('Your turn. Roll the dice.');
});

test('invites people played with before @phone', async ({ page, browser }) => {
  const slug = await s.real('yacht-dice');
  const [ada, bo, cy] = await Promise.all(['Ada', 'Bo', 'Cy'].map((n) => player(browser, page, n)));
  const past = await post(ada.page, '/tables', { game: slug });
  for (const p of [bo, cy]) await post(p.page, `/tables/${past.id}/join`);
  const { match } = await post(ada.page, `/tables/${past.id}/start`);
  await post(ada.page, `/tables/${past.id}/forfeit`, { match: match.id });

  const link = await openTable(ada.page, slug);
  await button(ada.page, `Invite ${bo.name}`).click();
  await button(ada.page, `Invite ${cy.name}`).click();
  await expect(ada.page.getByText('Invited')).toHaveCount(2);
  expect(await fits(ada.page)).toBe(true);

  await cy.page.goto(s.url);
  await expect(button(cy.page, `Decline ${ada.name}'s invitation`)).toBeVisible();
  await cy.page.goto(link);
  await button(cy.page, 'Decline').click();
  await expect(cy.page).toHaveURL(`${s.url}/`);
  expect(await get(cy.page, '/table-invites')).toEqual([]);
  await expect(cy.page.getByText(`${ada.name} invited you`)).toHaveCount(0);

  await bo.page.goto(`${s.url}/privacy`);
  const notice = bo.page.getByRole('complementary', { name: 'Invitation' });
  await expect(notice).toContainText(`${ada.name} invited you to play Yacht Dice`);
  expect(await fits(bo.page)).toBe(true);
  await notice.getByRole('button', { name: 'View' }).click();
  await expect(bo.page).toHaveURL(`${s.url}/table/${idOf(link)}`);
  await button(bo.page, 'Join table').click();
  await expect(ada.page.getByRole('list', { name: 'Players' })).toContainText(bo.name);
  await expect(ada.page.getByRole('list', { name: "People you've played with" })).not.toContainText(
    bo.name,
  );
});

// The first seat opens, the last seat plays 120 moves, and the first seat finishes.
const RELAY = `
import { Board, Button, defineGame } from 'zolvery';
export const game = defineGame({
  name: 'Relay',
  seats: [2, 3],
  setup: ({ seats }) => ({ n: 0, last: seats - 1 }),
  turn: (s) => (s.n === 0 || s.n > 120 ? 0 : s.last),
  moves: { go(s) { s.n++; } },
  view: (s, seat) => ({ n: s.n, role: seat === null ? 'none' : 'role ' + seat }),
  end: (s) => (s.n > 121 ? { winners: [0], label: 'Relay done' } : null),
  bot: () => ['go'],
  boards: { best: { title: 'Best', score: (s) => s.n } },
});
export default function View({ state, move, myTurn }) {
  return <Board>
    <p>Moves: {state.n}</p>
    {myTurn && <Button primary onClick={() => move('go')}>Go</Button>}
  </Board>;
}`;

test('follows a long run of bot moves', async ({ page, browser }) => {
  const slug = await s.custom(RELAY);
  const ada = await player(browser, page, 'Ada');
  const play = async () => {
    await game(ada.page).getByRole('button', { name: 'Go' }).click();
    await expect(game(ada.page).getByText('Moves: 121')).toBeVisible({ timeout: 15_000 });
  };
  await ada.page.goto(`${s.url}/play/${slug}?mode=ranked`);
  await play();
  await game(ada.page).getByRole('button', { name: 'Go' }).click();
  await expect(ada.page.getByText('Relay done')).toBeVisible();

  await openTable(ada.page, slug);
  await choose(ada.page, 'Computer players', 'easy');
  await button(ada.page, 'Start with 1 computer player').click();
  await wire(ada.page, 'direct');
  const fromAda = sent(ada.page);
  await play();
  await wire(ada.page, 'direct');
  await game(ada.page).getByRole('button', { name: 'Go' }).click();
  await expect(ada.page.getByText('Relay done')).toBeVisible();
  expect(fromAda.commits()).toBe(2);
  expect(fromAda.moves()).toBe(0);
});

test('keeps a casual game with bots on the server @phone', async ({ page, browser }) => {
  const slug = await s.custom(RELAY);
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  const fromAda = sent(ada.page);
  const link = await openTable(ada.page, slug);
  await expect(ada.page.getByText(/holds everything hidden/)).toBeVisible();
  await bo.page.goto(link);
  await expect(bo.page.getByText(/holds everything hidden/)).toBeVisible();

  await ada.page.getByRole('button', { name: 'Connection settings' }).click();
  await ada.page.getByRole('switch', { name: 'Play between devices' }).click();
  await expect(ada.page.getByText(/no player's device holds anything hidden/)).toBeVisible();
  await expect(ada.page.getByRole('switch', { name: 'Direct connection' })).toHaveCount(0);
  await choose(ada.page, 'Computer players', 'easy');
  await choose(ada.page, 'Players in total', '3');
  await expect(bo.page.getByText(/no player's device holds anything hidden/)).toBeVisible();
  await expect(bo.page.getByText(/IP address/)).toHaveCount(0);
  expect(await fits(bo.page)).toBe(true);
  await button(bo.page, 'Join table').click();
  await expect(ada.page.getByText(/only be changed before others join/)).toBeVisible();
  expect(await fits(ada.page)).toBe(true);

  await button(ada.page, 'Start with 1 computer player').click();
  await game(ada.page).getByRole('button', { name: 'Go' }).click();
  await expect(game(bo.page).getByText('Moves: 121')).toBeVisible({ timeout: 15_000 });
  await wire(ada.page, 'server');
  expect(fromAda.moves()).toBe(1);
  expect(fromAda.commits()).toBe(0);
  const t = await get(ada.page, `/tables/${idOf(link)}`);
  expect(t).toMatchObject({ casual: true, direct: false, ranked: false });
});

// Players take turns adding one, and whoever waits may skip the other.
const SKIP = `
import { Board, Button, defineGame } from 'zolvery';
export const game = defineGame({
  name: 'Skip',
  seats: 2,
  serverHosted: true,
  setup: () => ({ n: 0 }),
  turn: (s) => s.n % 2,
  moves: { go(s) { s.n++; } },
  carryOn: { play(s) { s.n++; } },
  view: (s, seat) => ({ n: s.n, mine: seat }),
  end: (s) => (s.n >= 4 ? { winners: [1], label: 'Skipped to four' } : null),
  bot: () => ['go'],
});
export default function View({ state, move, myTurn }) {
  return <Board>
    <p>Moves: {state.n}</p>
    <p>Seat {state.mine}</p>
    {myTurn && <Button primary onClick={() => move('go')}>Go</Button>}
  </Board>;
}`;

test('plays a game once marked serverHosted between browsers and carries on @phone', async ({
  page,
  browser,
}) => {
  const slug = await s.custom(SKIP);
  s.hasten(slug);
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  const fromAda = sent(ada.page);
  const fromBo = sent(bo.page);
  const link = await openTable(ada.page, slug);
  await expect(ada.page.getByText(/holds everything hidden/)).toBeVisible();
  await expect(button(ada.page, 'Connection settings')).toBeVisible();
  expect(await fits(ada.page)).toBe(true);
  await bo.page.goto(link);
  await expect(bo.page.getByText(/holds everything hidden/)).toBeVisible();
  await button(bo.page, 'Join table').click();
  await wire(ada.page, 'direct');
  await wire(bo.page, 'direct');
  await expect(game(bo.page).getByText('Seat 1')).toBeVisible();

  await game(ada.page).getByRole('button', { name: 'Go' }).click();
  await expect(game(bo.page).getByText('Moves: 1')).toBeVisible();
  await button(ada.page, 'Carry on').click();
  await expect(game(bo.page).getByText('Moves: 2')).toBeVisible();
  await button(bo.page, 'Carry on').click();
  await expect(game(ada.page).getByText('Moves: 3')).toBeVisible();
  await wire(bo.page, 'direct');
  await button(ada.page, 'Carry on').click();
  await expect(bo.page.getByText('Skipped to four')).toBeVisible();
  expect(fromAda.commits()).toBe(4);
  expect(fromAda.moves() + fromBo.moves()).toBe(0);
});
