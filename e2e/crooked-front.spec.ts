import { type APIRequestContext, expect, type FrameLocator, request, test } from '@playwright/test';
import { FIELDS, isleOf, WILDS } from '../games/crooked-front/island';
import { FORTS, tableFor, taken, type View } from '../games/crooked-front/rules';
import { saved, signIn, unique } from './people';

const fight = (game: FrameLocator) => game.getByRole('button', { name: 'Fight', exact: true });
const betray = (game: FrameLocator) => game.getByRole('button', { name: 'Betray', exact: true });

test('leads an assault with bots @phone', async ({ page }) => {
  test.setTimeout(45_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/crooked-front?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  const seats = game.getByRole('list', { name: 'Players' });
  await expect(seats.getByRole('listitem')).toHaveCount(4);
  await expect(game.getByRole('img', { name: /^Vote decides/ })).toBeVisible();
  await expect(game.locator('[data-cell]')).toHaveCount(FIELDS);

  // Covering the role card hides what only this player knows.
  const goal = game.getByText(/^Win by /);
  const forts = game.locator('[aria-label*="hidden fort"]');
  await expect(goal).toBeVisible();
  await expect(forts.first()).toBeVisible();
  await game.getByRole('button', { name: /Hide your role/ }).click();
  await expect(goal).toHaveCount(0);
  await expect(forts).toHaveCount(0);
  await game.getByRole('button', { name: 'Show your role' }).click();
  await expect(goal).toBeVisible();

  // Bots may ask this player to join before their own turn to lead.
  for (;;) {
    await expect(status).toHaveText(/^(Choose a field to attack\.|.* asks you to join)/, {
      timeout: 20_000,
    });
    if ((await status.textContent())?.startsWith('Choose')) break;
    await fight(game).click();
    await expect(status).not.toHaveText(/asks you to join/);
  }

  const open = game.locator('[data-cell]:not([aria-disabled], [aria-label*="failed here"])');
  const cell = game.locator(`[data-cell="${await open.first().getAttribute('data-cell')}"]`);
  await cell.focus();
  await page.keyboard.press('Enter');
  await expect(cell).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(cell).toHaveAttribute('aria-pressed', 'false');
  await cell.click();
  await expect(status).toHaveText(/^Choose an ally to attack/);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const raider = (await game.getByText('Your role: Raider').count()) > 0;
  await seats.getByRole('button').first().click();
  if (raider) {
    await expect(status).toHaveText(/^Attack with .+ to take \d fields?\?$/);
    await fight(game).click();
  }
  await expect(cell).toHaveAttribute('aria-label', /held by wardens|failed here/, {
    timeout: 10_000,
  });
  expect(errors).toEqual([]);
});

test('plays a full war of Crooked Front online', async ({ page, baseURL }) => {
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
    const table = await post(page.request, '/tables', { game: 'crooked-front' });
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
    const raider = seen.findIndex((o) => o.state.roles[o.me] === 'raider');
    const forts = seen[raider].state.forts;
    const { cutOff, targets } = isleOf(seen[0].state.coast);
    seen.forEach((o, i) => {
      expect(o.state.roles.filter(Boolean)).toHaveLength(1);
      expect(o.state.forts.filter((f) => f !== null)).toHaveLength(i === raider ? WILDS : 3);
    });

    await page.goto(`/table/${table.id}`);
    const game = page.frameLocator('iframe');
    const status = game.getByRole('status');
    const seats = game.getByRole('list', { name: 'Players' }).getByRole('listitem');
    await expect(game.locator('[aria-label*="hidden fort"]')).toHaveCount(raider === 0 ? FORTS : 2);

    // Take enough fields to reach the vote, then waste the rest. The raider betrays once.
    const { turns, foothold } = tableFor(4);
    let betrayed = -1;
    let led = false;
    let joined = false;
    for (let k = 0; k < turns; k++) {
      const { state, turn } = await look(0);
      const who = turn[0];
      const open = targets(state.land);
      const gain = (c: number) => 1 + cutOff(state.land, c).length;
      const clear = open.filter((c) => !forts[c]).sort((a, b) => gain(a) - gain(b));
      const wall = open.find((c) => forts[c]);
      const push = taken(state.land) <= foothold;
      const lie = clear.length > 0 && (betrayed < 0 || (!push && wall === undefined));
      const cell = lie || push ? clear[0] : wall!;
      const ally = lie && who !== raider ? raider : who === 0 ? 1 : 0;
      if (lie && betrayed < 0) betrayed = cell;

      if (who === 0 && !led) {
        led = true;
        await expect(status).toHaveText('Choose a field to attack.', { timeout: 15_000 });
        await game.locator(`[data-cell="${cell}"]`).click();
        await seats.nth(ally).getByRole('button').click();
        if (raider === 0) await (lie ? betray(game) : fight(game)).click();
        await expect.poll(async () => (await look(0)).state.phase).toBe('join');
      } else await send(who, ['launch', { cell, ally, betray: lie && who === raider }]);

      if (ally === 0 && !joined) {
        joined = true;
        await expect(status).toHaveText(/asks you to join this assault\.$/, { timeout: 15_000 });
        await (lie && raider === 0 ? betray(game) : fight(game)).click();
        await expect.poll(async () => (await look(0)).state.assaults.length).toBe(k + 1);
      } else await send(ally, ['join', lie && ally === raider]);
    }

    const target = raider === 0 ? 1 : raider;
    for (let k = 0; k < 4; k++) {
      const { turn, seq } = await look(0);
      const who = turn[0];
      if (who === 0) {
        await expect(status).toHaveText('Pick a player to speak about, or stay quiet.', {
          timeout: 15_000,
        });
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

    await expect(status).toHaveText('Who is the raider?');
    await seats.nth(target).getByRole('button').click();
    await expect(game.locator('[aria-label*="fought here"]').first()).toBeVisible();
    await game.getByRole('button', { name: /^Vote for / }).click();
    await expect(status).toHaveText('Waiting for 3 players…');
    for (let i = 1; i < 4; i++) await send(i, ['vote', i === raider ? (raider + 1) % 4 : raider]);

    await expect(page.getByText('The wardens caught a raider')).toBeVisible();
    await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(4);
    await expect(seats.nth(raider)).toContainText('Betrayed');
    await expect(game.locator(`[data-cell="${betrayed}"]`)).toHaveAttribute(
      'aria-label',
      /betrayed/,
    );
    await expect(
      game.getByRole('heading', { name: raider === 0 ? 'You lose' : 'You win' }),
    ).toBeVisible();
  } finally {
    for (const o of all.slice(1)) await o.dispose();
  }
});
