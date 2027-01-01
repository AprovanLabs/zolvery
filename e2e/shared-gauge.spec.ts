import { type APIRequestContext, expect, request, test } from '@playwright/test';
import {
  canAsk,
  current,
  given,
  remaining,
  signed,
  sum,
  type View,
} from '../games/shared-gauge/rules';
import { boardsServer } from './boards-server';
import { choose, saved, signIn, unique } from './people';

type Seen = { state: View; me: number; seq: number; turn: number[]; result: unknown };
const left = (v: View, i: number) => remaining(current(v).hands[i]!, given(current(v), i))!;
const others = (v: View, i: number) =>
  v.roles.map((_, j) => j).filter((j) => canAsk(current(v), i, j));

test('plays Shared Gauge with bots @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/shared-gauge?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const hint = game.getByRole('status');
  const players = game.getByRole('list', { name: 'Players' });
  const hand = game.getByRole('group', { name: /^Your hand/ });

  await expect(game.getByText('Round 1 of 3')).toBeVisible();
  await expect(game.getByRole('region', { name: 'Only you see your cards' })).toBeVisible();
  await expect(game.getByRole('region', { name: 'Claims and cards' })).toHaveCount(0);
  await expect(players.getByRole('listitem')).toHaveCount(4);
  await expect(game.getByRole('img', { name: 'Gauge at 4 of 12' })).toBeVisible();

  // Covering the role card hides the cards too.
  await game.getByRole('button', { name: /Hide your role/ }).click();
  await expect(hand.getByRole('img', { name: 'Hidden card' })).toHaveCount(3);
  await game.getByRole('button', { name: 'Show my role' }).click();
  await expect(hand.getByRole('img', { name: 'Hidden card' })).toHaveCount(0);

  await game
    .getByRole('group', { name: 'Claim a total' })
    .getByRole('button', { name: '+2' })
    .click();
  await expect(game.getByText('My cards add up to +2.')).toBeVisible();
  const say = game.getByRole('button', { name: 'Say it' });
  const claim = async () => {
    await say.click();
    await expect(say).toHaveCount(0);
  };
  await claim();

  const picks = players.getByRole('button');
  const cards = hand.getByRole('button');
  const over = game.getByRole('heading', { name: /You (win|lose)/ });
  let asked = false;
  let gave = false;
  while (!(asked && gave)) {
    await expect(picks.or(cards).or(say).or(over).first()).toBeVisible({ timeout: 20_000 });
    if (await over.count()) break;
    if (await say.count()) await claim();
    else if (await cards.count()) {
      await cards.first().click();
      await expect(cards).toHaveCount(0);
      gave = true;
    } else {
      await picks.first().focus();
      await page.keyboard.press('ArrowRight');
      await expect(picks.nth(1)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(picks.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
      await expect(picks.nth(1)).toHaveAttribute('aria-pressed', 'false');
      await picks.first().click();
      await expect(hint).toContainText('will choose which card to give');
      const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await game.getByRole('button', { name: /^Ask .* for a card$/ }).click();
      await expect(picks).toHaveCount(0);
      asked = true;
    }
  }
  expect(errors).toEqual([]);
});

test('plays Shared Gauge at an online table', async ({ page }) => {
  test.setTimeout(60_000);
  const s = await boardsServer();
  const guests: APIRequestContext[] = [];
  try {
    const slug = await s.real('shared-gauge');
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
    }
    const api = (seat: number) => seen.findIndex((o) => o.me === seat);
    const send = async (seat: number, move: unknown) => {
      const i = api(seat);
      const r = await post(all[i], `/matches/${match.id}/moves`, {
        move,
        seq: (await look(i)).seq,
      });
      expect(r.ok, r.reason).toBe(true);
    };
    const me = seen[0].me;
    const mine = sum(current(seen[0].state).hands[me]!);
    const thief = seen.find((o) => o.state.roles[o.me] === 'thief')!.me;
    const liar = (me + 1) % 4;

    await page.goto(`${s.url}/table/${table.id}`);
    const game = page.frameLocator('iframe');
    const seats = game.getByRole('list', { name: 'Players' }).getByRole('listitem');
    await expect(game.getByText(`My cards add up to ${signed(mine)}.`)).toBeVisible();
    await game.getByRole('button', { name: 'Say it' }).click();
    await expect(game.getByRole('status')).toContainText('Waiting for 3 players');
    for (const o of seen.slice(1))
      await send(o.me, ['claim', o.me === liar ? mine : sum(current(o.state).hands[o.me]!)]);
    await expect(game.getByText(`claimed your ${signed(mine)}. That is a lie.`)).toBeVisible();
    await expect(seats.nth(liar)).toContainText('Lying');
    await expect(game.getByRole('region', { name: 'Claims and cards' })).toHaveCount(0);

    // Everyone asks this player when they can, and drains the gauge.
    let o = await look(0);
    let asked = false;
    let gave = false;
    while (!o.result) {
      const who = o.turn[0];
      const { state: v } = await look(api(who));
      if (v.phase === 'claim') {
        const total = sum(current(v).hands[who]!);
        if (who === me) await game.getByRole('button', { name: 'Say it' }).click();
        else await send(who, ['claim', total]);
      } else if (v.phase === 'ask') {
        const opts = others(v, who);
        const to = opts.includes(me) ? me : opts[0];
        if (who === me) {
          await seats.nth(to).getByRole('button').click();
          await game.getByRole('button', { name: /^Ask .* for a card$/ }).click();
          asked = true;
        } else await send(who, ['ask', to]);
      } else {
        const hand = left(v, who);
        const low = Math.min(...hand);
        if (who === me) {
          await game
            .getByRole('group', { name: /^Your hand/ })
            .getByRole('button')
            .nth(hand.indexOf(low))
            .click();
          gave = true;
        } else await send(who, ['give', low]);
      }
      const was = o.seq;
      await expect.poll(async () => (await look(0)).seq).toBeGreaterThan(was);
      o = await look(0);
    }
    expect(asked || gave).toBe(true);
    await expect(page.getByText('The Thief wins')).toBeVisible();
    await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(4);
    await expect(
      game.getByRole('heading', { name: thief === me ? 'You win' : 'You lose' }),
    ).toBeVisible();
    await expect(game.getByRole('region', { name: 'Claims and cards' })).toBeVisible();
  } finally {
    for (const g of guests) await g.dispose();
    await s.close();
  }
});

test('finishes Shared Gauge online with bots', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page.request, unique('ada'));
  await page.goto('/play/shared-gauge?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  const id = (await page.getByLabel('Invite link').inputValue()).split('/').pop();
  await expect(page.getByText(/holds everything hidden/)).toBeVisible();
  await choose(page, 'Computer players', 'medium');
  await choose(page, 'Players in total', '6');
  await page.getByRole('button', { name: 'Start with 5 computer players' }).click();

  const game = page.frameLocator('iframe');
  await game.getByRole('button', { name: 'Say it' }).click();
  await expect(game.getByRole('button', { name: 'Say it' })).toHaveCount(0);

  const look = async () => (await (await page.request.get(`/api/tables/${id}`)).json()).match;
  let match = await saved(look, (m) => m.observation.state.phase !== 'claim');
  while (!match.observation.result) {
    const { state: v, me, seq, turn } = match.observation as Seen;
    if (turn.includes(me)) {
      const move =
        v.phase === 'claim'
          ? ['claim', sum(current(v).hands[me]!)]
          : v.phase === 'ask'
            ? ['ask', others(v, me)[0]]
            : ['give', Math.max(...left(v, me))];
      const res = await page.request.post(`/api/matches/${match.id}/moves`, {
        data: { move, seq },
      });
      const r = await res.json();
      expect(r.ok, JSON.stringify(r)).toBe(true);
    } else await page.waitForTimeout(200);
    match = await look();
  }
  await expect(page.getByRole('button', { name: 'Rematch' })).toBeVisible({ timeout: 15_000 });
  await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(6, { timeout: 15_000 });
  expect(errors).toEqual([]);
});
