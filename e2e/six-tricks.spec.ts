import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page, test } from '@playwright/test';
import type { PlayingCard } from 'zolvery';
import {
  beaten,
  best,
  type Deal,
  legal,
  made,
  play,
  reachable,
  read,
  retry,
  type State,
  sizeOf,
  start,
  type Table,
  tableOf,
} from '../games/six-tricks/rules';
import { reconfigure, signIn, unique } from './people';

const keyOf = (hands: string[][]) => hands.map((h) => h.slice().sort().join()).join('|');
const bank = new Map<string, Deal>(
  readFileSync('games/six-tricks/puzzles.txt', 'utf8')
    .trim()
    .split(/\n+/)
    .map((line) => {
      const d = read(line);
      return [keyOf(d.hands), d];
    }),
);

// Cards overlap, so press the corner that shows.
const tap = (card: Locator) => card.click({ position: { x: 10, y: 30 } });
const ids = (l: Locator) => l.evaluateAll((els) => els.map((e) => e.getAttribute('data-card')!));

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/six-tricks?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const ready = game.locator('.z-hand button.z-card:enabled');
  await expect(ready.first()).toBeVisible();
  const mine = game.getByRole('group', { name: 'Your hand' }).locator('[data-card]');
  const partner = game.getByRole('group', { name: "Partner's hand" }).locator('[data-card]');
  const left = game.getByRole('img', { name: /^Left defender/ });
  const right = game.getByRole('img', { name: /^Right defender/ });
  const led = await ids(game.locator('.z-play[data-played] [data-card]'));
  const deal = bank.get(
    keyOf([
      await ids(mine),
      [...(await ids(left.locator('[data-card]'))), ...led],
      await ids(partner),
      await ids(right.locator('[data-card]')),
    ]),
  )!;
  expect(deal).toBeTruthy();
  const s: State = start(deal, null);
  const table = () => tableOf(deal, s.played);
  const over = () => made(deal, table()) || beaten(deal, table());
  const card = (c: string) => game.locator(`.z-hand [data-card="${c}"]`);

  /** Hurries the table along until the next card or the end of the try. */
  const settle = async () => {
    await expect
      .poll(async () =>
        game.locator('body').evaluate((b) => {
          const trick = b.querySelector<HTMLElement>('.z-trick[data-skip]');
          trick?.click();
          if (trick) return false;
          return (
            !!b.querySelector('.z-hand button:enabled') ||
            /stopped|Out of tries|You took \d/.test(b.querySelector('.z-status')?.textContent ?? '')
          );
        }),
      )
      .toBe(true);
  };
  const move = async (c: PlayingCard, how: (l: Locator) => Promise<void> = tap) => {
    await how(card(c));
    play(s, c);
    await expect(card(c)).toHaveCount(0);
    await settle();
  };
  const finish = async (pick: (t: Table) => PlayingCard, how?: (l: Locator) => Promise<void>) => {
    while (!over()) await move(pick(table()), how);
  };
  const good = (t: Table) => best(deal, t).card;
  const bad = (t: Table) =>
    legal(t).find((c) => !reachable(deal, tableOf(deal, [...s.played, c]))) ?? legal(t)[0];
  const button = (name: string | RegExp) => game.getByRole('button', { name });
  const again = async (name: string) => {
    await button(name).click();
    retry(s);
    await expect(game.getByText(`Try ${s.tries} of 3`)).toBeVisible();
    await settle();
  };
  return {
    game,
    deal,
    s,
    table,
    mine,
    partner,
    left,
    right,
    ready,
    card,
    move,
    finish,
    good,
    bad,
    button,
    again,
    errors,
    status: game.getByRole('status'),
  };
}

test('plays Six Tricks with all four hands in view @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const g = await open(page);
  const size = sizeOf(g.deal);
  await expect(
    g.game.getByRole('heading', { name: `Take ${g.deal.target} of ${size} tricks` }),
  ).toBeVisible();
  await expect(g.mine).toHaveCount(size);
  await expect(g.partner).toHaveCount(size);
  expect(
    await g.game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);

  // Every defender's cards fit inside their panel, clear of the trick.
  const trick = (await g.game.locator('.z-trick').boundingBox())!;
  for (const side of [g.left, g.right]) {
    const panel = side.locator('.st-suits');
    expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    const box = (await panel.boundingBox())!;
    const apart =
      box.x + box.width <= trick.x + 1 ||
      trick.x + trick.width <= box.x + 1 ||
      box.y + box.height <= trick.y + 1;
    expect(apart).toBe(true);
  }

  await expect(g.button('Start over')).toBeDisabled();
  await g.button(/Hint/).click();
  const hint = g.good(g.table());
  await expect(g.card(hint)).toHaveAccessibleName(/hint/);
  await g.move(hint);

  await g.button('Start over').click();
  await expect(g.status).toContainText('Give up this try');
  await g.button('Keep playing').click();
  await g.button('Start over').click();
  await g.again('Start try 2');
  await expect(g.mine).toHaveCount(size);

  await g.finish(g.bad);
  await expect(g.status).toContainText('The defense stopped you. 1 try left.');
  await g.again('Try again');
  await expect(g.button('Start over')).toBeDisabled();
  await g.finish(g.good);
  await expect(page.getByText('Made in 3 tries')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(g.game.getByText('Try 1 of 3')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('plays Six Tricks by keyboard and shows a winning line', async ({ page }) => {
  test.setTimeout(60_000);
  const g = await open(page);
  const keys = async (l: Locator) => {
    await l.focus();
    await page.keyboard.press('Enter');
  };
  await g.ready.first().focus();
  await g.finish(g.bad, keys);
  await expect(g.button('Try again')).toBeFocused();
  await g.again('Try again');
  await g.finish(g.bad);
  await g.again('Try again');
  await g.finish(g.bad);
  await expect(page.getByText('Out of tries').first()).toBeVisible();
  const line = g.game.getByRole('region', { name: 'One winning line' });
  await expect(line.getByLabel(/^(You|Partner): .*, wins$/)).toHaveCount(g.deal.target);
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(g.mine).toHaveCount(5);
  expect(g.errors).toEqual([]);
});

test('ranks a daily Six Tricks', async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page.request, unique('st'));
  const g = await open(page, 'daily');
  await expect(g.button(/Hint/)).toHaveCount(0);
  await g.finish(g.good);
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fewest tries/ })).toBeVisible();
});
