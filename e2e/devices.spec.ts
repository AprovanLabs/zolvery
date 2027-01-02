import { type Browser, expect, type Page, test } from '@playwright/test';
import { PEER_TIMING } from '../apps/server/src/tables/peers';
import { boardsServer } from './boards-server';
import { choose, fits, gameAction, openPanel, player as someone } from './people';

let s: Awaited<ReturnType<typeof boardsServer>>;
const timing = { ...PEER_TIMING };
test.beforeAll(async () => {
  Object.assign(PEER_TIMING, { aloneGraceMs: 1500, saveMs: 0 });
  s = await boardsServer({ split: true, billing: true });
});
test.afterAll(async () => {
  Object.assign(PEER_TIMING, timing);
  await s?.close();
});

const player = (browser: Browser, like: Page, name: string) => someone(s, browser, like, name);
const subscribe = async (p: { name: string }) =>
  s.billing.grant({ player: await s.id(p.name), plan: 'pro' });
const game = (p: Page) => p.frameLocator('iframe');
const button = (p: Page, name: string | RegExp) => p.getByRole('button', { name });
const cell = (p: Page, r: number, c: number) =>
  game(p).getByRole('button', { name: new RegExp(`Row ${r}, column ${c}`) });
const wire = (p: Page, how: string) =>
  expect(p.locator('.play-top')).toHaveAttribute('data-direct', how, { timeout: 20_000 });
const get = async (p: Page, path: string) => (await p.request.get(`${s.url}/api${path}`)).json();
const post = async (p: Page, path: string, data: object = {}) =>
  (await p.request.post(`${s.url}/api${path}`, { data })).json();
const idOf = (link: string) => link.split('/').pop()!;
const tableAt = (p: Page, link: string) => get(p, `/tables/${idOf(link)}`);

async function openTable(p: Page, slug: string) {
  await p.goto(`${s.url}/play/${slug}?mode=online`);
  await button(p, 'Open a table').click();
  return p.getByLabel('Invite link').inputValue();
}
async function join(p: Page, link: string) {
  await p.goto(link);
  await button(p, 'Join table').click();
}
async function forfeit(p: Page) {
  await (await gameAction(p, 'Forfeit')).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Forfeit' }).click();
}
function sent(p: Page) {
  const paths: string[] = [];
  p.on('request', (r) => {
    if (r.method() === 'POST') paths.push(new URL(r.url()).pathname);
  });
  return (end: string) => paths.filter((x) => x.endsWith(end)).length;
}

// Players take turns adding one. Whoever makes the sixth move wins.
const COUNT = `
import { Board, Button, defineGame } from 'zolvery';
export const game = defineGame({
  name: 'Count Up',
  seats: [2, 3],
  setup: ({ seats, random }) => ({ n: 0, seats, secret: random.int(0, 1000) }),
  turn: (s) => s.n % s.seats,
  moves: { go(s) { s.n++; } },
  view: (s, seat) => ({ n: s.n, mine: seat }),
  end: (s) => (s.n >= 6 ? { winners: [5 % s.seats], label: 'Counted to six' } : null),
  bot: () => ['go'],
});
export default function View({ state, move, myTurn }) {
  return <Board>
    <p>Moves: {state.n}</p>
    <p>Seat {state.mine}</p>
    {myTurn && <Button primary onClick={() => move('go')}>Go</Button>}
  </Board>;
}`;
const go = (p: Page) => game(p).getByRole('button', { name: 'Go' }).click();
const moves = (p: Page, n: number) => expect(game(p).getByText(`Moves: ${n}`)).toBeVisible();

test('plays, finishes, rematches, and forfeits between devices @phone', async ({
  page,
  browser,
}) => {
  const slug = await s.real('tic-tac-toe');
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  const errors: string[] = [];
  for (const p of [ada.page, bo.page]) p.on('pageerror', (e) => errors.push(e.message));
  const fromAda = sent(ada.page);
  const fromBo = sent(bo.page);

  await ada.page.goto(`${s.url}/play/${slug}?mode=online`);
  await expect(ada.page.getByText(/can see your IP address/)).toBeVisible();
  await expect(ada.page.getByText(/Private tables come with Zolvery Pro/)).toBeVisible();
  await expect(ada.page.getByText(/turn this off/)).toHaveCount(0);
  expect(await fits(ada.page)).toBe(true);
  await button(ada.page, 'Open a table').click();
  const link = await ada.page.getByLabel('Invite link').inputValue();
  await expect(button(ada.page, 'Connection settings')).toHaveCount(0);
  expect(await fits(ada.page)).toBe(true);

  await bo.page.goto(link);
  await expect(bo.page.getByText(/can see your IP address/)).toBeVisible();
  expect(await fits(bo.page)).toBe(true);
  await button(bo.page, 'Join table').click();
  await wire(ada.page, 'direct');
  await wire(bo.page, 'direct');

  await cell(ada.page, 1, 1).click();
  await cell(bo.page, 2, 1).click();
  await expect.poll(async () => (await tableAt(bo.page, link)).match.observation.seq).toBe(2);
  expect((await tableAt(bo.page, link)).match).toMatchObject({
    device: true,
    observation: { state: null, turn: [0] },
  });

  // Both come back to the same board after a reload.
  await bo.page.reload();
  await expect(cell(bo.page, 2, 1)).toHaveAccessibleName(/O$/);
  await ada.page.reload();
  await expect(cell(ada.page, 2, 1)).toHaveAccessibleName(/O$/);
  await wire(bo.page, 'direct');

  // Others can't watch.
  await page.goto(link);
  await expect(page.getByText(/can only be seen by their players/)).toBeVisible();

  await cell(ada.page, 1, 2).click();
  await cell(bo.page, 2, 2).click();
  await cell(ada.page, 1, 3).click();
  await expect(button(bo.page, 'Rematch')).toBeVisible();
  await expect(cell(bo.page, 1, 3)).toHaveAccessibleName(/X$/);
  await expect(page.getByText('This game was played between devices.')).toBeVisible();
  expect(fromBo('/peer/confirm')).toBe(1);
  expect(fromAda('/moves') + fromBo('/moves') + fromAda('/peer/commit')).toBe(0);
  expect((await tableAt(ada.page, link)).match.observation.result.winners).toEqual([0]);

  await button(ada.page, 'Rematch').click();
  await button(bo.page, 'Accept rematch').click();
  await wire(bo.page, 'direct');
  await cell(bo.page, 3, 3).click();
  await expect(cell(ada.page, 3, 3)).toHaveAccessibleName(/X$/);
  await forfeit(bo.page);
  await expect(ada.page.getByText('You won by forfeit')).toBeVisible();
  await expect(button(bo.page, 'Rematch')).toBeVisible();
  expect(errors).toEqual([]);

  await ada.page.goto(`${s.url}/privacy`);
  await expect(ada.page.getByText('Casual tables played between devices')).toBeVisible();
  await ada.page.goto(`${s.url}/account`);
  await expect(ada.page.getByText(/as a player's device reported them/)).toBeVisible();
});

test('forwards moves when devices cannot connect and resumes from a checkpoint', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000);
  const slug = await s.custom(COUNT);
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  await bo.page.route('**/peer/signal', (r) => r.fulfill({ json: { ok: true } }));
  const saves: number[] = [];
  ada.page.on('response', (r) => {
    if (r.url().endsWith('/peer/save') && r.ok()) saves.push(r.request().postDataJSON().seq);
  });
  const link = await openTable(ada.page, slug);
  await bo.page.goto(link);
  await expect(bo.page.getByText(/holds everything hidden/)).toBeVisible();
  await button(bo.page, 'Join table').click();
  await button(ada.page, 'Start with 2 players').click();
  await wire(bo.page, 'relayed');
  await wire(ada.page, 'relayed');
  await expect(game(bo.page).getByText('Seat 1')).toBeVisible();
  await go(ada.page);
  await go(bo.page);
  await moves(ada.page, 2);
  await expect.poll(() => saves.includes(2), { timeout: 20_000 }).toBe(true);

  // Bo never held the whole match, so only the checkpoint can carry it on.
  await ada.page.goto('about:blank');
  await expect
    .poll(async () => (await tableAt(bo.page, link)).peers?.host, { timeout: 15_000 })
    .toBe(await s.id(bo.name));
  await bo.page.unroute('**/peer/signal');
  await ada.page.goto(link);
  await wire(ada.page, 'direct');
  await moves(ada.page, 2);
  await expect(game(ada.page).getByText('Seat 0')).toBeVisible();
  await go(ada.page);
  await go(bo.page);
  await go(ada.page);
  await go(bo.page);
  for (const p of [ada.page, bo.page]) {
    await expect(p.getByText('Counted to six')).toBeVisible();
    await moves(p, 6);
  }
});

test('stops a match whose host invents a result', async ({ page, browser }) => {
  const slug = await s.real('tic-tac-toe');
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  let claim: any;
  let save = '';
  ada.page.on('request', (r) => {
    if (r.url().endsWith('/peer/claim')) claim = r.postDataJSON();
    if (r.url().endsWith('/peer/save')) save = r.postDataJSON().save;
  });
  const link = await openTable(ada.page, slug);
  await join(bo.page, link);
  await wire(bo.page, 'direct');
  await cell(ada.page, 1, 1).click();
  await expect(cell(bo.page, 1, 1)).toHaveAccessibleName(/X$/);
  await post(ada.page, `/tables/${idOf(link)}/peer/report`, {
    ...claim,
    seq: 5,
    turn: [],
    result: { winners: [0] },
    save,
  });
  for (const p of [ada.page, bo.page])
    await expect(p.getByText(/devices disagreed/)).toBeVisible({ timeout: 15_000 });
  await expect(button(bo.page, 'Rematch')).toBeVisible();
});

test('gives subscribers private tables and hidden addresses @phone', async ({ page, browser }) => {
  const slug = await s.real('tic-tac-toe');
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  // The offer at a table leads to the plan, which covers that same table.
  const before = await openTable(ada.page, slug);
  await ada.page.getByRole('link', { name: 'See Pro' }).click();
  await expect(ada.page.getByText(/hide your own/)).toBeVisible();
  expect(await fits(ada.page)).toBe(true);
  await subscribe(ada);
  await ada.page.goto(before);
  await expect(ada.page.getByText(/Zolvery runs the game/)).toBeVisible();

  await ada.page.goto(`${s.url}/play/${slug}?mode=online`);
  await expect(button(ada.page, 'Open a table')).toBeVisible();
  await expect(ada.page.getByText(/IP address/)).toHaveCount(0);
  await button(ada.page, 'Open a table').click();
  const own = await ada.page.getByLabel('Invite link').inputValue();
  await expect(ada.page.getByText(/Zolvery runs the game/)).toBeVisible();
  await button(ada.page, 'Connection settings').click();
  const keep = ada.page.getByRole('switch', { name: 'Private table' });
  await expect(keep).toBeChecked();
  expect(await fits(ada.page)).toBe(true);
  await keep.click();
  await expect(ada.page.getByRole('switch', { name: 'Hide my IP address' })).toBeChecked();
  await keep.click();
  await expect(ada.page.getByText(/Zolvery runs the game/)).toBeVisible();
  await join(bo.page, own);
  await cell(ada.page, 1, 1).click();
  await expect(cell(bo.page, 1, 1)).toHaveAccessibleName(/X$/);
  await wire(ada.page, 'server');
  expect((await tableAt(bo.page, own)).match.observation.state).not.toBeNull();

  const fromAda = sent(ada.page);
  const theirs = await openTable(bo.page, slug);
  await ada.page.goto(theirs);
  await expect(ada.page.getByRole('switch', { name: 'Hide my IP address' })).toBeChecked();
  expect(await fits(ada.page)).toBe(true);
  await button(ada.page, 'Join table').click();
  await wire(ada.page, 'relayed');
  await cell(bo.page, 1, 1).click();
  await cell(ada.page, 2, 2).click();
  await expect(cell(bo.page, 2, 2)).toHaveAccessibleName(/O$/);
  expect(fromAda('/peer/signal')).toBe(0);

  await openPanel(ada.page);
  await button(ada.page, 'Connection settings').click();
  await ada.page.getByRole('switch', { name: 'Hide my IP address' }).uncheck();
  await wire(ada.page, 'direct');
});

test('asks again before connecting a player who opted out earlier', async ({ page, browser }) => {
  const slug = await s.real('tic-tac-toe');
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  for (const p of [ada.page, bo.page]) {
    await p.goto(`${s.url}/privacy`);
    await p.evaluate(() => localStorage.setItem('zolvery.table.direct', 'false'));
  }
  await ada.page.goto(`${s.url}/play/${slug}?mode=online`);
  await expect(ada.page.getByText(/turned direct connections off earlier/)).toBeVisible();
  await button(ada.page, 'Open a table and connect directly').click();
  const link = await ada.page.getByLabel('Invite link').inputValue();
  await bo.page.goto(link);
  await expect(bo.page.getByText(/turned direct connections off earlier/)).toBeVisible();
  await button(bo.page, 'Join and connect directly').click();
  await wire(bo.page, 'direct');
});

test('lets guests and browsers without direct connections play', async ({ page, browser }) => {
  const slug = await s.real('tic-tac-toe');
  const ada = await player(browser, page, 'Ada');
  await page.addInitScript(() => {
    (window as any).RTCPeerConnection = undefined;
  });
  const link = await openTable(ada.page, slug);
  await page.goto(link);
  await expect(page.getByText(/can see your IP address/)).toBeVisible();
  await page.getByLabel('Your name').fill('Gus');
  await button(page, 'Join table').click();
  await wire(page, 'relayed');
  await cell(ada.page, 1, 1).click();
  await cell(page, 2, 2).click();
  await expect(cell(ada.page, 2, 2)).toHaveAccessibleName(/O$/);
});

test('keeps other tables on the server within a daily allowance @phone', async ({
  page,
  browser,
}) => {
  const slug = await s.custom(
    COUNT.replace(
      'seats: [2, 3],',
      "seats: 2, boards: { best: { title: 'Best', score: (s) => s.n } },",
    ),
  );
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  await s.exhaust(ada.name, 'table.matches', 19);
  await ada.page.goto(`${s.url}/play/${slug}?mode=online`);
  await ada.page.getByRole('switch', { name: 'Ranked' }).check();
  await button(ada.page, 'Open a table').click();
  const link = await ada.page.getByLabel('Invite link').inputValue();
  await expect(ada.page.getByText('You can start 1 more game like this today.')).toBeVisible();
  await join(bo.page, link);
  await go(ada.page);
  await moves(bo.page, 1);
  await wire(ada.page, 'server');
  await forfeit(ada.page);
  await button(bo.page, 'Rematch').click();
  await expect(bo.page.getByText(/host has started all of today's games/)).toBeVisible();
  await openPanel(ada.page);
  await expect(ada.page.getByText(/started all 20 of today's games/)).toBeVisible();
  expect(await fits(ada.page)).toBe(true);

  await ada.page.goto(`${s.url}/play/${slug}?mode=online`);
  await ada.page.getByRole('switch', { name: 'Ranked' }).check();
  await button(ada.page, 'Open a table').click();
  await expect(ada.page.getByText(/More are available tomorrow/)).toBeVisible();

  // Tables between devices stay open.
  await ada.page.goto(`${s.url}/play/${await s.real('tic-tac-toe')}?mode=online`);
  await ada.page.getByRole('switch', { name: 'Ranked' }).uncheck();
  await button(ada.page, 'Open a table').click();
  await choose(ada.page, 'Computer players', 'easy');
  await button(ada.page, 'Start with 1 computer player').click();
  await wire(ada.page, 'direct');
  await cell(ada.page, 1, 1).click();
  await expect(game(ada.page).getByRole('button', { name: /O$/ })).toBeVisible();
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

test('runs a game once marked serverHosted between devices and carries on @phone', async ({
  page,
  browser,
}) => {
  const slug = await s.custom(SKIP);
  s.hasten(slug);
  const ada = await player(browser, page, 'Ada');
  const bo = await player(browser, page, 'Bo');
  const errors: string[] = [];
  for (const p of [ada.page, bo.page]) p.on('pageerror', (e) => errors.push(e.message));
  await ada.page.goto(`${s.url}/play/${slug}?mode=online`);
  await expect(ada.page.getByText(/With Zolvery Pro, Zolvery runs the game/)).toBeVisible();
  await button(ada.page, 'Open a table').click();
  const link = await ada.page.getByLabel('Invite link').inputValue();
  await expect(ada.page.getByText(/holds everything hidden/)).toBeVisible();
  await expect(ada.page.getByText(/keeps what's hidden private/)).toBeVisible();
  expect(await fits(ada.page)).toBe(true);
  await join(bo.page, link);
  await wire(ada.page, 'direct');
  await wire(bo.page, 'direct');
  await expect(game(bo.page).getByText('Seat 1')).toBeVisible();

  await go(ada.page);
  await moves(bo.page, 1);
  await button(ada.page, 'Carry on').click();
  await moves(bo.page, 2);
  expect((await tableAt(bo.page, link)).match).toMatchObject({
    device: true,
    observation: { seq: 2, turn: [0] },
  });
  // The host remembers the skipped turn.
  await ada.page.reload();
  await wire(bo.page, 'direct');
  await moves(ada.page, 2);
  await button(bo.page, 'Carry on').click();
  await moves(ada.page, 3);
  await button(ada.page, 'Carry on').click();
  for (const p of [ada.page, bo.page]) {
    await expect(p.getByText('Skipped to four')).toBeVisible();
    await moves(p, 4);
  }
  expect(errors).toEqual([]);

  // With a plan the same game runs on the server.
  await subscribe(ada);
  await openTable(ada.page, slug);
  await expect(ada.page.getByText(/no player's device holds anything hidden/)).toBeVisible();
});
