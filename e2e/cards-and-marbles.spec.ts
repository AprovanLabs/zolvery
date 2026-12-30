import {
  type APIRequestContext,
  expect,
  type FrameLocator,
  type Locator,
  request,
  test,
} from '@playwright/test';
import { cardName, type Observation, type Random } from 'zolvery';
import type { LiveMatch, MoveReply, Table } from 'zolvery/platform';
import { tableOf } from '../games/cards-and-marbles/board';
import { choose } from '../games/cards-and-marbles/bot';
import { aimed, choice, NONE, take } from '../games/cards-and-marbles/pick';
import { playableCards, rescue, type View } from '../games/cards-and-marbles/rules';
import { choose as pick, signIn, unique } from './people';

const cleanup: (() => unknown)[] = [];
test.afterEach(async () => {
  for (const f of cleanup.splice(0).reverse()) await f();
});

const random: Random = {
  next: () => 0.5,
  int: (min) => min,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
};

async function post(api: APIRequestContext, path: string, data: object = {}) {
  const r = await api.post(`/api${path}`, { data });
  expect(r.ok(), await r.text()).toBe(true);
  return r.json();
}

async function person(baseURL: string, name: string) {
  const api = await request.newContext({ baseURL });
  cleanup.push(() => api.dispose());
  await signIn(api, unique(name));
  return api;
}

const look = async (api: APIRequestContext, id: string): Promise<LiveMatch> =>
  (await (await api.get(`/api/matches/${id}`)).json()) as LiveMatch;

/** Plays the turn through the API, as a bot would. */
async function auto(api: APIRequestContext, id: string, o: Observation<View>) {
  const r: MoveReply = await post(api, `/matches/${id}/moves`, {
    move: choose(o.state, o.me!, 'medium', random),
    seq: o.seq,
  });
  expect(r.ok, r.reason).toBe(true);
  return r.match;
}

/** Plays one turn on the screen. */
async function turnByHand(
  game: FrameLocator,
  o: Observation<View>,
  press: (l: Locator) => Promise<void>,
) {
  const v = o.state;
  const t = tableOf(v);
  const hand = game.getByRole('group', { name: 'Your hand' });
  const cards = playableCards(t, o.me!, v.hand);
  const primary = game.locator('.c-actions .z-button[data-primary]');
  if (!cards.length) {
    if (await game.getByRole('button', { name: 'Roll' }).count()) return press(primary);
    await press(hand.getByRole('button').first());
    return press(game.getByRole('button', { name: /^Discard/ }));
  }
  const card = cards.find((c) => c[0] !== '7') ?? cards[0];
  await press(hand.getByRole('button', { name: cardName(card) }));
  let d = { ...NONE, card: card as string | null };
  let c = choice(t, o.me!, card[0], d);
  if (!c.seven) {
    if (!c.shown.length) await press(game.locator('.c-hit[data-kind="source"]').first());
    return press(
      game.locator('.c-hit:is([data-kind="go"], [data-kind="hit"], [data-kind="swap"])').first(),
    );
  }
  for (;;) {
    if (c.from < 0) {
      await press(game.locator('.c-hit[data-kind="source"]').first());
      d = { ...d, from: c.sources[0] };
      c = choice(t, o.me!, '7', d);
    }
    await expect(game.getByRole('status')).toContainText(`${c.left} step`);
    const r = take(c, d, aimed(c, d)!);
    await press(primary);
    if (r.kind !== 'draft') return;
    d = r.draft;
    c = choice(t, o.me!, '7', d);
  }
}

test('plays Cards and Marbles online from two devices @phone', async ({
  page,
  browser,
  baseURL,
  isMobile,
}) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const other = await browser.newContext({
    baseURL,
    viewport: isMobile ? { width: 1280, height: 800 } : { width: 360, height: 740 },
  });
  cleanup.push(() => other.close());
  const guest = await other.newPage();
  guest.on('pageerror', (e) => errors.push(e.message));
  await signIn(page.request, unique('ada'));
  await signIn(guest.request, unique('bo'));
  const apis = [
    page.request,
    guest.request,
    await person(baseURL!, 'cy'),
    await person(baseURL!, 'di'),
  ];

  const { id } = await post(apis[0], '/tables', { game: 'cards-and-marbles', casual: false });
  for (const a of apis.slice(1)) await post(a, `/tables/${id}/join`);
  const table: Table = await post(apis[0], `/tables/${id}/start`);
  const match = table.match!.id;
  const seen = async (i: number) => (await look(apis[i], match)).observation as Observation<View>;

  await page.goto(`/table/${id}`);
  await guest.goto(`/table/${id}`);
  const games = [page.frameLocator('iframe'), guest.frameLocator('iframe')];
  for (const g of games) {
    await expect(g.locator('.z-seat')).toHaveCount(4);
    await expect(g.locator('.c-marble')).toHaveCount(16);
    expect(
      await g.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  }

  // Each device holds only its own cards.
  const first = await Promise.all([0, 1, 2, 3].map(seen));
  const all = first.flatMap((o) => [...o.state.hand, ...o.state.folded]);
  expect(new Set(all).size).toBe(20);
  for (const i of [0, 1]) {
    const mine = [...first[i].state.hand, ...first[i].state.folded];
    for (const c of mine)
      await expect(games[i].getByLabel(cardName(c), { exact: true })).toHaveCount(1);
    for (const c of first[2].state.hand)
      await expect(games[i].getByLabel(cardName(c), { exact: true })).toHaveCount(0);
  }

  const played = [0, 0];
  let o = first[0];
  while (played[0] < 3 || played[1] < 2) {
    const i = o.turn[0];
    const now = i === 0 ? o : await seen(i);
    if (i > 1 || played[i] >= 3) {
      await auto(apis[i], match, now);
      o = await seen(0);
      continue;
    }
    const g = games[i];
    await expect(g.locator('.c-hand button:enabled').first()).toBeVisible();
    await turnByHand(g, now, (l) => (i === 0 && isMobile ? l.tap() : l.click()));
    await expect.poll(async () => (await seen(0)).seq).toBeGreaterThan(now.seq);
    o = await seen(0);
    played[i]++;
    // The other device sees the card that was played.
    const done = o.state.done[i]!;
    const after = await seen(1 - i);
    const quiet = after.state.done[1 - i];
    const calm = !after.state.done.some(
      (x, k) =>
        x && k !== 1 - i && x.n > (quiet?.n ?? -1) && (x.hit.includes(1 - i) || x.other === 1 - i),
    );
    if (done.card && calm && after.turn[0] > 1)
      await expect(games[1 - i].locator('.c-news')).toHaveAttribute(
        'aria-label',
        new RegExp(cardName(done.card)),
      );
  }

  await post(apis[3], `/tables/${id}/forfeit`, { match });
  for (const g of games) await expect(g.getByRole('status')).toHaveText('The match ended early.');
  expect(errors).toEqual([]);
});

test('finishes a six-seat Cards and Marbles game with bots and the die', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page.request, unique('ada'));
  const { id } = await post(page.request, '/tables', {
    game: 'cards-and-marbles',
    settings: { marbles: '2', dice: true },
    direct: false,
  });
  await post(page.request, `/tables/${id}/setup`, { bots: { strength: 'medium', seats: 6 } });
  let m: LiveMatch = (await post(page.request, `/tables/${id}/start`)).match;
  const settle = async () => {
    while (m.botting) {
      await page.waitForTimeout(150);
      m = await look(page.request, m.id);
    }
  };
  await settle();

  await page.goto(`/table/${id}`);
  const game = page.frameLocator('iframe');
  await expect(game.locator('.z-seat')).toHaveCount(6);
  await expect(game.locator('.c-marble')).toHaveCount(12);

  // One turn by keyboard.
  const o = m.observation as Observation<View>;
  if (!o.result) {
    const cards = playableCards(tableOf(o.state), o.me!, o.state.hand);
    if (!cards.length) {
      await expect(game.getByRole('button', { name: 'Roll' })).toBeVisible();
      await game.getByRole('button', { name: 'Roll' }).press('r');
      await expect(game.locator('.z-die.c-news')).toBeVisible();
    } else {
      const card = game.locator('.c-hand button:enabled').first();
      await card.focus();
      await page.keyboard.press('Enter');
      await expect(card).toHaveAttribute('aria-pressed', 'true');
      await expect(game.locator('.c-hit:focus')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(card).toHaveAttribute('aria-pressed', 'false');
      await page.keyboard.press('Enter');
      await expect(game.locator('.c-hit:focus')).toHaveCount(1);
      if (cards[0][0] === '7') await game.locator('.c-actions [data-primary]').press('Enter');
      else await page.keyboard.press('Enter');
    }
    await expect
      .poll(async () => (await look(page.request, m.id)).observation.seq)
      .toBeGreaterThan(o.seq);
  }

  m = await look(page.request, m.id);
  await settle();
  while (!m.observation.result) {
    m = await auto(page.request, m.id, m.observation);
    await settle();
  }
  await expect(page.getByRole('button', { name: 'Rematch' })).toBeVisible({ timeout: 15_000 });
  await expect(game.locator('.z-seat[aria-current="true"]')).not.toHaveCount(0);
  expect(errors).toEqual([]);
});

test('spends the chosen card on a roll @phone', async ({ page, isMobile }) => {
  test.setTimeout(60_000);
  await signIn(page.request, unique('ada'));
  const { id } = await post(page.request, '/tables', {
    game: 'cards-and-marbles',
    settings: { dice: true },
    direct: false,
  });
  await post(page.request, `/tables/${id}/setup`, { bots: { strength: 'easy', seats: 4 } });
  let m: LiveMatch = (await post(page.request, `/tables/${id}/start`)).match;
  const settle = async () => {
    while (m.botting) {
      await page.waitForTimeout(150);
      m = await look(page.request, m.id);
    }
  };
  const stuck = (o: Observation<View>) =>
    !o.result &&
    o.state.hand.length > 1 &&
    !playableCards(tableOf(o.state), o.me!, o.state.hand).length &&
    !!rescue(tableOf(o.state), o.me!);
  await settle();
  for (let k = 0; k < 12 && !stuck(m.observation); k++) {
    if (!m.observation.result) await post(page.request, `/tables/${id}/forfeit`, { match: m.id });
    m = (await post(page.request, `/tables/${id}/rematch`)).match;
    await settle();
  }
  const o = m.observation as Observation<View>;
  expect(stuck(o)).toBe(true);
  const [low] = o.state.hand;
  const high = o.state.hand[o.state.hand.length - 1];

  await page.goto(`/table/${id}`);
  const game = page.frameLocator('iframe');
  const hand = game.getByRole('group', { name: 'Your hand' });
  const card = (c: typeof low) => hand.getByRole('button', { name: cardName(c) });
  const press = (l: Locator) => (isMobile ? l.tap() : l.click());
  await expect(card(low)).toHaveAttribute('aria-pressed', 'true');
  await press(card(high));
  await expect(card(high)).toHaveAttribute('aria-pressed', 'true');
  await expect(card(low)).toHaveAttribute('aria-pressed', 'false');
  await press(game.getByRole('button', { name: 'Roll' }));
  await expect(game.locator('.z-die.c-news')).toBeVisible();
  const after = (await look(page.request, m.id)).observation as Observation<View>;
  expect(after.state.done[o.me!]).toMatchObject({ kind: 'roll', card: high });
});

test('sets up Cards and Marbles for online play only @phone', async ({ page }) => {
  await signIn(page.request, unique('ada'));
  await page.goto('/play/cards-and-marbles');
  await pick(page, 'Marbles', '3');
  await page.getByRole('switch', { name: 'Roll a 1 or 6 when stuck' }).check();
  await expect(page.getByRole('button', { name: /^Start (game|practice)$/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Open a table' }).click();
  const id = (await page.getByLabel('Invite link').inputValue()).split('/').pop();
  const table: Table = await (await page.request.get(`/api/tables/${id}`)).json();
  expect(table.settings).toEqual({ marbles: '3', dice: true });
});
