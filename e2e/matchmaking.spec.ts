import {
  type APIRequestContext,
  type Browser,
  expect,
  type Page,
  type TestInfo,
  test,
} from '@playwright/test';
import {
  ANY_MATCH,
  type MatchSearch,
  type MatchWishes,
  type Table,
  TERMS_VERSION,
} from 'zolvery/platform';
import { billingServer } from './billing-server';
import { choose, fits, idOf, ON_WEB, signIn, unique } from './people';

// Players in one test would be matched with those of another.
test.describe.configure({ mode: 'serial' });

let s: Awaited<ReturnType<typeof billingServer>>;
const cleanup: (() => unknown)[] = [];
let errors: string[] = [];
test.beforeAll(async () => {
  s = await billingServer({ ZOLVERY_FLAGS: 'zolvery-matchmaking' });
});
test.afterAll(() => s?.close());
test.afterEach(async () => {
  for (const f of cleanup.splice(0).reverse()) await f();
  const seen = errors;
  errors = [];
  expect(seen).toEqual([]);
});

async function post(api: APIRequestContext, path: string, data: object = {}) {
  const r = await api.post(`/api${path}`, { data, headers: ON_WEB });
  expect(r.ok(), await r.text()).toBe(true);
  return r.json();
}
const get = async <T>(api: APIRequestContext, path: string): Promise<T> =>
  (await api.get(`/api${path}`, { headers: ON_WEB })).json();

async function visitor(browser: Browser, info: TestInfo) {
  const { viewport, isMobile, hasTouch, userAgent } = info.project.use;
  const context = await browser.newContext({
    baseURL: s.url,
    viewport,
    isMobile,
    hasTouch,
    userAgent,
    serviceWorkers: 'block',
  });
  cleanup.push(() => context.close());
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
}

async function player(browser: Browser, info: TestInfo, name: string) {
  const page = await visitor(browser, info);
  const who = unique(name);
  await signIn(page.request, who);
  cleanup.push(() => page.request.post('/api/matchmaking/leave', { data: {}, headers: ON_WEB }));
  return {
    page,
    name: who,
    id: await idOf(page.request),
    look: (w: Partial<MatchWishes>): Promise<MatchSearch> =>
      post(page.request, '/matchmaking', { ...ANY_MATCH, ...w }),
    search: () => get<MatchSearch>(page.request, '/matchmaking'),
  };
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const heading = (page: Page, name: string) => page.getByRole('heading', { name });
const soon = { timeout: 15_000 };

test('stays hidden while the flag is off', async ({ page }) => {
  await signIn(page.request, unique('ada'));
  expect((await page.request.get('/api/matchmaking', { headers: ON_WEB })).status()).toBe(404);
  await page.goto('/play/mancala?mode=online');
  await expect(button(page, 'Open a table')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Find players' })).toHaveCount(0);
});

test('asks visitors and guests to sign in', async ({ browser }, info) => {
  const page = await visitor(browser, info);
  const find = page.getByRole('link', { name: 'Find players' });
  await page.goto('/');
  await find.click();
  await expect(page.getByText('Sign in to find players')).toBeVisible();
  await page.goto('/play/mancala?mode=online');
  await expect(find).toHaveCount(1);

  await post(page.request, '/tables/guest', {
    name: unique('gus'),
    terms: TERMS_VERSION,
    game: 'chess',
  });
  await page.reload();
  await expect(page.getByRole('link', { name: 'Create an account' }).first()).toBeVisible();
  await expect(find).toHaveCount(1);
  await find.click();
  await expect(page.getByText('Sign in to find players')).toBeVisible();
});

test('two players find each other and play @phone', async ({ browser }, info) => {
  const a = await player(browser, info, 'ada');
  const b = await player(browser, info, 'bo');

  await a.page.goto('/');
  await a.page.getByRole('link', { name: 'Find players' }).click();
  await expect(heading(a.page, 'Find someone to play with')).toBeVisible();
  await a.page.getByRole('group', { name: 'Players' }).getByRole('button', { name: '2' }).click();
  await choose(a.page, 'Your level', 'casual');
  expect(await fits(a.page)).toBe(true);

  await button(a.page, /Any game/).click();
  const picker = a.page.getByRole('dialog', { name: 'Choose games' });
  await picker.getByRole('searchbox').fill('mancala');
  const row = picker.getByRole('button', { name: /^Mancala/ });
  await row.click();
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await picker.getByRole('button', { name: 'Done' }).click();
  await expect(a.page.getByRole('list', { name: 'Chosen games' })).toContainText('Mancala');
  await button(a.page, 'Find players').click();
  await expect(heading(a.page, 'Looking for players')).toBeVisible();
  expect((await a.search()).wishes).toMatchObject({ games: ['mancala'], skill: 'casual' });
  expect(await fits(a.page)).toBe(true);

  // Something to play meanwhile.
  await a.page.getByRole('link', { name: /Practice against the computer/ }).click();
  await expect(a.page.locator('.game-frame[data-ready]')).toBeVisible();
  await expect(a.page.getByRole('complementary', { name: 'Finding players' })).toBeVisible();

  await b.page.goto('/play/mancala?mode=online');
  await b.page.getByRole('link', { name: 'Find players' }).click();
  await expect(b.page.getByRole('list', { name: 'Chosen games' })).toContainText('Mancala');
  await button(b.page, 'Find players').click();

  const offer = a.page.getByRole('dialog', { name: 'Players found' });
  await expect(offer).toContainText('Mancala', soon);
  await expect(offer).not.toContainText(b.name);
  await button(b.page, 'Accept').click();
  await expect(b.page.getByText('Waiting for 1 more player')).toBeVisible();
  await expect(offer).toContainText('1 of 2 ready', soon);
  await offer.getByRole('button', { name: 'Accept' }).click();

  for (const p of [a, b]) {
    await expect(p.page).toHaveURL(/\/table\//, soon);
    await expect(p.page.locator('.game-frame[data-ready]')).toBeVisible();
  }
  const { state } = await a.search();
  if (state.kind !== 'matched') throw new Error('Not matched');
  const table = await get<Table>(a.page.request, `/tables/${state.table}`);
  expect(table).toMatchObject({ game: 'mancala', matched: true, direct: false });

  await post(b.page.request, `/tables/${table.id}/forfeit`, { match: table.match!.id });
  await a.page.getByRole('link', { name: 'Find new players' }).click();
  await expect(a.page.getByRole('list', { name: 'Chosen games' })).toContainText('Mancala');
});

test('a declined match keeps the other player looking', async ({ browser }, info) => {
  const a = await player(browser, info, 'ada');
  const b = await player(browser, info, 'bo');
  await a.look({ games: ['chess'] });
  await a.page.goto('/find-players');
  await expect(heading(a.page, 'Looking for players')).toBeVisible();
  await b.look({ games: ['chess'] });
  await b.page.goto('/find-players');
  await button(b.page, 'Decline').click();
  await expect(heading(b.page, 'Find someone to play with')).toBeVisible();
  await expect(a.page.getByText('You kept your place in line')).toBeVisible(soon);

  await button(a.page, 'Change').click();
  await a.page.getByRole('switch', { name: 'Turn-based is fine too' }).check();
  await button(a.page, 'Save changes').click();
  await expect(a.page.getByText('Live or turn-based')).toBeVisible();
  await button(a.page, 'Stop looking').click();
  await expect(heading(a.page, 'Find someone to play with')).toBeVisible();
  expect((await a.search()).state.kind).toBe('idle');
});

test('seats three players at one table', async ({ browser }, info) => {
  const all = await Promise.all(['ada', 'bo', 'cy'].map((n) => player(browser, info, n)));
  for (const p of all) await p.look({ games: ['branch-line'], sizes: ['few'] });
  await Promise.all(all.map((p) => p.page.goto('/find-players')));
  for (const p of all) await button(p.page, 'Accept').click();
  for (const p of all) await expect(p.page).toHaveURL(/\/table\//, soon);
  const { state } = await all[0].search();
  expect(state).toMatchObject({ kind: 'matched', game: { slug: 'branch-line' } });
  if (state.kind === 'matched') expect(state.others).toHaveLength(2);
});

test('starts a turn-based match at once @phone', async ({ browser }, info) => {
  const a = await player(browser, info, 'ada');
  const b = await player(browser, info, 'bo');
  const c = await player(browser, info, 'cy');
  await post(c.page.request, `/blocks/${a.id}`, { blocked: true });
  await c.look({ games: ['checkers'], pace: 'unhurried' });

  await a.page.goto('/find-players?game=checkers');
  await button(a.page, /^Turn-based/).click();
  await button(a.page, 'Find players').click();
  await expect(a.page.getByText('You can close Zolvery')).toBeVisible();
  await a.page.goto('/tables');
  await expect(a.page.getByRole('link', { name: 'Looking for players' })).toBeVisible();

  await post(c.page.request, '/matchmaking/leave');
  await b.page.goto('/find-players?game=checkers&pace=unhurried');
  await button(b.page, 'Find players').click();
  await expect(b.page).toHaveURL(/\/table\//, soon);

  await a.page.reload();
  const found = a.page.getByRole('complementary', { name: 'Players found' });
  await expect(found).toContainText(b.name);
  await found.getByRole('button', { name: 'Play' }).click();
  await expect(a.page).toHaveURL(b.page.url());
});
