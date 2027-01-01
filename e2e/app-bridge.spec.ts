import { type APIRequestContext, expect, type Page, request, test } from '@playwright/test';
import type { AppCatalog, GameSummary, Table } from 'zolvery/platform';
import { nativeApp } from './native-app';
import {
  cleanUp,
  closePanel,
  fits,
  gameAction,
  idOf,
  listable,
  maker,
  openPanel,
  publish,
  release,
  signIn,
  source,
  unique,
} from './people';

const cell = (page: Page, col: number) =>
  page.frameLocator('iframe').getByRole('button', { name: new RegExp(`^Column ${col}, row 1,`) });
const bar = (page: Page) => page.getByRole('region', { name: 'Chat' });
const turn = (page: Page) => page.frameLocator('iframe').getByRole('status');
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });

async function post(api: APIRequestContext, path: string, data: object = {}): Promise<Table> {
  const r = await api.post(`/api${path}`, { data });
  expect(r.ok(), await r.text()).toBe(true);
  return r.json();
}
const read = async (api: APIRequestContext, id: string): Promise<Table> =>
  (await api.get(`/api/tables/${id}`)).json();

async function other(baseURL: string, name = 'bo') {
  const api = await request.newContext({ baseURL });
  const code = unique(name);
  await signIn(api, code);
  return { api, name: code };
}

/** A first-party game the phone apps leave out. */
async function excluded(api: APIRequestContext) {
  const games: GameSummary[] = await (await api.get('/api/games')).json();
  const g = games.find((x) => !x.app && !x.ownerId && x.manifest.seats.max > 1);
  test.skip(!g, 'Every game is in the app');
  return g!;
}

test('plays a chat game from the first move to a rematch @phone', async ({ page, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const app = await nativeApp(page, baseURL!);
  const ada = unique('ada');
  await signIn(page.request, ada);
  const bo = await other(baseURL!);
  const posts: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST') posts.push(new URL(r.url()).pathname);
  });

  await page.goto('/chat/four-in-a-row');
  await page.waitForURL(/\/table\//);
  const id = new URL(page.url()).pathname.split('/')[2];
  expect(app.heard[0]).toEqual({
    v: 2,
    call: 'hello',
    args: { versions: [2], surface: 'chat' },
  });
  await app.find('sessionChanged', (s) => s.name === ada && !s.guest);
  await app.find('route', (r) => r.path === `/table/${id}` && r.canGoBack === false);
  await app.find('table', (t) => t.table.invite && t.table.match === null);
  await app.find('ready');
  expect(posts.filter((p) => p === '/api/tables')).toHaveLength(1);
  expect(await read(page.request, id)).toMatchObject({
    casual: true,
    direct: false,
    pace: 'unhurried',
  });
  await expect(turn(page)).toHaveText('Make the first move. Drop a token.');
  await expect(turn(page)).toHaveAttribute('data-whose', 'mine');
  await expect(page.locator('.topbar a')).toHaveCount(0);

  await cell(page, 4).click();
  const first = await app.find('turnDone');
  expect(first).toMatchObject({
    reason: 'invite',
    table: { id, invite: true, myTurn: false, match: { seq: 1 }, subcaption: `${ada} invited you` },
  });
  await expect(bar(page)).toContainText('Sent');
  await expect(turn(page)).toHaveText('Waiting for them to join');
  expect(await fits(page)).toBe(true);

  await post(bo.api, `/tables/${id}/join`);
  await app.find('table', (t) => t.table.players.length === 2 && !t.table.invite);
  await expect(turn(page)).toHaveText('Waiting for their move');
  await expect(bar(page).getByRole('button', { name: 'Send move' })).toBeVisible();
  const top = (await bar(page).boundingBox())!.y;
  const match = first.table.match.id;
  await post(bo.api, `/matches/${match}/moves`, { move: ['drop', 0], seq: 1 });
  await expect(turn(page)).toHaveText('Your turn. Drop a token.');
  await expect(bar(page).getByRole('button')).toHaveCount(0);
  expect((await bar(page).boundingBox())!.y).toBe(top);

  // Messages may refuse to send without a tap.
  app.says.turnDone = 'needsTap';
  app.says.share = 'staged';
  await cell(page, 4).click();
  const moved = await app.find('turnDone', (t) => t.reason === 'move');
  expect(moved.table).toMatchObject({
    match: { id: match, seq: 3 },
    subcaption: `${bo.name}'s move`,
  });
  expect(posts.indexOf('/api/notifications/hold')).toBeGreaterThan(-1);
  expect(posts.indexOf('/api/notifications/hold')).toBeLessThan(
    posts.lastIndexOf(`/api/matches/${match}/moves`),
  );
  await bar(page).getByRole('button', { name: 'Send move' }).click();
  expect(await app.find('share')).toMatchObject({
    table: id,
    url: `${baseURL}/table/${id}?turn=${match.slice(0, 8)}.3`,
  });
  await expect(bar(page)).toContainText('Ready to send');
  expect(await app.tell('withdrawn', { table: id })).toBe(true);
  await bar(page).getByRole('button', { name: 'Send move' }).click();
  await expect(bar(page)).toContainText('Ready to send');
  posts.length = 0;
  await app.tell('sent', { table: id });
  await expect(bar(page)).toContainText('Sent');
  await expect.poll(() => posts).toContain('/api/notifications/sent');

  const menu = await openPanel(page);
  await expect(menu.getByRole('button', { name: 'Rules' })).toBeVisible();
  await expect(menu.getByRole('button', { name: /sound/ })).toBeVisible();
  await expect(menu.getByRole('button', { name: `Options for ${bo.name}` })).toBeVisible();
  await menu.getByRole('button', { name: 'Favorite' }).click();
  await expect
    .poll(async () => {
      const c: AppCatalog = await (await page.request.get('/api/app/catalog?for=chat')).json();
      return c.sections?.[0];
    })
    .toEqual({ id: 'favorites', title: 'Favorites', games: ['four-in-a-row'] });
  await expect(menu.getByRole('button', { name: 'Share' })).toHaveCount(0);
  app.says.turnDone = 'sent';
  await menu.getByRole('button', { name: 'Forfeit' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Forfeit' }).click();
  const over = await app.find('turnDone', (t) => t.reason === 'over');
  expect(over.table.subcaption).toBe(`${bo.name} won by forfeit`);
  await button(page, 'Rematch').click();
  const again = await app.find('turnDone', (t) => t.reason === 'rematch');
  expect(again.table.subcaption).toBe(`${ada} wants a rematch`);
  await expect(button(page, 'Send again')).toBeVisible();

  expect(JSON.stringify(app.heard)).not.toContain('"state"');
  expect(errors).toEqual([]);
  await bo.api.dispose();
});

test('lets a guest start a chat game for a group', async ({ page, baseURL }) => {
  const app = await nativeApp(page, baseURL!);
  await page.goto('/chat/crazy-eights?players=3');
  await app.find('sessionChanged', (s) => s.id === null);
  await page.getByRole('link', { name: 'Sign in' }).click();
  const out = await app.find('openApp');
  expect(out.path).toMatch(/^\/signin\?next=/);
  await expect(page).toHaveURL(/\/chat\/crazy-eights/);

  const gus = unique('gus');
  await page.getByRole('textbox').first().fill(gus);
  await button(page, 'Start game').click();
  await page.waitForURL(/\/table\//);
  await app.find('sessionChanged', (s) => s.name === gus && s.guest);
  const { table } = await app.find('table');
  expect(table).toMatchObject({ status: 'waiting', invite: true, match: null });
  expect((await read(page.request, table.id)).invitation?.players).toBe(3);
  expect(await (await page.request.get('/api/tables')).json()).toHaveLength(1);

  await expect(page.getByLabel('Invite link')).toHaveCount(0);
  await button(page, 'Send invite').click();
  expect(await app.find('share')).toMatchObject({ table: table.id });
  await expect(button(page, 'Send again')).toBeVisible();
  const menu = await openPanel(page);
  await menu.getByRole('button', { name: 'Rules' }).click();
  await expect(page.getByRole('dialog', { name: 'How to play' })).toBeVisible();
  expect(await app.tell('back')).toBe(true);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await button(page, /Cancel invite|Close table/).click();
  await app.find('close');
});

test('explains what the app cannot show', async ({ page, baseURL }) => {
  const app = await nativeApp(page, baseURL!);
  await page.goto('/table/missing');
  await app.find('unavailable', (u) => u.reason === 'closed');
  const catalog: AppCatalog = await (await page.request.get('/api/app/catalog')).json();
  const outside = catalog.games.find((g) => !g.chat)!;
  await page.goto(`/chat/${outside.slug}`);
  await app.find('unavailable', (u) => u.reason === 'notInApp');

  const g = await excluded(page.request);
  await page.goto(`/chat/${g.slug}`);
  const gone = await app.find('unavailable', (u) => u.message.includes('in the app'));
  expect(gone).toEqual({ reason: 'notInApp', message: "This game isn't available in the app." });
  await button(page, 'Go back').click();
  await app.find('close');
});

test('leaves navigation, sharing, and notifications to the app @phone', async ({
  page,
  baseURL,
}) => {
  const app = await nativeApp(page, baseURL!, 'app');
  await signIn(page.request, unique('cy'));

  await page.goto('/play/tic-tac-toe?mode=local');
  await app.find('ready');
  await app.find('route', (r) => r.canGoBack && r.title === 'Tic Tac Toe');
  expect(app.all('orientation')).toEqual([]);
  await expect(page.locator('.topbar a.back')).toHaveCount(0);
  expect(await fits(page)).toBe(true);

  await (await gameAction(page, 'Share')).click();
  await button(page, 'Share link').click();
  expect(await app.find('share')).toMatchObject({ url: `${baseURL}/play/tic-tac-toe` });
  if (await page.getByRole('dialog').count()) {
    expect(await app.tell('back')).toBe(true);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  expect(await app.tell('back')).toBe(true);
  await expect(page.locator('.entry')).toBeVisible();
  await app.find('route', (r) => r.path === '/play/tic-tac-toe' && !r.canGoBack);
  expect(await app.tell('back')).toBe(false);

  expect(await app.tell('navigate', { path: 'https://example.com/' })).toBe(false);
  expect(await app.tell('navigate', { path: '/play/above-your-eyes?mode=local' })).toBe(true);
  await app.find('orientation', (o) => o.turns === true);
  await app.find('route', (r) => r.path.startsWith('/play/above') && r.canGoBack);
  await app.tell('back');
  await app.find('orientation', (o) => o.turns === false);
  await expect(page).toHaveURL('/play/tic-tac-toe');

  await app.tell('navigate', { path: '/tables' });
  await expect(page.getByRole('heading', { name: 'No games waiting' })).toBeVisible();

  await app.tell('navigate', { path: '/account?delete=1' });
  await expect(page.getByRole('heading', { name: 'Delete your account?' })).toBeInViewport();
  const alerts = page.getByRole('switch', { name: 'Notifications' });
  await alerts.click();
  await app.find('enablePush');
  await expect(alerts).toBeChecked();
  await app.find('badge', (b) => b.count === 0);
  app.says.push = 'blocked';
  await app.tell('push', { state: 'blocked' });
  await expect(alerts).toBeDisabled();
});

test('offers notifications at a table inside the app @phone', async ({ page, baseURL }) => {
  const app = await nativeApp(page, baseURL!, 'app');
  await signIn(page.request, unique('eve'));
  const bo = await other(baseURL!);
  const t = await post(bo.api, '/tables', { game: 'four-in-a-row', preset: 'chat' });
  await post(bo.api, `/matches/${t.match!.id}/moves`, { move: ['drop', 3], seq: 0 });
  await post(page.request, `/tables/${t.id}/join`);
  await page.goto(`/table/${t.id}`);
  const offer = page.getByRole('complementary', { name: 'Notifications' });
  await expect(offer.getByText('Get notified about invites and your turn')).toBeVisible();
  expect(await fits(page)).toBe(true);
  app.says.enable = 'off';
  await offer.getByRole('button', { name: 'Turn on' }).click();
  await expect(offer.getByRole('alert')).toHaveText("Couldn't turn them on. Try again.");
  app.says.enable = 'on';
  await offer.getByRole('button', { name: 'Turn on' }).click();
  await expect(offer.getByText('Notifications are on.')).toBeVisible();
  expect(app.all('enablePush')).toHaveLength(2);

  // After a move, only the menu shares the table's link.
  await cell(page, 4).click();
  await expect.poll(async () => (await read(page.request, t.id)).match?.observation.seq).toBe(2);
  await expect(page.locator('.play-below').getByRole('button')).toHaveCount(0);
  const menu = await openPanel(page);
  await menu.getByRole('button', { name: 'Share table link' }).click();
  expect(await app.find('share')).toMatchObject({
    table: t.id,
    url: `${baseURL}/t/${t.id}/${t.match!.id.slice(0, 3)}2`,
  });
  await bo.api.dispose();
});

test('lists turns waiting and hides what the app leaves out', async ({ page, baseURL }) => {
  const app = await nativeApp(page, baseURL!, 'app', ['route', 'close']);
  await signIn(page.request, unique('dee'));
  const bo = await other(baseURL!);
  const t = await post(bo.api, '/tables', { game: 'four-in-a-row', preset: 'chat' });
  await post(bo.api, `/matches/${t.match!.id}/moves`, { move: ['drop', 3], seq: 0 });
  await post(page.request, `/tables/${t.id}/join`);

  await page.goto('/tables');
  await expect(page.getByRole('heading', { name: 'Your turn' })).toBeVisible();
  await page.locator(`a[href="/table/${t.id}"]`).click();
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  // Outside a chat the table keeps its usual layout.
  await expect(turn(page)).toHaveText('Your turn. Drop a token.');
  await expect(turn(page)).not.toHaveAttribute('data-whose');
  const menu = await openPanel(page);
  await expect(menu.getByRole('heading', { name: /This table/ })).toBeVisible();
  await closePanel(page);

  await page.goto('/make');
  await expect(page.getByText("This page isn't available in the app.")).toBeVisible();
  await page.goto('/');
  await expect(page.locator('a[href^="/play/"]').first()).toBeVisible();
  await expect(page.locator('.topbar a')).toHaveCount(0);
  expect(app.all('sessionChanged')).toEqual([]);
  await bo.api.dispose();
});

test('ignores a host from another origin', async ({ page }) => {
  const app = await nativeApp(page, 'https://zolvery.com');
  await page.goto('/play/tic-tac-toe');
  await expect(page.locator('.topbar a.back')).toBeVisible();
  expect(app.heard).toEqual([]);
});

test('keeps the Android app to the same games in the usual layout @phone', async ({
  page,
  baseURL,
}) => {
  const g = await excluded(page.request);
  await signIn(page.request, unique('eve'));
  const me = await idOf(page.request);
  for (const slug of [g.slug, 'chess'])
    await post(page.request, `/favorites/${slug}`, { account: me, on: true });
  const bo = await other(baseURL!);
  const games: GameSummary[] = await (await page.request.get('/api/games')).json();
  let table: Table | null = null;
  for (const x of games.filter((x) => !x.app && !x.ownerId && x.manifest.seats.max > 1)) {
    const r = await bo.api.post('/api/tables', { data: { game: x.slug, direct: false } });
    if (r.ok()) {
      table = await r.json();
      break;
    }
  }

  const asked = page.waitForRequest('**/api/games?app=android');
  await page.goto('/?favorites=1&shell=android');
  await asked;
  await expect(page.locator('a[href="/play/chess"]').first()).toBeVisible();
  await expect(page.locator(`a[href^="/play/${g.slug}"]`)).toHaveCount(0);
  await expect(page.locator('.topbar')).toBeVisible();

  await page.goto('/');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByLabel('Search games').fill(g.manifest.name);
  await expect(page).toHaveURL(/q=/);
  await expect(page.locator('main a[href^="/play/"], main .notice').first()).toBeVisible();
  await expect(page.locator(`a[href^="/play/${g.slug}"]`)).toHaveCount(0);

  const paths = [`/play/${g.slug}`, `/boards/${g.slug}`, `/archive/${g.slug}`, `/embed/${g.slug}`];
  if (table) paths.push(`/table/${table.id}`, `/t/${table.id}`);
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByText("This game isn't available in the app.")).toBeVisible();
    if (!path.startsWith('/embed/')) await expect(page.locator('.topbar a.back')).toBeVisible();
    await expect(page.locator('main a, .notice a')).toHaveText(['See all games']);
  }
  await page.goto('/make');
  await expect(page.getByText("This page isn't available in the app.")).toBeVisible();
  await bo.api.dispose();
});

const duel = (name: string) => `import { Board, Button, defineGame, type ViewProps } from 'zolvery';
export const game = defineGame({
  name: '${name}',
  seats: 2,
  setup: () => ({ n: 0 }),
  turn: (s) => s.n % 2,
  moves: { tap(s) { s.n++; } },
  end: (s) => (s.n >= 4 ? { winners: [0] } : null),
  bot: () => ['tap'],
});
export default function View({ state, move, myTurn }: ViewProps<typeof game>) {
  return (
    <Board>
      <p>Taps: {state.n}</p>
      <Button primary disabled={!myTurn} onClick={() => move('tap')}>Tap</Button>
    </Board>
  );
}`;

/** The page explains itself and offers nothing but a way back. */
async function onlyBack(page: Page, app: Awaited<ReturnType<typeof nativeApp>>, what: string) {
  await expect(page.getByText(`This ${what} isn't available in the app.`)).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.locator('a')).toHaveCount(0);
  await expect(page.getByRole('button')).toHaveText(['Go back']);
  const told = await app.find('unavailable');
  expect(told).toEqual({
    reason: 'notInApp',
    message: `This ${what} isn't available in the app.`,
  });
  await button(page, 'Go back').click();
  await app.find('close');
  expect(app.all('openOutside')).toEqual([]);
  expect(app.all('openApp')).toEqual([]);
  app.heard.length = 0;
}

test('keeps the editor and maker games out of the app', async ({ page, baseURL, browser }) => {
  test.slow();
  await maker(page, baseURL!);
  const me = await idOf(page.request);
  const name = unique('Hidden');
  const made = await publish(page, listable(duel(name)));
  const shared = await release(page, listable(source(unique('Private'))));
  for (const slug of [made.slug, 'chess'])
    await post(page.request, `/favorites/${slug}`, { account: me, on: true });
  const open = (api: APIRequestContext) =>
    post(api, '/tables', { game: made.slug, pace: 'unhurried' });
  const bo = await other(baseURL!);
  const past = await open(page.request);
  const { match } = await post(bo.api, `/tables/${past.id}/join`);
  await post(bo.api, `/tables/${past.id}/forfeit`, { match: match!.id });
  const mine = await open(page.request);
  const theirs = await open(bo.api);
  await post(bo.api, `/tables/${theirs.id}/invite`, { player: me });
  const invited = (p: Page) => p.getByRole('button', { name: `Decline ${bo.name}'s invitation` });

  // The website shows all of it.
  const web = await browser.newContext({
    baseURL,
    storageState: await page.context().storageState(),
  });
  const site = await web.newPage();
  await site.goto(`/players/${me}`);
  await expect(site.getByRole('heading', { name: /Games made/ })).toBeVisible();
  await site.goto('/account');
  await expect(site.getByRole('heading', { name: /Unranked games/ })).toBeVisible();
  await site.goto('/tables');
  await expect(site.locator(`a[href="/table/${mine.id}"]`)).toBeVisible();
  await expect(invited(site)).toBeVisible();
  await site.goto('/play/chess');
  await expect(site.getByRole('complementary', { name: 'Invitation' })).toBeVisible();
  await (await gameAction(site, 'Share')).click();
  await expect(button(site, 'Embed on a website')).toBeVisible();
  await web.close();

  const app = await nativeApp(page, baseURL!, 'app');
  await page.addInitScript(
    (slugs) => {
      if (window === window.top) localStorage.setItem('zolvery.recent', JSON.stringify(slugs));
    },
    [made.slug, 'chess'],
  );
  const links = page.locator(
    [
      '/make',
      '/review',
      '/moderation',
      `/play/${made.slug}`,
      `/play/${shared.slug}`,
      `/table/${mine.id}`,
      `/table/${theirs.id}`,
    ]
      .map((p) => `a[href^="${p}"]`)
      .join(', '),
  );
  const loaded = (path: string) => page.waitForResponse((r) => r.url().includes(`/api${path}`));

  for (const path of ['/', '/?all=1', '/?favorites=1']) {
    const asked = path === '/' ? [loaded('/tables'), loaded('/table-invites')] : [];
    await page.goto(path);
    await Promise.all(asked);
    await expect(page.locator('a[href^="/play/chess"]').first()).toBeVisible();
    await expect(links).toHaveCount(0);
    await expect(invited(page)).toHaveCount(0);
  }
  await page.goto(`/?q=${name}`);
  await expect(page.getByRole('heading', { name: 'No games found' })).toBeVisible();
  await page.goto('/tables');
  await expect(page.getByRole('heading', { name: 'No games waiting' })).toBeVisible();
  await page.goto(`/players/${me}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: /Games made/ })).toHaveCount(0);
  const history = loaded(`/players/${me}/matches?casual=1`);
  await page.goto('/account');
  expect((await (await history).json()).played).toBe(0);
  await expect(page.getByRole('link', { name: 'View public profile' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Unranked games/ })).toHaveCount(0);
  await expect(links).toHaveCount(0);

  const asked = [loaded('/games?app=ios'), loaded('/table-invites')];
  await page.goto('/play/chess');
  await Promise.all(asked);
  await expect(page.locator('.entry')).toBeVisible();
  await openPanel(page);
  await expect(links).toHaveCount(0);
  await closePanel(page);
  await expect(page.getByRole('complementary', { name: 'Invitation' })).toHaveCount(0);
  await (await gameAction(page, 'Share')).click();
  await expect(button(page, 'Share link')).toBeVisible();
  await expect(button(page, 'Embed on a website')).toHaveCount(0);

  for (const path of [
    '/make',
    `/make/${made.id}`,
    `/review/submit/${made.id}`,
    `/review/${made.id}`,
    '/join/abc',
    '/invite/abc',
    '/account/makers',
    '/moderation',
    '/boards/chess/content',
  ]) {
    await page.goto(path);
    await onlyBack(page, app, 'page');
  }
  const entry = '12345678-1234-1234-1234-123456789abc';
  await page.route(`**/api/entries/${entry}`, (r) =>
    r.fulfill({ json: { id: entry, link: entry, game: made.slug } }),
  );
  for (const path of [
    `/play/${made.slug}`,
    `/play/${made.slug}?mode=local`,
    `/play/${shared.slug}`,
    `/boards/${made.slug}`,
    `/archive/${made.slug}`,
    `/embed/${made.slug}`,
    `/chat/${made.slug}`,
    `/e/${entry}`,
    `/table/${mine.id}`,
    `/t/${theirs.id}`,
  ]) {
    await page.goto(path);
    await onlyBack(page, app, 'game');
  }
  // Opening a link from inside the app is no way around it.
  await page.goto('/tables');
  await app.find('route', (r) => r.path === '/tables');
  await app.tell('navigate', { path: `/play/${made.slug}` });
  await onlyBack(page, app, 'game');
  expect((await read(bo.api, theirs.id)).players).toHaveLength(1);

  await cleanUp(page);
  await bo.api.dispose();
});

test('offers only a way back from an excluded game in the app', async ({ page, baseURL }) => {
  const g = await excluded(page.request);
  await signIn(page.request, unique('fay'));
  const me = await idOf(page.request);
  for (const slug of [g.slug, 'chess'])
    await post(page.request, `/favorites/${slug}`, { account: me, on: true });
  const app = await nativeApp(page, baseURL!, 'app');
  await page.goto('/?all=1');
  await expect(page.locator('a[href^="/play/chess"]').first()).toBeVisible();
  const games: GameSummary[] = await (await page.request.get('/api/games')).json();
  const out = new Set(games.filter((x) => !x.app).map((x) => x.slug));
  const shown = await page
    .locator('a[href^="/play/"]')
    .evaluateAll((all) => all.map((a) => a.getAttribute('href')!.split(/[/?]/)[2]));
  expect(shown.filter((s) => out.has(s))).toEqual([]);
  await page.goto('/?favorites=1');
  await expect(page.locator('a[href^="/play/chess"]').first()).toBeVisible();
  await expect(page.locator(`a[href^="/play/${g.slug}"]`)).toHaveCount(0);
  for (const path of [`/play/${g.slug}`, `/boards/${g.slug}`, `/archive/${g.slug}`]) {
    await page.goto(path);
    await onlyBack(page, app, 'game');
  }
});

test('shows no paid plans in the app', async ({ page, baseURL }) => {
  await signIn(page.request, unique('gil'));
  await nativeApp(page, baseURL!, 'app');
  const plans = page.locator('a[href^="/plans"]');
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Terms' })).toBeVisible();
  await expect(plans).toHaveCount(0);
  await page.goto('/account');
  await expect(page.getByRole('link', { name: 'View public profile' })).toBeVisible();
  await expect(plans).toHaveCount(0);
  await page.goto('/play/chess?mode=online');
  await expect(page.locator('.entry')).toBeVisible();
  await expect(page.getByText(/Zolvery Pro/)).toHaveCount(0);
  await page.goto('/plans');
  await expect(page.getByRole('heading', { name: 'Nothing here' })).toBeVisible();
});
