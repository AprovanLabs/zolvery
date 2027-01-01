import { type APIRequestContext, expect, request, test } from '@playwright/test';
import { NAMES, type View } from '../games/four-sluices/rules';
import { saved, signIn, unique } from './people';

test('plays a round of Canal Pirate with bots @phone', async ({ page }) => {
  test.setTimeout(45_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/four-sluices?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  const ring = game.getByRole('region', { name: 'Sluices' });
  await expect(game.getByRole('list', { name: 'Players' }).getByRole('listitem')).toHaveCount(4);
  await expect(game.getByRole('img', { name: 'Boats through: 0 of 9' })).toBeVisible();
  await expect(status).toHaveText('Choose a sluice to go to.');

  // Covering the role hides the sighting too.
  const spotted = ring.getByRole('button', { name: /you spotted a boat/ });
  await expect(spotted).toHaveCount(1);
  await game.getByRole('button', { name: /Hide your role/ }).click();
  await expect(spotted).toHaveCount(0);
  await game.getByRole('button', { name: 'Show your role' }).click();

  const at = (await spotted.getAttribute('aria-label'))!.split(',')[0];
  const next = NAMES[(NAMES.indexOf(at) + 1) % 4];
  await spotted.focus();
  await page.keyboard.press(at[0].toLowerCase());
  await expect(spotted).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(spotted).toHaveAttribute('aria-pressed', 'false');
  await spotted.click();
  await expect(status).toHaveText(`From ${at} you can help at ${at} or ${next}.`);
  await game.getByRole('button', { name: `Go to ${at}` }).click();

  await expect(status).toHaveText(`Help here at ${at} or downstream at ${next}?`, {
    timeout: 15_000,
  });
  await expect(ring.locator('button:enabled')).toHaveCount(2);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await ring.getByRole('button', { name: new RegExp(`^${at},`) }).click();
  await game.getByRole('button', { name: `Help at ${at}` }).click();

  await expect(status).toHaveText(/got through/, { timeout: 15_000 });
  await game.getByRole('button', { name: 'Next round' }).click();
  await expect(game.getByText('Round 2 of 6')).toBeVisible();
  await expect(ring.locator('button:enabled')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('plays Canal Pirate online to the final vote', async ({ page, baseURL }) => {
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
    const table = await post(page.request, '/tables', { game: 'four-sluices' });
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
    const pirate = seen.findIndex((o) => o.state.roles[o.me] === 'pirate');
    for (const o of seen) {
      expect(o.state.roles.filter(Boolean)).toHaveLength(1);
      expect(o.state.rounds[0].boats.filter((b) => b !== null)).toHaveLength(1);
    }

    await page.goto(`/table/${table.id}`);
    const game = page.frameLocator('iframe');
    const status = game.getByRole('status');
    const ring = game.getByRole('region', { name: 'Sluices' });
    const seats = game.getByRole('list', { name: 'Players' }).getByRole('listitem');
    const mill = ring.getByRole('button', { name: /^Mill,/ });
    const work = (i: number) => ['work', { to: 0, jam: i === pirate }];

    // The first round by hand, then three more jams.
    await expect(status).toHaveText('Choose a sluice to go to.', { timeout: 15_000 });
    await mill.click();
    await game.getByRole('button', { name: 'Go to Mill' }).click();
    await expect(status).toHaveText('Waiting for 3 players…');
    for (let i = 1; i < 4; i++) await send(i, ['go', 0]);
    await expect(status).toHaveText('Help here at Mill or downstream at Bridge?');
    await mill.click();
    await game.getByRole('button', { name: pirate === 0 ? 'Jam Mill' : 'Help at Mill' }).click();
    await expect(status).toHaveText('Waiting for 3 players…');
    for (let i = 1; i < 4; i++) await send(i, work(i));
    await expect(status).toHaveText('No boats got through, and Mill was jammed.');
    await expect(ring.getByRole('img', { name: /^Mill, jammed/ })).toBeVisible();

    for (let k = 1; k < 4; k++) {
      for (let i = 0; i < 4; i++) await send(i, ['go', 0]);
      for (let i = 0; i < 4; i++) await send(i, work(i));
    }
    await game.getByRole('button', { name: 'Go to discussion' }).click();

    const target = pirate === 0 ? 1 : pirate;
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

    await expect(status).toHaveText('Who is the Pirate?');
    await seats.nth(target).getByRole('button').click();
    await game.getByRole('button', { name: /^Vote for / }).click();
    await expect(status).toHaveText('Waiting for 3 players…');
    for (let i = 1; i < 4; i++) await send(i, ['vote', i === pirate ? (pirate + 1) % 4 : pirate]);

    await expect(page.getByText('The Keepers caught the Pirate')).toBeVisible();
    await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(4);
    await expect(seats.nth(pirate)).toContainText('Jammed 4×');
    await expect(game.getByRole('region', { name: 'Past rounds' })).toBeVisible();
    await expect(
      game.getByRole('heading', { name: pirate === 0 ? 'You lose' : 'You win' }),
    ).toBeVisible();
  } finally {
    for (const o of all.slice(1)) await o.dispose();
  }
});
