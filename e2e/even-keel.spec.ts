import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { bestOf, type PlayingCard, rankValue } from 'zolvery';
import { legal, total, type View } from '../games/even-keel/rules';
import { saved, signIn, unique } from './people';

/** Checks the layout once animations, such as the winners' cheer, have settled. */
const fits = (game: FrameLocator) =>
  expect
    .poll(() => game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(0);
const playable = (game: FrameLocator) =>
  game.getByRole('group', { name: 'Your hand' }).locator('button:enabled');

/** The card likeliest to tip the trick. */
function spoiler(v: View) {
  const moves = legal(v.cards, v.trick, v.roles.includes('stowaway'));
  const [low, high] = v.ranges[v.done.length];
  const left = v.seats - v.trick.length - 1;
  const miss = (card: PlayingCard) =>
    Math.abs(total(v.trick) + rankValue(card) + 5.5 * left - (low + high) / 2);
  return bestOf(moves, miss)!;
}

test('plays Even Keel with computer players @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/even-keel?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.getByRole('region', { name: 'Only you see your cards' })).toBeVisible();
  await expect(game.locator('.k-range')).toHaveText(/^\d+–\d+$/);
  await fits(game);

  await game.getByRole('button', { name: /Hide your role/ }).click();
  await game.getByRole('button', { name: 'Show your role' }).click();

  const first = playable(game).first();
  await first.hover();
  await expect(game.getByText('Would be')).toBeVisible();
  await first.focus();
  await page.keyboard.press('Enter');

  const row = game.getByRole('button', { name: /^Trick 1:/ });
  await expect(game.getByText(/^Trick 1: \d+ is/)).toBeVisible({ timeout: 15_000 });
  await expect(row).toHaveCount(0);

  // Play on to the end, speaking and voting if the voyage stops.
  const quiet = game.getByRole('button', { name: 'Stay quiet' });
  const pick = game.getByRole('button', { name: 'Pick a player' });
  const end = game.getByRole('heading', { name: /^You (win|lose)$/ });
  for (;;) {
    await expect(first.or(quiet).or(pick).or(end).first()).toBeVisible({ timeout: 20_000 });
    if (await end.isVisible()) break;
    if (await quiet.isVisible()) {
      await quiet.click();
      await expect(quiet).toHaveCount(0);
    } else if (await pick.isVisible()) {
      await game.getByRole('list', { name: 'Players' }).getByRole('button').first().click();
      await game.getByRole('button', { name: /^Name / }).click();
      await expect(end).toBeVisible({ timeout: 15_000 });
    } else {
      const before = await game.locator('.z-hand .z-card').count();
      await playable(game).last().click();
      await expect
        .poll(
          async () =>
            (await game.locator('.z-hand .z-card').count()) !== before ||
            (await end.isVisible()) ||
            (await game.locator('.z-roster').count()) > 0,
        )
        .toBe(true);
    }
  }
  await expect(game.locator('.z-roster-seat[data-role]')).toHaveCount(3);
  await expect(game.locator('.z-roster-seat[data-role="stowaway"]')).toHaveCount(1);
  await row.click();
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await expect(game.locator('.k-detail li')).toHaveCount(3);
  await fits(game);
  expect(errors).toEqual([]);
});

test('three players talk and vote at an online table', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const contexts = [await browser.newContext({ baseURL }), await browser.newContext({ baseURL })];
  const pages: Page[] = [page, ...(await Promise.all(contexts.map((c) => c.newPage())))];
  const names = ['ada', 'bo', 'cy'].map(unique);
  for (const [i, p] of pages.entries()) await signIn(p.request, names[i]);

  await page.goto('/play/even-keel?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  const link = await page.getByLabel('Invite link').inputValue();
  const id = link.split('/').pop();
  await expect(page.getByText(/holds everything hidden/)).toBeVisible();
  for (const p of pages.slice(1)) {
    await p.goto(link);
    await p.getByRole('button', { name: 'Join table' }).click();
    await expect(p.getByRole('button', { name: 'Join table' })).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Start with 3 players' }).click();
  const games = pages.map((p) => p.frameLocator('iframe'));
  for (const g of games) await expect(g.getByText(/^Trick 1 ·/)).toBeVisible();

  const look = async (i: number) =>
    (await (await pages[i].request.get(`/api/tables/${id}`)).json()).match as {
      id: string;
      observation: { state: View; me: number; seq: number; turn: number[] };
    };
  const send = async (i: number, move: unknown) => {
    const m = await look(i);
    const r = await pages[i].request.post(`/api/matches/${m.id}/moves`, {
      data: { move, seq: m.observation.seq },
    });
    expect((await r.json()).ok).toBe(true);
  };
  const seen = await Promise.all(pages.map((_, i) => look(i)));
  const at = (seat: number) => seen.findIndex((m) => m.observation.me === seat);
  for (const { observation: o } of seen) expect(o.state.roles.filter(Boolean)).toHaveLength(1);
  const stowaway = seen.find((m) => m.observation.state.roles.includes('stowaway'))!.observation.me;

  // The first card goes through the hand, the rest through the API.
  const leader = at(seen[0].observation.turn[0]);
  await playable(games[leader]).first().click();
  await expect(games[(leader + 1) % 3].locator('.z-play[data-played]')).toHaveCount(1);
  await saved(
    () => look(0),
    (m) => m.observation.seq > seen[0].observation.seq,
  );
  for (;;) {
    const { observation: o } = await look(0);
    if (o.state.phase !== 'play') break;
    const i = at(o.turn[0]);
    await send(i, ['play', spoiler((await look(i)).observation.state)]);
  }

  const { observation: now } = await look(0);
  if (now.state.phase === 'talk') {
    const speaker = at(now.turn[0]);
    const target = (now.turn[0] + 1) % 3;
    const g = games[speaker];
    await g
      .getByRole('list', { name: 'Players' })
      .getByRole('button', { name: new RegExp(`^${names[at(target)]}`) })
      .click({ timeout: 10_000 });
    await g.getByRole('button', { name: 'Suspect', exact: true }).click();
    await g.getByRole('group', { name: 'Because of trick' }).getByRole('button').first().click();
    await expect(g.getByText(`“I suspect ${names[at(target)]} after trick 1.”`)).toBeVisible();
    await g.getByRole('button', { name: 'Say it' }).click();
    await expect(games[at(target)].getByText('Suspects you')).toBeVisible();
    await saved(
      () => look(0),
      (m) => m.observation.seq > now.seq,
    );
    await send(at(target), ['speak', {}]);
    await send(at((target + 1) % 3), ['speak', {}]);

    const voter = at((stowaway + 1) % 3);
    await games[voter]
      .getByRole('list', { name: 'Players' })
      .getByRole('button', { name: new RegExp(`^${names[at(stowaway)]}`) })
      .click();
    await games[voter].getByRole('button', { name: `Name ${names[at(stowaway)]}` }).click();
    await expect(games[at(stowaway)].getByRole('img', { name: /voted/ })).toHaveCount(1);
    const hidden = await saved(
      () => look(at(stowaway)),
      (m) => m.observation.turn.length === 2,
    );
    expect(hidden.observation.state.votes).toEqual([null, null, null]);
    await send(at((stowaway + 2) % 3), ['vote', stowaway]);
    await send(at(stowaway), ['vote', (stowaway + 1) % 3]);
    await expect(pages[voter].getByText('The crew finds the stowaway')).toBeVisible();
    await expect(games[at(stowaway)].getByRole('heading', { name: 'You lose' })).toBeVisible();
  }
  for (const g of games)
    await expect(g.locator('.z-roster-seat[data-role]')).toHaveCount(3, { timeout: 10_000 });
  for (const c of contexts) await c.close();
});
