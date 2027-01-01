import { type APIRequestContext, expect, request, test } from '@playwright/test';
import { better, chances, other, pilots, sideOf, type View } from '../games/raft-astray/rules';
import { saved, signIn, unique } from './people';

test('steers the raft with bots @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/raft-astray?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  const seats = game.getByRole('list', { name: 'Players' });
  await expect(seats.getByRole('listitem')).toHaveCount(4);
  await expect(game.getByRole('img', { name: /^River\. Home is on the/ })).toBeVisible();

  const goal = game.getByText(/^Win by /);
  await expect(goal).toBeVisible();
  await game.getByRole('button', { name: /Hide your role/ }).click();
  await expect(goal).toHaveCount(0);
  await game.getByRole('button', { name: 'Show your role' }).click();
  await expect(goal).toBeVisible();

  const cards = game.locator('button.ra-card');
  for (;;) {
    await expect(status).toHaveText(
      /^(You are captain\.|Play one card|What was the other card\?)/,
      { timeout: 60_000 },
    );
    const now = (await status.textContent()) ?? '';
    if (now.startsWith('What')) {
      await game.getByRole('button', { name: 'Stay quiet' }).click();
      await expect(status).not.toHaveText(now);
      continue;
    }
    if (now.startsWith('You are')) {
      await seats.getByRole('button').first().click();
      await expect(status).toHaveText(/^Let .+ pilot\?$/);
      await game.getByRole('button', { name: 'Choose pilot' }).click();
      await expect(status).toHaveText(/^Throw away one card\./);
      await expect(cards).toHaveCount(3);
      await cards.first().focus();
      await page.keyboard.press('Enter');
      await expect(cards.first()).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
      await expect(cards.first()).toHaveAttribute('aria-pressed', 'false');
      await cards.first().click();
      await expect(game.locator('.ra-aim')).toHaveCount(1);
      await game.getByRole('button', { name: 'Throw away' }).click();
    } else {
      await expect(cards).toHaveCount(2);
      await cards.first().click();
      await expect(game.locator('.ra-aim')).toHaveCount(1);
      await game.getByRole('button', { name: 'Steer', exact: true }).click();
    }
    break;
  }
  await expect(game.locator('.ra-wake path').first()).toBeAttached({ timeout: 15_000 });
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('plays a full trip of Raft Astray online', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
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
    const table = await post(page.request, '/tables', { game: 'raft-astray' });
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
    for (const o of seen) expect(o.state.roles.filter(Boolean)).toHaveLength(1);
    const smuggler = seen.findIndex((o) => o.state.roles[o.me] === 'smuggler');
    const r = seen[0].state.river;
    const odds = chances(r);

    await page.goto(`/table/${table.id}`);
    const game = page.frameLocator('iframe');
    const status = game.getByRole('status');
    const seats = game.getByRole('list', { name: 'Players' }).getByRole('listitem');
    const cards = game.locator('button.ra-card');
    await expect(seats).toHaveCount(4);

    const done = new Set<string>();
    for (;;) {
      const first = await look(0);
      if (first.state.phase === 'over') break;
      const who = first.turn[0];
      const { state: v, seq } = who === 0 ? first : await look(who);
      // Head for the cove until someone has explained a turn, then for home.
      const good = better(r, odds, Math.min(v.at, r.forks.length - 3));
      const want = done.has('talk') || v.legs.length > 2 ? good : 1 - good;
      const fits = (c: View['hand'][number]) => sideOf(r, v.at, c) === want;
      const byHand = who === 0 && !done.has(v.phase);
      if (byHand) done.add(v.phase);
      const wait = { timeout: 15_000 };

      if (v.phase === 'pick') {
        const pool = pilots(v);
        const to = pool.includes(0) ? 0 : pool[0];
        if (byHand) {
          await expect(status).toHaveText('You are captain. Choose a pilot.', wait);
          await seats.nth(to).getByRole('button').click();
          await game.getByRole('button', { name: 'Choose pilot' }).click();
        } else await send(who, ['pick', to]);
      } else if (v.phase === 'discard' || v.phase === 'steer') {
        const drop = v.phase === 'discard';
        const i = Math.max(
          0,
          v.hand.findIndex((c) => fits(c) !== drop),
        );
        if (who !== 0) expect((await look(0)).state.hand).toHaveLength(v.captain === 0 ? 2 : 0);
        if (byHand) {
          await expect(status).toHaveText(drop ? /^Throw away one card/ : /^Play one card/, wait);
          await cards.nth(i).click();
          await game
            .getByRole('button', { name: drop ? 'Throw away' : 'Steer', exact: true })
            .click();
        } else await send(who, [v.phase, i]);
      } else {
        const card = other(v.legs[v.legs.length - 1])!;
        if (byHand) {
          await expect(status).toHaveText('What was the other card?', wait);
          await cards.nth(['left', 'right', 'drift'].indexOf(card)).click();
          await expect(game.getByText(/^“The other card was/)).toBeVisible();
          await game.getByRole('button', { name: 'Say it' }).click();
          await expect(seats.first()).toContainText('Said ');
        } else await send(who, ['speak', { card }]);
        done.add('talk');
      }
      if (byHand)
        await saved(
          () => look(0),
          (o) => o.seq > seq,
        );
    }

    const end = (await look(0)).state;
    await expect(
      page.getByText(
        end.winner === 'rafter'
          ? 'The rafters brought the raft home'
          : 'The smugglers steered the raft into their cove',
      ),
    ).toBeVisible({ timeout: 15_000 });
    await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(4);
    await expect(seats.nth(smuggler)).toContainText('Smuggler');
    const won = (end.winner === 'smuggler') === (smuggler === 0);
    await expect(game.getByRole('heading', { name: won ? 'You win' : 'You lose' })).toBeVisible();
    await expect(game.getByRole('list', { name: 'The trip' }).getByRole('listitem')).toHaveCount(
      end.legs.length,
    );
  } finally {
    for (const o of all.slice(1)) await o.dispose();
  }
});
