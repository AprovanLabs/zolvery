import { type APIRequestContext, expect, type FrameLocator, request, test } from '@playwright/test';
import {
  combNow,
  crewSizes,
  isWasp,
  type Role,
  seenWasp,
  type View,
} from '../games/sourcomb/rules';
import { boardsServer } from './boards-server';
import { choose, reconfigure, saved, signIn, startGame, toSetup, unique } from './people';

const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);

test('plays Sourcomb with computer players @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/sourcomb?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const roster = game.getByRole('list', { name: 'Players' });
  await expect(roster.getByRole('listitem')).toHaveCount(5);
  await expect(game.getByText('Comb 1 · 0 full, 0 sour')).toBeVisible();

  await game.getByRole('button', { name: /Hide your role/ }).click();
  await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(0);
  await game.getByRole('button', { name: 'Show your role' }).click();

  const lead = game.getByRole('button', { name: 'Propose crew' });
  const quiet = game.getByRole('button', { name: 'Stay quiet' });
  await expect(lead.or(quiet)).toBeVisible({ timeout: 10_000 });
  if (await lead.isVisible()) {
    const picks = roster.getByRole('button');
    await picks.first().focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await lead.click();
  }
  await expect(quiet).toBeVisible();

  await game.getByRole('button', { name: 'Scout', exact: true }).click();
  await expect(game.getByRole('button', { name: 'Say it' })).toBeDisabled();
  await game.getByRole('button', { name: 'Clear' }).click();
  await game.getByRole('button', { name: 'Back crew' }).click();
  await roster.getByRole('button').last().click();
  await game.getByRole('button', { name: 'Suspect', exact: true }).click();
  await expect(game.getByText('I back this crew. I suspect Bot 4.')).toBeVisible();
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  await game.getByRole('button', { name: 'Say it' }).click();

  const approve = game.getByRole('button', { name: 'Approve' });
  await expect(approve).toBeVisible({ timeout: 10_000 });
  await expect(roster.getByRole('listitem').first()).toContainText('Backs the crew');
  await expect(game.locator('.z-roster-seat[data-team]')).toHaveCount(2);
  await approve.click();
  // Votes show only until the next step, which computer players may take at once.
  const votes = roster.getByRole('img', { name: 'voted yes' });
  await expect(votes.or(game.getByText(/^Comb [2-5] /)).first()).toBeVisible({ timeout: 10_000 });
  await expect(game.getByRole('region', { name: 'Crews and votes' })).toHaveCount(0);
  expect(await overflow(game)).toBeLessThanOrEqual(0);

  await reconfigure(page, 'Discussion', 'aloud');
  await expect(game.getByRole('button', { name: 'Approve' }).or(lead)).toBeVisible({
    timeout: 10_000,
  });

  await toSetup(page);
  await page.getByRole('button', { name: 'More settings' }).click();
  await page.getByRole('switch', { name: 'Show past votes during play' }).check();
  await startGame(page);
  await expect(game.getByRole('region', { name: 'Crews and votes' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays a whole game of Sourcomb at an online table', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const s = await boardsServer();
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const others: APIRequestContext[] = [];
  try {
    const slug = await s.real('sourcomb');
    await page.context().addCookies([await s.cookie('Ada')]);
    await phone.addCookies([await s.cookie('Bo')]);
    const away = await phone.newPage();
    for (const name of ['Cy', 'Di', 'Ed']) {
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
    const all = [page.request, away.request, ...others];
    const table = await post(all[0], '/tables', { game: slug });
    for (const o of all.slice(1)) await post(o, `/tables/${table.id}/join`);
    const { match } = await post(all[0], `/tables/${table.id}/start`);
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
    const roles = seen.map((o) => o.state.seats[o.me].seen as Role);
    for (const o of seen) {
      const r = roles[o.me];
      expect(o.state.seats.filter((x) => x.seen)).toHaveLength(
        r === 'bee' ? 1 : r === 'scout' ? 3 : 2,
      );
    }
    const scout = roles.indexOf('scout');
    const stinger = roles.indexOf('stinger');
    const wasps = [0, 1, 2, 3, 4].filter((i) => isWasp(roles[i]));

    await page.goto(`${s.url}/table/${table.id}`);
    await away.goto(`${s.url}/table/${table.id}`);
    const views = [page.frameLocator('iframe'), away.frameLocator('iframe')];
    const seat = (i: number, k: number) => views[i].locator('.z-roster li').nth(k).locator('> *');
    const each = async (phase: View['phase'], move: (i: number) => unknown) => {
      for (const i of (await look(0)).turn) await send(i, move(i));
      await expect.poll(async () => (await look(0)).state.phase).not.toBe(phase);
    };

    // The first crew holds both wasps. Whoever leads in a browser picks by hand.
    const first = (await look(0)).state.leader;
    if (first < 2) {
      for (const w of wasps) await seat(first, w).click();
      await views[first].getByRole('button', { name: 'Propose crew' }).click();
      await expect.poll(async () => (await look(0)).state.phase).toBe('talk');
    } else await send(first, ['propose', wasps]);

    await views[1].getByRole('button', { name: 'Scout', exact: true }).click();
    const named = [0, 2];
    for (const k of named) await seat(1, k).click();
    expect(await overflow(views[1])).toBeLessThanOrEqual(0);
    await views[1].getByRole('button', { name: 'Say it' }).click();
    await expect(seat(0, 1)).toContainText("I'm Scout");
    await expect(seat(0, 1)).toContainText('Wasps: you, Cy');
    await views[0].getByRole('button', { name: 'Stay quiet' }).click();
    await expect(views[0].getByRole('status')).toHaveText('Waiting for 3 players…');
    await saved(
      () => look(0),
      (o) => o.turn.length === 3,
    );
    await each('talk', () => ['speak', {}]);

    await views[0].getByRole('button', { name: 'Reject' }).click();
    await views[1].getByRole('button', { name: 'Approve' }).click();
    await expect(views[1].getByRole('status')).toHaveText('You approved. Waiting for 3 players…');
    await saved(
      () => look(0),
      (o) => o.turn.length === 3,
    );
    expect((await look(2)).state.ballot).toBe(null);
    await each('vote', () => ['vote', true]);
    await expect(views[0].getByText('The crew was approved, 4–1.')).toBeVisible();
    await expect(views[0].getByRole('img', { name: 'voted no' })).toHaveCount(1);

    for (const w of wasps) {
      if (w < 2) {
        await views[w]
          .getByRole('button', { name: w === stinger ? 'Sour the comb' : 'Fill the comb' })
          .click();
        await expect.poll(async () => (await look(w)).turn.includes(w)).toBe(false);
      } else await send(w, ['fill', w === stinger]);
    }
    for (const v of views) {
      await expect(v.getByText('Comb 1 was soured.')).toBeVisible();
      await expect(v.getByRole('img', { name: /Cards in comb 1: .*sour/ })).toBeVisible();
      await expect(v.getByRole('region', { name: 'Crews and votes' })).toHaveCount(0);
    }
    expect(await overflow(views[1])).toBeLessThanOrEqual(0);

    for (let k = 1; k < 4; k++) {
      const { state } = await look(0);
      await send(state.leader, ['propose', [0, 1, 2].slice(0, crewSizes(5)[k])]);
      await each('talk', () => ['speak', {}]);
      await each('vote', () => ['vote', true]);
      await each('fill', () => ['fill', false]);
    }
    await expect(views[0].getByText('The Sting', { exact: true })).toBeVisible();
    await expect(seat(0, stinger)).toHaveAttribute('data-role', 'stinger');
    if (stinger < 2) {
      await seat(stinger, scout).click();
      await views[stinger].getByRole('button', { name: /^Sting / }).click();
    } else await send(stinger, ['guess', scout]);

    await expect(page.getByText('The Stinger found the Scout')).toBeVisible();
    for (const [i, v] of views.entries()) {
      await expect(v.locator('.z-roster-seat[data-role]')).toHaveCount(5);
      await expect(v.getByRole('img', { name: 'Soured, 1 sour card' })).toBeVisible();
      await expect(
        v.getByRole('heading', { name: isWasp(roles[i]) ? 'You win' : 'You lose' }),
      ).toBeVisible();
    }
  } finally {
    for (const o of others) await o.dispose();
    await phone.close();
    await s.close();
  }
});

test('finishes Sourcomb online with nine computer players', async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page.request, unique('ada'));
  await page.goto('/play/sourcomb?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  const id = (await page.getByLabel('Invite link').inputValue()).split('/').pop();
  await expect(page.getByText(/holds everything hidden/)).toBeVisible();
  await choose(page, 'Computer players', 'hard');
  await choose(page, 'Players in total', '10');
  await page.getByRole('button', { name: 'Start with 9 computer players' }).click();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.z-roster li')).toHaveCount(10);

  const look = async () => (await (await page.request.get(`/api/tables/${id}`)).json()).match;
  let match = await look();
  while (!match.observation.result) {
    const { state, me, seq, turn } = match.observation;
    if (turn.includes(me)) {
      const v = state as View;
      const move =
        v.phase === 'pick'
          ? ['propose', [0, 1, 2, 3, 4].slice(0, crewSizes(10)[combNow(v)])]
          : v.phase === 'talk'
            ? ['speak', { lean: true }]
            : v.phase === 'vote'
              ? ['vote', true]
              : v.phase === 'fill'
                ? ['fill', false]
                : ['guess', v.seats.findIndex((x) => !seenWasp(x))];
      const res = await page.request.post(`/api/matches/${match.id}/moves`, {
        data: { move, seq },
      });
      const r = await res.json();
      expect(r.ok, JSON.stringify(r)).toBe(true);
    } else await page.waitForTimeout(200);
    match = await look();
  }
  await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(10, { timeout: 15_000 });
});
