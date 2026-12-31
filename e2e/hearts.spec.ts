import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
  request,
  test,
} from '@playwright/test';
import type { Observation } from 'zolvery';
import type { MoveReply, Table } from 'zolvery/platform';
import { legal, type View as Seen } from '../games/hearts/rules';
import { boardsServer } from './boards-server';
import { reconfigure } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/hearts?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const hand = game.getByRole('group', { name: 'Your hand' });
  const cards = hand.getByRole('button');
  await expect(cards).toHaveCount(13);
  return { game, hand, cards, errors, status: game.getByRole('status') };
}

const cleanup: (() => unknown)[] = [];
test.afterEach(async () => {
  for (const f of cleanup.splice(0).reverse()) await f();
});

// Cards overlap, so press the corner that shows.
const tap = (card: Locator) => card.click({ position: { x: 10, y: 30 } });

test('passes and plays Hearts against bots @phone', async ({ page, isMobile }) => {
  const { game, hand, cards, errors, status } = await open(page);
  expect(
    await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  await expect(game.locator('.z-seat')).toHaveCount(4);
  // Phones split the hand in two so every card is easy to tap.
  const spots = await cards.evaluateAll((els) =>
    (els as HTMLElement[]).map((el) => ({ x: el.offsetLeft, y: el.offsetTop })),
  );
  expect(new Set(spots.map((s) => s.y)).size).toBe(isMobile ? 2 : 1);
  for (const [i, s] of spots.entries())
    if (spots[i + 1]?.y === s.y)
      expect(spots[i + 1].x - s.x).toBeGreaterThanOrEqual(isMobile ? 38 : 30);
  await expect(status).toHaveText('Choose three cards to pass left.');

  const pass = game.getByRole('button', { name: /^Pass left/ });
  await expect(pass).toBeDisabled();
  for (const i of [0, 4, 8]) await tap(cards.nth(i));
  await expect(cards.nth(4)).toHaveAttribute('aria-pressed', 'true');
  await expect(pass).toBeEnabled();
  await game
    .getByRole('button', { name: /^Keep / })
    .first()
    .click();
  await expect(status).toHaveText('Choose 1 more.');
  await tap(cards.nth(0));
  if (isMobile) await pass.tap();
  else await pass.press('Enter');

  const playable = hand.locator('button:enabled');
  await expect(playable.first()).toBeVisible({ timeout: 10_000 });
  if (!isMobile) await expect(playable.first()).toBeFocused();
  await expect(hand.locator('.z-card')).toHaveCount(13);
  await expect(game.getByText('From Bot 3')).toBeVisible();
  await expect(hand.locator('button:disabled')).not.toHaveCount(0);

  if (isMobile) await tap(playable.first());
  else await page.keyboard.press('Enter');
  await expect(hand.locator('.z-card')).toHaveCount(12);
  await expect(game.getByRole('img', { name: /^You: / })).toBeVisible();
  await expect(game.getByRole('group', { name: 'Last trick' })).toBeVisible();
  await expect(status).toContainText('took');

  await expect(playable.first()).toBeVisible({ timeout: 10_000 });
  if (!isMobile) await expect(playable.first()).toBeFocused();
  expect(errors).toEqual([]);
});

test('offers shorter Hearts matches', async ({ page }) => {
  const { game, errors } = await open(page);
  await expect(game.getByText('Hand 1 · Game to 100')).toBeVisible();
  await reconfigure(page, 'Length', 'short');
  await expect(game.getByText('Hand 1 · Game to 50')).toBeVisible();
  await reconfigure(page, 'Length', 'single');
  await expect(game.getByText('One hand')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Hearts at an online table', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const s = await boardsServer();
  cleanup.push(s.close);
  const people = ['Ada', 'Bo', 'Cy', 'Di'];
  const apis: APIRequestContext[] = [];
  for (const name of people) {
    const c = await s.cookie(name);
    apis.push(
      await request.newContext({
        baseURL: s.url,
        extraHTTPHeaders: { cookie: `${c.name}=${c.value}` },
      }),
    );
  }
  for (const a of apis) cleanup.push(() => a.dispose());
  const post = async (i: number, path: string, data: object = {}) => {
    const r = await apis[i].post(`/api${path}`, { data });
    expect(r.ok(), await r.text()).toBe(true);
    return r.json();
  };
  const slug = await s.real('hearts');
  const { id } = await post(0, '/tables', { game: slug, settings: { length: 'short' } });
  for (const i of [1, 2, 3]) await post(i, `/tables/${id}/join`);
  const table = async (i: number): Promise<Table> =>
    (await apis[i].get(`/api/tables/${id}`)).json();
  const match = (await table(0)).match!.id;
  const look = async (i: number): Promise<Observation<Seen>> =>
    (await (await apis[i].get(`/api/matches/${match}`)).json()).observation;
  const send = async (i: number, move: unknown[], seq: number) => {
    const r: MoveReply = await post(i, `/matches/${match}/moves`, { move, seq });
    expect(r.ok, r.reason).toBe(true);
    return r.match.observation as Observation<Seen>;
  };
  const playOut = async () => {
    let o = await look(0);
    while (o.state.phase === 'play') {
      const i = o.turn[0];
      const v = i === o.me ? o.state : (await look(i)).state;
      o = await send(i, ['play', legal(v.cards, v)[0]], o.seq);
    }
  };

  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.context().addCookies([await s.cookie('Ada')]);
  await page.goto(`${s.url}/table/${id}`);
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  const hand = game.getByRole('group', { name: 'Your hand' });
  const cards = hand.getByRole('button');
  await expect(game.getByText('Hand 1 · Game to 50')).toBeVisible();

  // Everyone passes from the same moment, and a choice in progress survives.
  for (const i of [0, 1, 2]) await tap(cards.nth(i));
  const views = await Promise.all([0, 1, 2, 3].map(look));
  expect(new Set(views.flatMap((o) => o.state.cards)).size).toBe(52);
  await Promise.all([1, 2, 3].map((i) => send(i, ['pass', views[i].state.cards.slice(0, 3)], 0)));
  await expect(game.locator('.z-seat[aria-current="true"]')).toHaveCount(1);
  await game.getByRole('button', { name: 'Pass left 3/3' }).click();
  await expect(game.getByText('From Di')).toBeVisible();

  const watcher = await browser.newPage();
  await watcher.goto(`${s.url}/table/${id}`);
  const seen = watcher.frameLocator('iframe');
  await expect(seen.getByRole('group', { name: 'Trick' })).toBeVisible();
  await expect(seen.getByRole('group', { name: 'Your hand' })).toHaveCount(0);
  const open = (await (await watcher.request.get(`${s.url}/api/tables/${id}`)).json()).match;
  expect(open.observation.state.cards).toEqual([]);
  await watcher.close();

  await playOut();
  await expect(game.getByRole('table', { name: 'Hand 1 scores' })).toBeVisible();
  await game.getByRole('button', { name: 'Deal hand 2' }).click();
  await expect(status).toHaveText('Waiting for Bo, Cy and Di…');
  const { seq } = await look(0);
  await Promise.all([1, 2, 3].map((i) => send(i, ['next'], seq)));
  await expect(status).toHaveText('Choose three cards to pass right.');

  const second = await Promise.all([0, 1, 2, 3].map(look));
  await Promise.all(second.map((o, i) => send(i, ['pass', o.state.cards.slice(0, 3)], o.seq)));
  await expect(game.getByText('From Bo')).toBeVisible();

  await post(1, `/tables/${id}/forfeit`, { match });
  await expect(status).toHaveText('The match ended early.');
  await expect(game.getByRole('table', { name: 'Final scores' })).toBeVisible();
  expect(errors).toEqual([]);
});
