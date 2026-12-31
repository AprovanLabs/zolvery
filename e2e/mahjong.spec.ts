import { type APIRequestContext, expect, type Page, request, test } from '@playwright/test';
import type { Observation } from 'zolvery';
import type { MoveReply, Table } from 'zolvery/platform';
import { chance } from 'zolvery/runtime';
import { decide } from '../games/mahjong/bot';
import type { View as Seen } from '../games/mahjong/rules';
import { boardsServer } from './boards-server';
import { reconfigure } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/mahjong?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const hand = game.getByRole('group', { name: 'Your tiles' });
  const tiles = hand.getByRole('button');
  await expect(tiles).toHaveCount(14);
  return { game, hand, tiles, errors, status: game.getByRole('status') };
}

const cleanup: (() => unknown)[] = [];
test.afterEach(async () => {
  for (const f of cleanup.splice(0).reverse()) await f();
});

test('discards and answers claims against bots @phone', async ({ page, isMobile }) => {
  const { game, hand, tiles, errors, status } = await open(page);
  expect(
    await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  await expect(game.getByText('Collect four sets and a pair')).toBeVisible();
  await expect(status).toHaveText('Your turn. Choose a tile to discard.');

  const spots = await tiles.evaluateAll((els) =>
    (els as HTMLElement[]).map((el) => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth })),
  );
  expect(new Set(spots.map((s) => s.y)).size).toBe(isMobile ? 2 : 1);
  for (const [i, s] of spots.entries()) {
    expect(s.w).toBeGreaterThanOrEqual(36);
    if (spots[i + 1]?.y === s.y) expect(spots[i + 1].x - s.x).toBeGreaterThanOrEqual(s.w);
  }

  // The first press lifts a tile and the second discards it.
  const last = tiles.last();
  if (isMobile) await last.tap();
  else await last.press('Enter');
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toContainText('Tap again to discard');
  await expect(game.getByRole('button', { name: 'Discard', exact: true })).toBeVisible();
  if (!isMobile) {
    await page.keyboard.press('Escape');
    await expect(last).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Enter');
    await expect(last).toHaveAttribute('aria-pressed', 'true');
  }
  if (isMobile) await last.tap();
  else await page.keyboard.press('Enter');
  await expect(game.locator('.mj-spot')).toHaveCount(4);

  const pass = game.getByRole('button', { name: 'Pass', exact: true });
  const over = game.getByRole('region', { name: 'Result of the hand' });
  await expect(async () => {
    // A pointer press would tell the game that the keyboard is no longer in use.
    if (await pass.isVisible()) await (isMobile ? pass.tap() : pass.press('Enter'));
    expect((await tiles.count()) + (await over.count())).toBeGreaterThan(0);
  }).toPass({ timeout: 15_000 });
  if (await tiles.count()) {
    await expect(hand.locator('.z-card')).toHaveCount(14);
    await expect(hand.getByRole('button', { name: /just drawn/ })).toHaveCount(1);
    // Focus returns to the hand, on the same tile when the draw matches the discard.
    if (!isMobile) await expect(hand.locator('button:focus')).toHaveCount(1);
    const win = game.getByRole('button', { name: 'Mahjong!' });
    if (await win.isVisible()) {
      await win.click();
      await expect(over).toBeVisible();
    } else {
      await tiles.first().click();
      await game.getByRole('button', { name: 'Discard', exact: true }).click();
      await expect(game.getByRole('button', { name: 'Discard', exact: true })).toHaveCount(0);
    }
  }
  expect(errors).toEqual([]);
});

test('offers a four-hand match', async ({ page }) => {
  const { game, errors } = await open(page);
  await expect(game.getByText('Your wind: East')).toBeVisible();
  await reconfigure(page, 'Length', 'four');
  await expect(game.getByText('Hand 1 of 4')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Mahjong at an online table', async ({ page, browser }) => {
  test.setTimeout(90_000);
  const s = await boardsServer();
  cleanup.push(s.close);
  const apis: APIRequestContext[] = [];
  for (const name of ['Ada', 'Bo', 'Cy', 'Di']) {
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
  const slug = await s.real('mahjong');
  const { id } = await post(0, '/tables', { game: slug, settings: { length: 'four' } });
  for (const i of [1, 2, 3]) await post(i, `/tables/${id}/join`);
  const table: Table = await (await apis[0].get(`/api/tables/${id}`)).json();
  const match = table.match!.id;
  const look = async (i: number): Promise<Observation<Seen>> =>
    (await (await apis[i].get(`/api/matches/${match}`)).json()).observation;
  const send = async (i: number, move: unknown[], seq: number) => {
    const r: MoveReply = await post(i, `/matches/${match}/moves`, { move, seq });
    expect(r.ok, r.reason).toBe(true);
    return r.match.observation as Observation<Seen>;
  };

  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.context().addCookies([await s.cookie('Ada')]);
  await page.goto(`${s.url}/table/${id}`);
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  const hand = game.getByRole('group', { name: 'Your tiles' });
  await expect(game.getByText('Hand 1 of 4')).toBeVisible();

  await hand.getByRole('button').last().click();
  await game.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(game.getByRole('region', { name: "Bo's side" })).toBeVisible();

  // Everyone else passes until someone may discard.
  await expect.poll(async () => (await look(0)).state.discards.length).toBe(1);
  let o = await look(0);
  while (o.state.phase === 'claim')
    o = await send(o.turn[0], ['claim', { at: o.state.discards.length, take: 'pass' }], o.seq);
  await expect(status).toContainText(/Bo .*is playing/);
  await expect(game.getByRole('region', { name: "Bo's side" })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(game.locator('.mj-spot[aria-current]')).toHaveCount(1);

  const watcher = await browser.newPage();
  await watcher.goto(`${s.url}/table/${id}`);
  const seen = watcher.frameLocator('iframe');
  await expect(seen.getByRole('region', { name: "Ada's side" })).toBeVisible();
  await expect(seen.getByRole('group', { name: 'Your tiles' })).toHaveCount(0);
  const open = (await (await watcher.request.get(`${s.url}/api/tables/${id}`)).json()).match;
  expect(open.observation.state.tiles).toEqual([]);
  await watcher.close();

  const random = chance('ab'.repeat(32));
  o = await look(0);
  while (o.state.phase !== 'over') {
    const i = o.turn[0];
    const v = i === o.me ? o.state : (await look(i)).state;
    o = await send(i, decide(v, i, 'medium', random), o.seq);
  }
  await expect(game.getByRole('region', { name: 'Result of the hand' })).toBeVisible({
    timeout: 15_000,
  });
  await game.getByRole('button', { name: 'Deal hand 2' }).click();
  await expect(status).toHaveText('Waiting for the others…');
  const { seq } = await look(0);
  await Promise.all([1, 2, 3].map((i) => send(i, ['next'], seq)));
  await expect(game.getByText('Hand 2 of 4')).toBeVisible();
  await expect(game.getByRole('region', { name: 'Your side' })).toContainText('North');

  await post(1, `/tables/${id}/forfeit`, { match });
  await expect(status).toHaveText('The match ended early.');
  await expect(game.getByText('Hand 1', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
