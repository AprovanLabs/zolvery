import { type APIRequestContext, expect, request, test } from '@playwright/test';
import { canPick, type View } from '../games/mafia/rules';
import { boardsServer } from './boards-server';
import { choose, reconfigure, signIn, unique } from './people';

test('plays a day of Mafia with bots @phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/mafia?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const hint = game.getByRole('status');
  const picks = game.getByRole('list', { name: 'Players' }).getByRole('button');

  await reconfigure(page, 'First night', 'quiet');
  await expect(game.getByRole('heading', { name: 'Night 1' })).toBeVisible();
  await expect(game.getByRole('listitem')).toHaveCount(5);
  await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(1);

  // Covering the role card hides it everywhere.
  await game.getByRole('button', { name: /Hide your role/ }).click();
  await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(0);
  await expect(hint).toHaveText('Show your role to act tonight.');
  await game.getByRole('button', { name: 'Show my role' }).click();

  await picks.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(picks.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(picks.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(picks.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await picks.nth(1).click();
  await game.getByRole('button', { name: /^(Investigate|Size up|Suspect) / }).click();

  const quiet = game.getByRole('button', { name: 'Stay quiet' });
  await expect(quiet).toBeVisible({ timeout: 15_000 });
  await expect(game.getByText('A quiet night. Everyone is still in.')).toBeVisible();
  await game.getByRole('button', { name: 'Detective', exact: true }).click();
  await picks.last().click();
  await game.getByRole('button', { name: 'Suspect', exact: true }).click();
  await expect(game.getByText(/I'm the Detective\..*I suspect Bot 4\./)).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await game.getByRole('button', { name: 'Say it' }).click();

  await expect(game.getByRole('button', { name: 'Skip vote' })).toBeVisible({ timeout: 15_000 });
  await expect(game.getByRole('listitem').first()).toContainText('Suspects Bot 4');
  await picks.last().click();
  await game.getByRole('button', { name: 'Vote out Bot 4' }).click();
  await expect(game.getByText(/voted out|took nobody out/)).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('plays Mafia at an online table', async ({ page }) => {
  test.setTimeout(60_000);
  const s = await boardsServer();
  const others: APIRequestContext[] = [];
  try {
    const slug = await s.real('mafia');
    await page.context().addCookies([await s.cookie('Ada')]);
    for (const name of ['Bo', 'Cy', 'Di', 'Ed']) {
      const c = await s.cookie(name);
      others.push(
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
    const table = await post(page.request, '/tables', {
      game: slug,
      settings: { opening: 'quiet' },
    });
    for (const o of others) await post(o, `/tables/${table.id}/join`);
    const { match } = await post(page.request, `/tables/${table.id}/start`);

    const all = [page.request, ...others];
    const look = async (i: number) =>
      (await (await all[i].get(`${s.url}/api/tables/${table.id}`)).json()).match.observation as {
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
    for (const o of seen) expect(o.state.seats.filter((x) => x.role)).toHaveLength(1);
    const mafia = seen.findIndex((o) => o.state.seats[o.me].role === 'mafia');

    await page.goto(`${s.url}/table/${table.id}`);
    const game = page.frameLocator('iframe');
    const picks = game.getByRole('list', { name: 'Players' }).getByRole('button');
    await picks.first().click();
    await game.getByRole('button', { name: /^(Investigate|Size up|Suspect) / }).click();
    await expect(game.getByRole('status')).toHaveText('Waiting for 4 players…');
    for (let i = 1; i < 5; i++) {
      const { state, me } = seen[i];
      await send(i, ['act', state.seats.findIndex((_, k) => canPick(state, me, k))]);
    }

    for (let k = 0; k < 5; k++) {
      const { turn, seq } = await look(0);
      const who = turn[0];
      if (who === 0) {
        await game.getByRole('button', { name: 'Town', exact: true }).click();
        await game.getByRole('button', { name: 'Say it' }).click();
        await expect(game.getByRole('button', { name: 'Say it' })).toHaveCount(0);
        // A hosting device shows its move before the server has it.
        await expect.poll(async () => (await look(0)).seq).toBeGreaterThan(seq);
      } else await send(who, ['speak', { stance: { kind: 'suspect', target: 0 } }]);
    }
    await expect(game.getByRole('listitem').first()).toContainText('4 suspecting');

    await game.getByRole('button', { name: 'Skip vote' }).click();
    await expect(game.getByRole('status')).toHaveText('Waiting for 4 players…');
    for (let i = 1; i < 5; i++) await send(i, ['vote', i === mafia ? null : mafia]);
    await expect(page.getByText('The town wins')).toBeVisible();
    await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(5);
    await expect(
      game.getByRole('heading', { name: mafia === 0 ? 'You lose' : 'You win' }),
    ).toBeVisible();
  } finally {
    for (const o of others) await o.dispose();
    await s.close();
  }
});

test('finishes Mafia online with bots', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page.request, unique('ada'));
  await page.goto('/play/mafia?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  const id = (await page.getByLabel('Invite link').inputValue()).split('/').pop();
  // Hidden roles stay on the server, where bots play without pauses.
  await expect(page.getByText(/no player's device holds anything hidden/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connection settings' })).toHaveCount(0);
  await choose(page, 'Computer players', 'medium');
  await choose(page, 'Players in total', '10');
  await page.getByRole('button', { name: 'Start with 9 computer players' }).click();

  const game = page.frameLocator('iframe');
  await expect(game.getByRole('heading', { name: 'Night 1' })).toBeVisible();
  await game.getByRole('list', { name: 'Players' }).getByRole('button').first().click();
  await game.locator('.z-button[data-primary]').click();
  await expect(game.getByRole('heading', { name: 'Night 1' })).toHaveCount(0, {
    timeout: 15_000,
  });

  // The rest goes through the API. Once this player is out, the bots finish alone.
  const look = async () => (await (await page.request.get(`/api/tables/${id}`)).json()).match;
  let match = await look();
  while (!match.observation.result) {
    const { state, me, seq, turn } = match.observation;
    if (turn.includes(me)) {
      const v = state as View;
      const move =
        v.phase === 'night'
          ? ['act', v.seats.findIndex((_, k) => canPick(v, me, k))]
          : v.phase === 'talk'
            ? ['speak', {}]
            : ['vote', null];
      const res = await page.request.post(`/api/matches/${match.id}/moves`, {
        data: { move, seq },
      });
      const r = await res.json();
      expect(r.ok, JSON.stringify(r)).toBe(true);
    } else await page.waitForTimeout(200);
    match = await look();
  }
  await expect(page.getByRole('button', { name: 'Rematch' })).toBeVisible({ timeout: 15_000 });
  await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(10);
  expect(errors).toEqual([]);
});
