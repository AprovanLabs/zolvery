import { type APIRequestContext, expect, request, test } from '@playwright/test';
import type { View } from '../games/quiet-guide/rules';
import { signIn, unique } from './people';

test('searches for beacons with bots @phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/quiet-guide?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  await expect(game.getByText(/of 4 beacons found/)).toBeVisible();
  await expect(game.getByRole('list', { name: 'Players' }).getByRole('listitem')).toHaveCount(4);

  // Covering the role card hides what only this player knows.
  const secret = game.locator('.qg-edge[data-mine], .qg-art[data-ghost]');
  await expect(secret.first()).toBeVisible();
  await game.getByRole('button', { name: /Hide your role/ }).click();
  await expect(secret).toHaveCount(0);
  await game.getByRole('button', { name: 'Show your role' }).click();
  await expect(secret.first()).toBeVisible();

  await expect(status).toHaveText('Choose a square to search.', { timeout: 15_000 });
  await game.getByRole('button', { name: 'Give a hint' }).click();
  await game.getByRole('button', { name: 'Row 2', exact: true }).click();
  await expect(status).toHaveText("You'll point to row 2. Now choose a square.");

  const open = game.locator('[data-cell]:not([aria-disabled]):not(.qg-hit)');
  const cell = game.locator(`[data-cell="${await open.first().getAttribute('data-cell')}"]`);
  await cell.focus();
  await page.keyboard.press('Enter');
  await expect(cell).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(cell).toHaveAttribute('aria-pressed', 'false');
  await cell.click();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await game.getByRole('button', { name: /^Search [A-G]\d$/ }).click();

  await expect(cell).toHaveClass(/qg-hit/);
  await expect(cell).not.toHaveAttribute('aria-label', /searched by/);
  await expect(
    game.getByRole('list', { name: 'Players' }).getByRole('listitem').first(),
  ).toContainText('Hint: row 2');
  await cell.click();
  await expect(game.locator('.z-rolehead-news')).toHaveText(/^[A-G]\d: /);
  expect(errors).toEqual([]);
});

test('plays a full game of Quiet Guide online', async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  await signIn(page.request, unique('ada'));
  const all: APIRequestContext[] = [page.request];
  try {
    for (const name of ['bo', 'cy', 'di']) {
      const api = await request.newContext({ baseURL });
      await signIn(api, unique(name));
      all.push(api);
    }
    const post = async (api: APIRequestContext, path: string, data: object = {}) => {
      const r = await api.post(`/api${path}`, { data });
      expect(r.ok(), await r.text()).toBe(true);
      return r.json();
    };
    const table = await post(page.request, '/tables', { game: 'quiet-guide' });
    for (const o of all.slice(1)) await post(o, `/tables/${table.id}/join`);
    const { match } = await post(page.request, `/tables/${table.id}/start`);

    const look = async (i: number) =>
      (await (await all[i].get(`/api/tables/${table.id}`)).json()).match.observation as {
        state: View;
        me: number;
        seq: number;
        turn: number[];
      };
    const send = async (i: number, move: unknown) => {
      const r = await post(all[i], `/matches/${match.id}/moves`, {
        move,
        seq: (await look(i)).seq,
      });
      expect(r.ok, r.reason).toBe(true);
    };
    const seen = await Promise.all(all.map((_, i) => look(i)));
    const guide = seen.findIndex((o) => o.state.roles[o.me] === 'guide');
    const beacons = seen[guide].state.beacons;
    seen.forEach((o, i) => {
      expect(o.state.roles.filter(Boolean)).toHaveLength(1);
      expect(o.state.beacons).toHaveLength(i === guide ? 4 : 0);
    });

    await page.goto(`/table/${table.id}`);
    const game = page.frameLocator('iframe');
    const status = game.getByRole('status');
    const seats = game.getByRole('list', { name: 'Players' }).getByRole('listitem');
    await expect(game.getByText(/of 4 beacons found/)).toBeVisible();
    await expect(game.locator('.qg-art[data-ghost]')).toHaveCount(guide === 0 ? 4 : 0);

    for (const [k, cell] of beacons.entries()) {
      const who = (await look(0)).turn[0];
      if (who === 0) {
        await expect(status).toHaveText('Choose a square to search.');
        const square = game.locator(`[data-cell="${cell}"]`);
        await square.click();
        await square.click();
        await expect.poll(async () => (await look(0)).state.searches.length).toBe(k + 1);
      } else await send(who, ['search', { cell }]);
    }

    const target = guide === 0 ? 1 : guide;
    for (let k = 0; k < 4; k++) {
      const who = (await look(0)).turn[0];
      if (who === 0) {
        await expect(status).toHaveText('Pick a player to speak about, or stay quiet.');
        await seats.nth(target).getByRole('button').click();
        await game.getByRole('button', { name: 'Suspect', exact: true }).click();
        await game.getByRole('button', { name: 'Say it' }).click();
        await expect(seats.first()).toContainText('Suspects');
      } else await send(who, ['speak', {}]);
    }

    await expect(status).toHaveText('Who was the guide?');
    await expect(game.getByRole('group', { name: 'Map' })).toHaveCount(0);
    await seats.nth(target).getByRole('button').click();
    await game.getByRole('button', { name: /^Vote for / }).click();
    await expect(status).toHaveText('Waiting for 3 players…');
    for (let i = 1; i < 4; i++) await send(i, ['vote', i === guide ? (guide + 1) % 4 : guide]);

    await expect(page.getByText('The seekers caught the guide')).toBeVisible();
    await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(4);
    await expect(game.locator('.qg-hit[data-own]')).toHaveCount(4);
    await expect(
      game.getByRole('heading', { name: guide === 0 ? 'You lose' : 'You win' }),
    ).toBeVisible();
  } finally {
    for (const o of all.slice(1)) await o.dispose();
  }
});
