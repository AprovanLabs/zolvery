import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { choose, gameAction, idOf, listen, signIn, startGame, toSetup, unique } from './people';
import { allowed, move, posthog } from './posthog';

/** Offers analytics on the shared test server, which keeps it off. */
async function offer(context: BrowserContext, more: object = {}) {
  const ph = await posthog(context);
  await allowed(context);
  // That server's content security policy keeps PostHog out.
  await context.route(
    (u) => u.hostname === '127.0.0.1' && !u.pathname.startsWith('/api/'),
    async (route) => {
      if (route.request().resourceType() !== 'document') return route.fallback();
      const res = await route.fetch();
      const { 'content-security-policy': _, ...headers } = res.headers();
      await route.fulfill({ response: res, headers });
    },
  );
  await context.route('**/api/session', async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.analytics = {
      token: 'phc_e2e',
      host: 'https://us.i.posthog.com',
      consent: 'ask',
      replay: 0,
    };
    await route.fulfill({ response: res, json: body });
  });
  await context.route('**/api/privacy', async (route) => {
    const res = await route.fetch();
    await route.fulfill({
      response: res,
      json: { ...(await res.json()), analytics: 'ask', ...more },
    });
  });
  const first = async (event: string) => {
    await ph.seen(event);
    return ph.named(event)[0].properties;
  };
  return { ...ph, first };
}

const column = (page: Page, col: number) =>
  page.frameLocator('iframe').getByRole('button', { name: new RegExp(`^Column ${col}, row 3,`) });

test('describes visits, browsing, and matches @phone', async ({ page, context }) => {
  test.setTimeout(60_000);
  const ph = await offer(context);
  await listen(page, true);
  await page.goto('/?q=zzsecret&category=board');
  expect(await ph.first('visit started')).toMatchObject({
    route: '/',
    visits: 1,
    account: 'anonymous',
    plan: 'none',
    paid: false,
    platform: 'web',
    tenure: 'new',
  });
  expect(await ph.first('browsed')).toMatchObject({ searched: true, category: 'board' });

  await move(page, '/play/four-in-a-row?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await (await gameAction(page, 'Share')).click();
  await page.getByRole('button', { name: 'Share link' }).click();
  await page.keyboard.press('Escape');
  expect(await ph.first('link shared')).toMatchObject({
    kind: 'game',
    how: 'sent',
    game: 'four-in-a-row',
  });
  await column(page, 1).click();
  const started = await ph.first('game started');
  expect(started).toMatchObject({
    game: 'four-in-a-row',
    mode: 'local',
    category: 'board',
    tag: 'in-a-row',
    tags: ['in-a-row', 'classic'],
    opponents: 'bots',
    bots: 1,
    seats: 2,
    ranked: false,
    again: false,
  });
  expect(started.bot_strength).toMatch(/easy|medium|hard/);
  expect(typeof started.has_leaderboard).toBe('boolean');
  expect(started.open_ms).toBeGreaterThan(0);

  await toSetup(page);
  expect(await ph.first('game left')).toMatchObject({ opponents: 'bots', moves: 1 });
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete (document as any).visibilityState;
  });
  expect(await ph.first('visit ended')).toMatchObject({ games_started: 1, games_finished: 0 });
  expect(ph.text()).not.toContain('zzsecret');
});

test('describes online matches and signing in', async ({ page, context, browser, baseURL }) => {
  test.setTimeout(60_000);
  const ph = await offer(context);
  await page.goto('/');
  await ph.seen('visit started');
  const ada = unique('ada');
  const bo = unique('bo');
  await signIn(page.request, ada);
  const other = await browser.newContext({ baseURL });
  await signIn(other.request, bo);
  const post = async (api: typeof page.request, path: string, data: object) =>
    (await api.post(`/api${path}`, { data })).json();
  const t = await post(page.request, '/tables', {
    game: 'four-in-a-row',
    pace: 'unhurried',
    players: 2,
  });
  await post(other.request, `/tables/${t.id}/join`, {});
  const now = await (await page.request.get(`/api/tables/${t.id}`)).json();
  const mover =
    now.match.observation.me === now.match.observation.turn[0] ? page.request : other.request;
  await post(mover, `/matches/${now.match.id}/moves`, { move: ['drop', 0], seq: 0 });

  await page.goto(`/table/${t.id}`);
  expect(await ph.first('signed in')).toMatchObject({ from: 'anonymous', account: 'account' });
  expect(await ph.first('game resumed')).toMatchObject({
    game: 'four-in-a-row',
    mode: 'online',
    pace: 'turn_based',
    opponents: 'people',
    hosting: 'server',
    category: 'board',
    route: '/table/:id',
  });
  await post(other.request, `/tables/${t.id}/forfeit`, { match: now.match.id });
  expect(await ph.first('game finished')).toMatchObject({ outcome: 'won', pace: 'turn_based' });
  for (const secret of [t.id, now.match.id, ada, bo, await idOf(page.request)])
    expect(ph.text()).not.toContain(secret);
  await other.close();
});

test('describes ratings with the traits of the game', async ({ page, context }) => {
  test.setTimeout(60_000);
  const ph = await offer(context);
  await signIn(page.request, unique('rater'));
  await page.goto('/play/tic-tac-toe');
  await ph.seen('visit started');
  await choose(page, 'Opponent', 'person');
  await startGame(page);
  for (const [r, c] of [
    [1, 1],
    [2, 1],
    [1, 2],
    [2, 2],
    [1, 3],
  ])
    await page
      .frameLocator('iframe')
      .getByRole('button', { name: new RegExp(`Row ${r}, column ${c}`) })
      .click();
  expect(await ph.first('rating asked')).toMatchObject({ game: 'tic-tac-toe', category: 'board' });
  await page
    .getByRole('region', { name: 'Rate this game' })
    .getByRole('button', { name: 'Like', exact: true })
    .click();
  expect(await ph.first('game rated')).toMatchObject({
    game: 'tic-tac-toe',
    rating: 'like',
    source: 'prompt',
    category: 'board',
    account: 'account',
  });
});

test('the privacy page describes totals only while they are sent @phone', async ({
  page,
  context,
}) => {
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy at Zolvery' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'How games are played' })).toHaveCount(0);
  await offer(context, { insights: true });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'How games are played' })).toBeVisible();
  await expect(page.getByText('whether you won, lost, or drew')).toBeVisible();
  await expect(page.getByText('whether you liked or disliked a game you rated')).toBeVisible();
  await expect(page.getByText('how many keep each game as a favorite')).toBeVisible();
  await expect(page.getByText('until at least five players are behind them')).toBeVisible();
  await expect(page.getByText('Totals for all of Zolvery together')).toBeVisible();
  await expect(page.getByText('games started from a chat')).toHaveCount(0);
  await context.unroute('**/api/privacy');
  await context.route('**/api/privacy', (route) =>
    route.fulfill({
      json: { contact: null, insights: true, insightsPlatforms: true, insightsPlans: true },
    }),
  );
  await page.reload();
  await expect(page.getByText('games started from a chat')).toBeVisible();
  await expect(page.getByText('separately for each plan')).toBeVisible();
  await expect(
    page.getByText('kept apart from the identifier described under New features'),
  ).toBeVisible();
});
