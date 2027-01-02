import { type APIRequestContext, expect, request, test } from '@playwright/test';
import { canLay, costOf, netOf, spots, type View } from '../games/branch-line/rules';
import { boardsServer } from './boards-server';
import { choose, saved, signIn, unique } from './people';

test('plays Branch Line with computer players @phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/branch-line?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const map = game.getByRole('group', { name: 'Map' });
  const hint = game.getByRole('status');
  const players = game.getByRole('list', { name: 'Players' });

  await expect(players.getByRole('listitem')).toHaveCount(3);
  await expect(map.getByRole('button', { name: /^Your station/ })).toBeVisible();

  await game.getByRole('button', { name: /Hide your role/ }).click();
  await expect(map.getByRole('button', { name: /needed/ })).toHaveCount(0);
  await expect(hint).toHaveText('Show your role to mark your station.');
  await game.getByRole('button', { name: 'Show my role' }).click();
  await game.getByRole('button', { name: 'Mark station A' }).click();

  const quiet = game.getByRole('button', { name: 'Stay quiet' });
  await expect(quiet).toBeVisible({ timeout: 15_000 });
  await map.getByRole('button', { name: /^Bot 1's station/ }).click();
  await expect(hint).toHaveText('What do you think of Bot 1?');
  await page.keyboard.press('Escape');
  await players.getByRole('button', { name: /^Bot 2/ }).click();
  await game.getByRole('button', { name: 'Suspect', exact: true }).click();
  await game.getByRole('button', { name: 'Say it' }).click();
  await expect(players.getByRole('listitem').first()).toContainText('Suspects Bot 2');

  const spot = map.getByRole('button', { name: /^Lay track/ }).first();
  await expect(spot).toBeVisible({ timeout: 15_000 });
  await spot.focus();
  await page.keyboard.press('Enter');
  await expect(map.getByRole('button', { name: 'Your track' })).toHaveCount(1);
  // The line is sometimes finished before the next turn comes round.
  const ended = game.getByRole('heading', { name: /^You (win|lose)$/ });
  await expect(spot.or(ended).first()).toBeVisible({ timeout: 15_000 });
  expect(
    await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('plays Branch Line at an online table', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const s = await boardsServer();
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const others: APIRequestContext[] = [];
  try {
    const slug = await s.real('branch-line');
    await page.context().addCookies([await s.cookie('Ada')]);
    await phone.addCookies([await s.cookie('Bo')]);
    const c = await s.cookie('Cy');
    others.push(
      await request.newContext({
        baseURL: s.url,
        extraHTTPHeaders: { cookie: `${c.name}=${c.value}` },
      }),
    );
    const second = await phone.newPage();
    const all = [page.request, second.request, ...others];
    const post = async (api: APIRequestContext, path: string, data: object = {}) => {
      const r = await api.post(`${s.url}/api${path}`, { data });
      expect(r.ok(), await r.text()).toBe(true);
      return r.json();
    };
    const table = await post(page.request, '/tables', { game: slug });
    for (const o of all.slice(1)) await post(o, `/tables/${table.id}/join`);
    const { match } = await post(page.request, `/tables/${table.id}/start`);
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
    for (const o of seen) expect(o.state.roles.filter(Boolean)).toHaveLength(1);
    const rival = seen.findIndex((o) => o.state.roles[o.me] === 'rival');
    const truth = seen[rival].state.stations.filter((_, k) => seen[rival].state.needed[k]);

    await page.goto(`${s.url}/table/${table.id}`);
    await second.goto(`${s.url}/table/${table.id}`);
    const host = page.frameLocator('iframe');
    const away = second.frameLocator('iframe');
    await host.getByRole('button', { name: 'Mark station A' }).click();
    await expect(host.getByRole('status')).toHaveText('Waiting for 2 players…');
    await away.getByRole('button', { name: /^Your station/ }).click();
    await expect(host.getByRole('status')).toHaveText('Waiting for 1 player…');
    await send(2, ['claim', seen[2].state.mine]);

    for (let k = 0; k < 3; k++) {
      const { turn, seq } = await look(0);
      const who = turn[0];
      if (who === 1) {
        await away.getByRole('list', { name: 'Players' }).getByRole('button').first().click();
        await away.getByRole('button', { name: 'Trust', exact: true }).click();
        await away.getByRole('button', { name: 'Say it' }).click();
        await expect(host.getByText('Trusts you')).toBeVisible();
        await saved(
          () => look(0),
          (o) => o.seq > seq,
        );
      } else await send(who, ['speak', {}]);
    }

    // The first player lays a piece, and the next one in a browser lifts it.
    const frames = [host, away];
    const opening = (await look(0)).turn[0];
    const first = spots(netOf(seen[0].state))[0];
    if (opening < 2) await frames[opening].locator(`[data-cell="${first}"]`).click();
    else await send(2, ['lay', first]);
    await expect(host.locator(`[data-cell="${first}"]`)).toHaveAttribute('aria-label', /track$/);
    let lifter = (
      await saved(
        () => look(0),
        (o) => o.state.plays.length === 1,
      )
    ).turn[0];
    if (lifter === 2) {
      const n = netOf((await look(0)).state);
      await send(2, ['lay', n.near[n.depot].find((c) => c !== first && canLay(n, c))]);
      lifter = 0;
    }
    await frames[lifter].getByRole('button', { name: 'Lift track' }).click();
    await expect(frames[lifter].getByRole('status')).toContainText('Pick a dead end');
    await frames[lifter].locator(`[data-cell="${first}"]`).click();
    await expect(host.getByText(/lifted/)).toBeVisible();
    await saved(
      () => look(0),
      (o) => o.state.track[first] < 0,
    );

    // Everyone builds toward the needed stations.
    let built = false;
    for (let k = 0; k < 30; k++) {
      const { state: v, turn, seq } = await look(0);
      if (v.winner) break;
      const options = spots(netOf(v)).map((cell) => {
        const track = v.track.slice();
        track[cell] = turn[0];
        return { cell, cost: costOf(netOf({ ...v, track }), truth) };
      });
      const { cell } = options.sort((a, b) => a.cost - b.cost)[0];
      if (turn[0] === 0 && !built) {
        built = true;
        await host.locator(`[data-cell="${cell}"]`).click();
        await expect(away.getByRole('button', { name: "Ada's track" })).toBeVisible();
        await saved(
          () => look(0),
          (o) => o.seq > seq,
        );
      } else await send(turn[0], ['lay', cell]);
    }
    await expect(page.getByText('The builders win')).toBeVisible({ timeout: 15_000 });
    await expect(host.locator('.z-roster-seat[data-role]')).toHaveCount(3, { timeout: 15_000 });
    await expect(
      host.getByRole('heading', { name: rival === 0 ? 'You lose' : 'You win' }),
    ).toBeVisible();
    await expect(away.locator('.z-roster-seat[data-role="rival"]')).toHaveCount(1, {
      timeout: 15_000,
    });
    // The roster settles once its reveal has played.
    await expect
      .poll(() => away.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(0);
  } finally {
    for (const o of others) await o.dispose();
    await phone.close();
    await s.close();
  }
});

test('finishes Branch Line online with five computer players', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page.request, unique('ada'));
  await page.goto('/play/branch-line?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  const id = (await page.getByLabel('Invite link').inputValue()).split('/').pop();
  await expect(page.getByText(/holds everything hidden/)).toBeVisible();
  await choose(page, 'Computer players', 'medium');
  await choose(page, 'Players in total', '6');
  await page.getByRole('button', { name: 'Start with 5 computer players' }).click();

  const game = page.frameLocator('iframe');
  await game.getByRole('button', { name: 'Mark station A' }).click();
  await game.getByRole('button', { name: 'Stay quiet' }).click({ timeout: 15_000 });
  await game
    .getByRole('button', { name: /^Lay track/ })
    .first()
    .click({ timeout: 15_000 });

  const look = async () => (await (await page.request.get(`/api/tables/${id}`)).json()).match;
  await expect.poll(async () => (await look()).observation.state.plays.length).toBeGreaterThan(0);
  let match = await look();
  while (!match.observation.result) {
    const { state, me, seq, turn } = match.observation;
    if (turn.includes(me)) {
      const move = ['lay', spots(netOf(state as View))[0]];
      const r = await (
        await page.request.post(`/api/matches/${match.id}/moves`, { data: { move, seq } })
      ).json();
      expect(r.ok, JSON.stringify(r)).toBe(true);
    } else await page.waitForTimeout(200);
    match = await look();
  }
  await expect(page.getByRole('button', { name: 'Rematch' })).toBeVisible({ timeout: 15_000 });
  await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(6, { timeout: 15_000 });
  expect(errors).toEqual([]);
});
