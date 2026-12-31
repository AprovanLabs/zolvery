import { type APIRequestContext, expect, request, test } from '@playwright/test';
import { legal, NAMES, type View } from '../games/sly-kites/rules';
import { boardsServer } from './boards-server';
import { choose, signIn, unique } from './people';

type Seen = { state: View; me: number; seq: number; turn: number[]; result: unknown };

/** Cuts when it can, otherwise claims a Crane. Allows everything. */
function plain(v: View, me: number) {
  if (v.phase === 'lose') return ['lose', v.flyers[me].hand![0]];
  if (v.phase !== 'act') return ['answer', 'allow'];
  const cut = legal(v, me).find((p) => p.act === 'cut');
  return ['act', cut ? { act: 'cut', target: cut.target } : { act: 'crane' }];
}

test('plays Kite Bluff with bots @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/sly-kites?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const hint = game.getByRole('status');
  const players = game.getByRole('list', { name: 'Players' });
  const hand = game.getByRole('group', { name: 'Your kites' });

  await expect(players.getByRole('listitem')).toHaveCount(3);
  await expect(game.getByRole('region', { name: 'Only you see your kites' })).toBeVisible();
  await expect(game.getByRole('list', { name: 'Claims and challenges' })).toHaveCount(0);

  await game.getByRole('button', { name: 'Hide your kites' }).click();
  await expect(hand.getByRole('img', { name: 'Hidden kite' })).toHaveCount(2);
  await game.getByRole('button', { name: 'Show your kites' }).click();
  await expect(hand.getByRole('img', { name: 'Hidden kite' })).toHaveCount(0);

  const turtle = game.getByRole('button', { name: /^Turtle, / });
  const allow = game.getByRole('button', { name: /^Allow/ });
  const confirm = game.locator('.z-controls button[data-primary]');
  const give = hand.getByRole('button');
  const over = game.getByRole('heading', { name: /You (win|lose)/ });
  while (true) {
    await expect(turtle.or(allow).or(give).or(over).first()).toBeVisible({ timeout: 20_000 });
    if (await turtle.count()) break;
    if (await over.count()) {
      await page.getByRole('button', { name: 'Play again' }).click();
      await expect(over).toHaveCount(0);
    } else if (await allow.count()) await allow.click();
    else {
      await give.first().click();
      await confirm.click();
    }
    await expect(allow.or(give)).toHaveCount(0);
  }

  await expect(game.getByRole('button', { name: /^Cut, Needs height 4/ })).toBeDisabled();
  await turtle.click();
  await expect(hint).toContainText('Whose kites will the Turtle peek at?');
  const picks = players.getByRole('button');
  const next = picks.last();
  const two = (await picks.count()) > 1;
  await picks.first().focus();
  if (two) await page.keyboard.press('ArrowRight');
  await expect(next).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(next).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(picks).toHaveCount(0);

  await game.getByRole('button', { name: /^Crane, / }).click();
  await expect(hint).toContainText('Claim a Crane to climb 3?');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(confirm).toHaveText('Claim Crane');
  await confirm.click();
  await expect(turtle).toHaveCount(0);

  await game.getByText('Kites and moves').click();
  await expect(game.getByText('A Turtle blocks it.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Kite Bluff at an online table', async ({ page }) => {
  test.setTimeout(90_000);
  const s = await boardsServer();
  const guests: APIRequestContext[] = [];
  try {
    const slug = await s.real('sly-kites');
    await page.context().addCookies([await s.cookie('Ada')]);
    for (const name of ['Bo', 'Cy']) {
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
    for (const o of seen) expect(o.state.flyers.filter((f) => f.hand)).toHaveLength(1);
    const api = (seat: number) => seen.findIndex((o) => o.me === seat);
    const me = seen[0].me;

    await page.goto(`${s.url}/table/${table.id}`);
    const game = page.frameLocator('iframe');
    const hint = game.getByRole('status');
    const seats = game.getByRole('list', { name: 'Players' }).getByRole('listitem');
    const confirm = game.locator('.z-controls button[data-primary]');
    await expect(seats).toHaveCount(3);

    const done = new Set<string>();
    let o = await look(0);
    while (!o.result) {
      const who = o.turn[0];
      const { state: v } = await look(api(who));
      const skip = game.getByRole('button', { name: 'Skip ahead' });
      if (who === me) {
        if (await skip.count()) await skip.click().catch(() => {});
        const hand = v.flyers[me].hand!;
        if (v.phase === 'lose') {
          await game.getByRole('group', { name: 'Your kites' }).getByRole('button').first().click();
          await expect(confirm).toHaveText(`Give up ${NAMES[hand[0]]}`);
          await confirm.click();
          done.add('lose');
        } else if (v.phase === 'block') {
          await expect(hint).toContainText('blocks with an Octopus');
          await game.getByRole('button', { name: /^Challenge/ }).click();
          done.add('challenge');
        } else if (v.phase === 'answer') {
          await expect(hint).toContainText('Do you believe it?');
          await game.getByRole('button', { name: /^Allow/ }).click();
          done.add('allow');
        } else {
          const moves = legal(v, me);
          const want = !done.has('octopus') ? 'octopus' : !done.has('turtle') ? 'turtle' : 'cut';
          const p = moves.find((x) => x.act === want) ?? moves.find((x) => x.act === 'crane')!;
          done.add(p.act);
          const name = { climb: 'Climb', cut: 'Cut', ...NAMES }[p.act];
          if (v.flyers[me].height < 6)
            await game.getByRole('button', { name: new RegExp(`^${name}, `) }).click();
          if (p.target !== null) await seats.nth(p.target).getByRole('button').click();
          await confirm.click();
        }
      } else {
        let move: unknown = plain(v, who);
        if (v.phase === 'answer' && v.now!.by === me)
          move = ['answer', v.now!.act === 'octopus' ? 'block' : 'challenge'];
        if (v.phase === 'act') {
          const moves = legal(v, who);
          const cut = moves.find((p) => p.act === 'cut' && p.target === me);
          const peek = moves.find((p) => p.act === 'turtle' && p.target === me);
          if (cut) move = ['act', { act: 'cut', target: me }];
          else if (peek && !done.has('allow')) move = ['act', { act: 'turtle', target: me }];
        }
        const r = await post(all[api(who)], `/matches/${match.id}/moves`, { move, seq: o.seq });
        expect(r.ok, r.reason).toBe(true);
      }
      const was = o.seq;
      await expect.poll(async () => (await look(0)).seq).toBeGreaterThan(was);
      o = await look(0);
    }
    expect(done.has('allow')).toBe(true);
    expect(done.has('challenge')).toBe(true);
    await expect(game.getByRole('heading', { name: /You (win|lose)|A draw/ })).toBeVisible({
      timeout: 20_000,
    });
    await expect(game.getByRole('list', { name: 'Claims and challenges' })).toBeVisible();
    await expect(game.locator('.sk-flyer[data-won]')).toHaveCount(o.state.winners!.length);
  } finally {
    for (const g of guests) await g.dispose();
    await s.close();
  }
});

test('finishes Kite Bluff online with bots', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page.request, unique('ada'));
  await page.goto('/play/sly-kites?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  const id = (await page.getByLabel('Invite link').inputValue()).split('/').pop();
  await expect(page.getByText(/no player's device holds anything hidden/)).toBeVisible();
  await choose(page, 'Computer players', 'medium');
  await choose(page, 'Players in total', '5');
  await page.getByRole('button', { name: 'Start with 4 computer players' }).click();

  const game = page.frameLocator('iframe');
  await expect(game.getByRole('list', { name: 'Players' }).getByRole('listitem')).toHaveCount(5);

  const look = async () => (await (await page.request.get(`/api/tables/${id}`)).json()).match;
  let match = await look();
  while (!match.observation.result) {
    const { state: v, me, seq, turn } = match.observation as Seen;
    if (turn.includes(me)) {
      const res = await page.request.post(`/api/matches/${match.id}/moves`, {
        data: { move: plain(v, me), seq },
      });
      const r = await res.json();
      expect(r.ok, JSON.stringify(r)).toBe(true);
    } else await page.waitForTimeout(200);
    match = await look();
  }
  await expect(page.getByRole('button', { name: 'Rematch' })).toBeVisible({ timeout: 15_000 });
  await expect(game.getByRole('list', { name: 'Claims and challenges' })).toBeVisible({
    timeout: 20_000,
  });
  expect(errors).toEqual([]);
});
