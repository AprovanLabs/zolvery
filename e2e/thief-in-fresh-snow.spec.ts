import { expect, type FrameLocator, type Locator, test } from '@playwright/test';
import type { View } from '../games/thief-in-fresh-snow/rules';
import { saved, seatTwo } from './people';

const COLS = 8;
const cell = (game: FrameLocator, i: number) => game.locator(`[data-cell="${i}"]`);
const foxes = (game: FrameLocator) =>
  game.locator('.z-cell[aria-label*="fox"]:not([aria-label*="seen here"]) > .tf-fox');
const button = (game: FrameLocator, name: string) =>
  game.getByRole('button', { name, exact: true });
const mine = async (game: FrameLocator) =>
  Number(await game.getByRole('button', { name: /Your fox/ }).getAttribute('data-cell'));
const apart = (a: number, b: number) =>
  Math.abs(Math.floor(a / COLS) - Math.floor(b / COLS)) + Math.abs((a % COLS) - (b % COLS));

/** Up to three steps toward the nearest egg. */
function toward(from: number, eggs: number[]) {
  const goal = eggs.reduce((a, b) => (apart(from, b) < apart(from, a) ? b : a));
  const path: number[] = [];
  let at = from;
  while (path.length < 3 && at !== goal) {
    const dr = Math.sign(Math.floor(goal / COLS) - Math.floor(at / COLS));
    at += dr ? dr * COLS : Math.sign(goal - at);
    path.push(at);
  }
  return path;
}

test('sneaks through the snow against the bot @phone', async ({ page, isMobile }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const press = (l: Locator) => (isMobile ? l.tap() : l.click());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/thief-in-fresh-snow?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  await expect(button(game, 'Stay put')).toBeEnabled({ timeout: 10_000 });
  await expect(foxes(game)).toHaveCount(1);
  await expect(button(game, 'Move')).toBeDisabled();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const from = await mine(game);
  const ahead = from >= 36 ? -COLS : COLS;
  const side = from % COLS < COLS - 1 ? 1 : -1;
  const turn = Number((await game.getByText(/^Turn \d+ of 15$/).textContent())!.split(' ')[1]);

  // One square at a time shapes the route, and Cancel drops it.
  await press(cell(game, from + ahead));
  await expect(cell(game, from + ahead)).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toHaveText(/^Leaves (no prints|1 print)\.$/);
  await press(cell(game, from + ahead + side));
  await expect(cell(game, from + ahead)).toHaveAttribute('aria-label', /on your route/);
  await expect(cell(game, from + ahead + side)).toHaveAttribute('aria-label', /destination/);
  await press(button(game, 'Cancel'));
  await expect(button(game, 'Stay put')).toBeEnabled();

  const to = from + 2 * ahead;
  await press(cell(game, to));
  const egg = (await button(game, 'Take egg').count()) > 0;
  if (isMobile) await press(button(game, egg ? 'Take egg' : 'Move'));
  else await press(cell(game, to));
  await expect(game.getByText(`Turn ${turn + 1} of 15`)).toBeVisible({ timeout: 10_000 });
  await expect(button(game, 'Stay put')).toBeEnabled({ timeout: 10_000 });
  const now = await mine(game);
  // A rival may have robbed a fox that took an egg.
  expect(apart(now, to)).toBe(egg && now !== to ? 5 : 0);

  await press(button(game, 'Stay put'));
  await expect(game.getByText(`Turn ${turn + 2} of 15`)).toBeVisible({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('tracks a rival online and reveals both foxes at the end', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const t = await seatTwo(page, browser, baseURL!, 'thief-in-fresh-snow');
  const id = new URL(page.url()).pathname.split('/').pop();
  const pages = [page, t.guest];
  const look = async (i: number) =>
    (await (await pages[i].request.get(`/api/tables/${id}`)).json()).match as {
      id: string;
      observation: { state: View; me: number; seq: number };
    };
  const seen = async (i: number, n: number) =>
    (
      await saved(
        () => look(i),
        (m) => m.observation.state.n >= n,
      )
    ).observation.state;
  const send = async (i: number, path: number[]) => {
    const m = await look(i);
    const r = await pages[i].request.post(`/api/matches/${m.id}/moves`, {
      data: { move: ['sneak', path], seq: m.observation.seq },
    });
    expect((await r.json()).ok).toBe(true);
  };

  const { observation: start } = await look(0);
  expect(start.state.at.filter((i) => i >= 0)).toHaveLength(1);
  const first = start.me;
  const [lead, follow] = first === 0 ? [t.host, t.away] : [t.away, t.host];
  const leadPage = pages[first];

  // The first move, by keyboard.
  const from = (await seen(first, 0)).at[0];
  await cell(lead, from - COLS).focus();
  await leadPage.keyboard.press('Enter');
  await expect(cell(lead, from - COLS)).toHaveAttribute('aria-pressed', 'true');
  await leadPage.keyboard.press('Escape');
  await expect(button(lead, 'Stay put')).toBeEnabled();
  await cell(lead, from - COLS).focus();
  await leadPage.keyboard.press('Enter');
  await leadPage.keyboard.press('Enter');
  await expect(lead.getByRole('status')).toHaveText('Waiting…');

  const after = await seen(1 - first, 1);
  expect(after.at[0]).toBe(-1);
  expect(after.walked).toEqual([]);
  await expect(follow.getByRole('status')).toContainText(
    after.ground[from - COLS] ? 'left no prints.' : 'left 1 print.',
  );
  await expect(foxes(follow)).toHaveCount(1);
  await button(follow, 'Stay put').click();

  // The leader gathers every egg while the other fox waits.
  let n = 2;
  let v = await seen(first, n);
  while (!v.over) {
    const path = toward(v.at[0], v.eggs);
    await send(first, path);
    n++;
    v = await seen(1 - first, n);
    if (v.news?.kind === 'egg' && v.held[0] === 1)
      await expect(cell(follow, path[path.length - 1])).toHaveAttribute(
        'aria-label',
        /fox seen here/,
      );
    if (v.over) break;
    await send(1 - first, []);
    n++;
    v = await seen(first, n);
  }
  await expect(page.getByText('5–0 in eggs')).toBeVisible();
  await expect(t.host.getByText('Both foxes come out of hiding.')).toBeVisible();
  await expect(foxes(t.away)).toHaveCount(2);
  await t.close();
});
