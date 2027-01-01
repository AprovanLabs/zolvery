import { type APIRequestContext, expect, type FrameLocator, request, test } from '@playwright/test';
import { current, favors, sumOf, type View } from '../games/on-balance/rules';
import { ROUTES } from '../games/on-balance/valley';
import { boardsServer } from './boards-server';
import { choose, saved, signIn, unique } from './people';

type Seen = { state: View; me: number; seq: number; turn: number[]; result: unknown };

const honest = (v: View, me: number) => {
  const hand = current(v).hands[me]!;
  const to = favors(sumOf(hand));
  return hand.findIndex((r) => r.on === to);
};
const reports = (game: FrameLocator) => game.getByRole('button', { name: /^\w+ \+\d: / });
const votes = (game: FrameLocator) => game.getByRole('button', { name: /^Vote \w+$/ });
async function showFirst(game: FrameLocator) {
  await reports(game).first().click();
  await game.getByRole('button', { name: /^Show report for / }).click();
}

test('plays On Balance with bots @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/on-balance?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const hint = game.getByRole('status');

  await expect(game.getByText('Crossing 1')).toBeVisible();
  await expect(game.getByRole('list', { name: 'Players' }).getByRole('listitem')).toHaveCount(4);
  await expect(game.getByRole('img', { name: 'Drivers win: 3 safe: 0 of 3' })).toBeVisible();
  await expect(game.getByRole('img', { name: 'Wrecker wins: 2 wrecked: 0 of 2' })).toBeVisible();
  await expect(game.getByRole('region', { name: 'Past crossings' })).toHaveCount(0);

  // Covering the role hides the reports too.
  await game.getByRole('button', { name: /Hide your role/ }).click();
  await expect(reports(game)).toHaveCount(0);
  await game.getByRole('button', { name: 'Show my role' }).click();
  await expect(reports(game)).toHaveCount(2);

  const first = reports(game).first();
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(hint).toContainText('with this report?');
  await page.keyboard.press('Escape');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await showFirst(game);

  await expect(votes(game)).toHaveCount(2, { timeout: 15_000 });
  await expect(game.getByRole('img', { name: /^Reports shown:/ })).toBeVisible();
  await expect(game.getByText('You kept back')).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await votes(game).first().click();

  await expect(hint).toContainText('The convoy', { timeout: 15_000 });
  await expect(game.getByText('Taken', { exact: true })).toBeVisible();
  await game.getByRole('button', { name: 'Next crossing' }).click();
  await expect(game.getByText('Crossing 2')).toBeVisible();
  await expect(reports(game)).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('plays On Balance at an online table', async ({ page }) => {
  test.setTimeout(60_000);
  const s = await boardsServer();
  const guests: APIRequestContext[] = [];
  try {
    const slug = await s.real('on-balance');
    await page.context().addCookies([await s.cookie('Ada')]);
    for (const name of ['Bo', 'Cy', 'Di']) {
      const c = await s.cookie(name);
      guests.push(
        await request.newContext({
          baseURL: s.url,
          extraHTTPHeaders: { cookie: `${c.name}=${c.value}` },
        }),
      );
    }
    const post = async (api: APIRequestContext, path: string, data: object = {}) => {
      const r = await api.post(`${s.url}/api${path}`, { data });
      expect(r.ok(), await r.text()).toBe(true);
      return r.json();
    };
    const table = await post(page.request, '/tables', { game: slug });
    for (const g of guests) await post(g, `/tables/${table.id}/join`);
    const { match } = await post(page.request, `/tables/${table.id}/start`);

    const all = [page.request, ...guests];
    const look = async (i: number): Promise<Seen> =>
      (await (await all[i].get(`${s.url}/api/tables/${table.id}`)).json()).match.observation;
    const seen = await Promise.all(all.map((_, i) => look(i)));
    for (const o of seen) {
      expect(o.state.roles.filter((r) => r)).toHaveLength(1);
      expect(current(o.state).hands.filter((h) => h)).toHaveLength(1);
      expect(current(o.state).safe === null).toBe(o.state.roles[o.me] === 'driver');
    }
    const wrecker = seen.findIndex((o) => o.state.roles[o.me] === 'wrecker');
    const send = async (i: number, move: unknown) => {
      const r = await post(all[i], `/matches/${match.id}/moves`, {
        move,
        seq: (await look(i)).seq,
      });
      expect(r.ok, r.reason).toBe(true);
    };

    await page.goto(`${s.url}/table/${table.id}`);
    const game = page.frameLocator('iframe');
    const hint = game.getByRole('status');
    await expect(reports(game)).toHaveCount(2);
    await expect(game.getByText('True totals')).toHaveCount(wrecker === 0 ? 1 : 0);

    // Everyone takes the safe route three times.
    for (let k = 0; k < 3; k++) {
      const r = current((await look(wrecker)).state);
      const safe = r.safe!;
      await showFirst(game);
      await expect(hint).toContainText('Waiting for 3 players');
      for (const i of [1, 2, 3]) {
        const o = await look(i);
        await send(i, ['show', honest(o.state, o.me)]);
      }
      const name = ROUTES[r.routes[safe]].name;
      await game.getByRole('button', { name: `Vote ${name}` }).click();
      await expect(hint).toContainText(`You voted for ${name}. Waiting for 3 players`);
      for (const i of [1, 2, 3]) await send(i, ['vote', safe]);
      if (k < 2) {
        await expect(hint).toContainText(`crossed safely on the ${name} route`);
        await expect(game.getByText('Chosen 4–0.')).toBeVisible();
        await game.getByRole('button', { name: 'Next crossing' }).click();
      }
    }
    await expect(page.getByText('The Drivers win')).toBeVisible();
    await expect(
      game.getByRole('heading', { name: wrecker === 0 ? 'You lose' : 'You win' }),
    ).toBeVisible();
    await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(4);
    await expect(game.getByRole('region', { name: 'Past crossings' })).toBeVisible();
    await expect(game.getByText(/^Kept back/)).toHaveCount(4);
    await game.getByRole('button', { name: 'Crossing 1' }).click();
    const one = ROUTES[current(seen[0].state).routes[0]].name;
    await expect(game.getByRole('region', { name: one, exact: true })).toBeVisible();
  } finally {
    for (const g of guests) await g.dispose();
    await s.close();
  }
});

test('finishes On Balance online with bots', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page.request, unique('ada'));
  await page.goto('/play/on-balance?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  const id = (await page.getByLabel('Invite link').inputValue()).split('/').pop();
  await expect(page.getByText(/holds everything hidden/)).toBeVisible();
  await choose(page, 'Computer players', 'hard');
  await choose(page, 'Players in total', '7');
  await page.getByRole('button', { name: 'Start with 6 computer players' }).click();

  const game = page.frameLocator('iframe');
  await showFirst(game);
  await votes(game).first().click();
  await game.getByRole('button', { name: 'Next crossing' }).click({ timeout: 15_000 });

  const look = async () => (await (await page.request.get(`/api/tables/${id}`)).json()).match;
  let match = await saved(look, (m) => m.observation.state.rounds.length === 2);
  while (!match.observation.result) {
    const { state: v, me, seq, turn } = match.observation as Seen;
    if (turn.includes(me)) {
      const move =
        v.phase === 'argue' ? ['show', honest(v, me)] : ['vote', favors(sumOf(current(v).shown))];
      const res = await page.request.post(`/api/matches/${match.id}/moves`, {
        data: { move, seq },
      });
      const r = await res.json();
      expect(r.ok, JSON.stringify(r)).toBe(true);
    } else await page.waitForTimeout(200);
    match = await look();
  }
  await expect(page.getByRole('button', { name: 'Rematch' })).toBeVisible({ timeout: 15_000 });
  await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(7, { timeout: 15_000 });
  expect(errors).toEqual([]);
});
