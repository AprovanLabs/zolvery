import { type APIRequestContext, expect, request, test } from '@playwright/test';
import type { View } from '../games/crossed-beacons/rules';
import { saved, signIn, unique } from './people';

test('searches for beacons with bots @phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/crossed-beacons?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  await expect(game.getByText(/of 4 beacons found/)).toBeVisible();
  await expect(game.getByRole('list', { name: 'Players' }).getByRole('listitem')).toHaveCount(4);

  // Covering the role card hides what only this player knows.
  const goal = game.getByText(/^Win by /);
  await expect(goal).toBeVisible();
  await game.getByRole('button', { name: /Hide your role/ }).click();
  await expect(goal).toHaveCount(0);
  await expect(game.locator('.cb-art[data-ghost]')).toHaveCount(0);
  await game.getByRole('button', { name: 'Show your role' }).click();
  await expect(goal).toBeVisible();

  await expect(status).toHaveText('Choose a square to search.', { timeout: 15_000 });
  const open = game.locator('[data-cell]:not([aria-disabled]):not(.cb-hit):not(.cb-mine)');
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

  await expect(cell).toHaveClass(/cb-hit/);
  await expect(cell).toHaveAttribute('aria-label', /searched by You$/);
  // Each bot's search replaces the news, so look once they are done.
  await expect(status).toHaveText('Choose a square to search.', { timeout: 15_000 });
  await cell.click();
  await expect(game.locator('.z-rolehead-news')).toHaveText(/^[A-G]\d: /);
  expect(errors).toEqual([]);
});

test('plays a full game of Crossed Beacons online', async ({ page, baseURL }) => {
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
    const table = await post(page.request, '/tables', { game: 'crossed-beacons' });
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
    const jammer = seen.findIndex((o) => o.state.roles[o.me] === 'jammer');
    const beacons = seen[jammer].state.beacons;
    seen.forEach((o, i) => {
      expect(o.state.roles.filter(Boolean)).toHaveLength(1);
      expect(o.state.beacons).toHaveLength(i === jammer ? 4 : 0);
    });
    const far = (a: number, b: number) =>
      Math.max(Math.abs((a % 7) - (b % 7)), Math.abs(Math.floor(a / 7) - Math.floor(b / 7)));
    const truth = (c: number) => Math.min(3, ...beacons.map((b) => far(b, c)));
    const misses = Array.from({ length: 49 }, (_, c) => c).filter((c) => !beacons.includes(c));

    await page.goto(`/table/${table.id}`);
    const game = page.frameLocator('iframe');
    const status = game.getByRole('status');
    const seats = game.getByRole('list', { name: 'Players' }).getByRole('listitem');
    await expect(game.getByText(/of 4 beacons found/)).toBeVisible();
    await expect(game.locator('.cb-art[data-ghost]')).toHaveCount(jammer === 0 ? 4 : 0);

    let faked = -1;
    for (let k = 0; k < 8; k++) {
      const who = (await look(0)).turn[0];
      const cell = misses[k * 3];
      const fake = who === jammer && faked < 0 ? (truth(cell) % 3) + 1 : null;
      if (fake) faked = cell;
      if (who === 0) {
        await expect(status).toHaveText('Choose a square to search.');
        const square = game.locator(`[data-cell="${cell}"]`);
        await square.click();
        if (fake) {
          await game.getByRole('button', { name: /fake$/ }).first().click();
          await game.getByRole('button', { name: /^Fake / }).click();
        } else await square.click();
        await expect.poll(async () => (await look(0)).state.searches.length).toBe(k + 1);
      } else await send(who, ['search', fake ? { cell, fake } : { cell }]);
    }

    const target = jammer === 0 ? 1 : jammer;
    for (let k = 0; k < 4; k++) {
      const { turn, seq } = await look(0);
      const who = turn[0];
      if (who === 0) {
        await expect(status).toHaveText('Pick a player to speak about, or stay quiet.');
        await seats.nth(target).getByRole('button').click();
        await game.getByRole('button', { name: 'Suspect', exact: true }).click();
        await game.getByRole('button', { name: 'Say it' }).click();
        await expect(seats.first()).toContainText('Suspects');
        await saved(
          () => look(0),
          (o) => o.seq > seq,
        );
      } else await send(who, ['speak', {}]);
    }

    await expect(status).toHaveText('Who is the jammer?');
    await seats.nth(target).getByRole('button').click();
    await game.getByRole('button', { name: /^Vote for / }).click();
    await expect(status).toHaveText('Waiting for 3 players…');
    for (let i = 1; i < 4; i++) await send(i, ['vote', i === jammer ? (jammer + 1) % 4 : jammer]);

    await expect(game.getByText('0 of 4 beacons found · 8 searches left')).toBeVisible();
    await expect(seats.nth(jammer)).toContainText('Jammer, caught');
    await expect(game.locator(`[data-cell="${faked}"]`)).toHaveClass(/cb-fixed/);

    for (const cell of beacons) await send((await look(0)).turn[0], ['search', { cell }]);

    await expect(page.getByText('The seekers found every beacon')).toBeVisible();
    await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(4);
    await expect(game.locator('.cb-hit .cb-who')).toHaveCount(12);
    await expect(
      game.getByRole('heading', { name: jammer === 0 ? 'You lose' : 'You win' }),
    ).toBeVisible();
  } finally {
    for (const o of all.slice(1)) await o.dispose();
  }
});
