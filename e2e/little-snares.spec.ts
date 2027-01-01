import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page, test } from '@playwright/test';
import type { Json } from 'zolvery/runtime';
import { sceneOf } from '../games/little-snares/art';
import {
  glide,
  PIECES,
  readField,
  sameAs,
  solve,
  solvedAt,
  targets,
  unpackWay,
} from '../games/little-snares/snare';
import { BOX } from '../games/little-snares/stage';
import { boardsServer } from './boards-server';
import { openSheet } from './sheet';

const CODE: Record<string, string> = { empty: '.' };
for (const ch in PIECES) CODE[PIECES[ch].name.toLowerCase()] = ch;

async function read(cells: Locator) {
  const labels = await cells.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!));
  return labels.map((l) => CODE[l.split(', ')[2]]).join('');
}

async function solveOn(cells: Locator, from = 0, way?: number[]) {
  const path = way ?? solve(readField(await read(cells))).way!;
  for (const t of path.slice(from)) await cells.nth(t).click();
}

/** How many pairs of characters are drawn over each other. */
const overlaps = (game: ReturnType<Page['frameLocator']>) =>
  game.locator('[data-mover]').evaluateAll((els, box) => {
    const all = els.map((el, i) => {
      const r = el.getBoundingClientRect();
      const [w, h] = i ? box.imp : box.wisp;
      const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
      return { x, y, w: w * r.width, h: h * r.height };
    });
    let n = 0;
    all.forEach((a, i) => {
      for (const b of all.slice(i + 1))
        if (Math.abs(a.x - b.x) < a.w + b.w && Math.abs(a.y - b.y) < a.h + b.h) n++;
    });
    return n;
  }, BOX);

/** Moves that wander until none are left. */
function wander(board: string, n: number) {
  const f = readField(board);
  const out: number[] = [];
  let p = f.start;
  for (let i = 0; i < n; i++) {
    const t = targets(f, p).find((c) => !solvedAt(f, glide(f, p, c)))!;
    out.push(t);
    p = glide(f, p, t);
  }
  return out;
}

test('solves, rates, and builds in Little Snares @phone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { game, cells, errors, status, button, drag } = await openSheet(
    page,
    'little-snares',
    'Board',
  );
  await expect(game.getByText('Puzzle 1 of 3')).toBeVisible();
  await expect(status).toContainText('Tap a shaded square');
  await expect(button('Undo')).toBeDisabled();

  const board = await read(cells);
  const f = readField(board);
  const way = solve(f).way!;
  const left = (n: number) =>
    expect(game.getByRole('img', { name: `Moves left: ${n} of ${way.length}` })).toBeVisible();

  await cells.nth(f.start.imps[0]).click();
  await expect(status).toContainText(/imp:/i);

  await drag(f.start.wisp, way[0]);
  await left(way.length - 1);
  await expect(cells.nth(way[0])).toHaveAccessibleName(/wisp/);
  expect(await overlaps(game)).toBe(0);
  // The wisp is drawn inside the cell it moved to.
  const [spot, wisp] = [
    (await cells.nth(way[0]).boundingBox())!,
    (await game.locator('[data-mover]').first().boundingBox())!,
  ];
  expect(Math.abs(wisp.x + wisp.width / 2 - spot.x - spot.width / 2)).toBeLessThan(spot.width / 2);
  expect(Math.abs(wisp.y + wisp.height / 2 - spot.y - spot.height / 2)).toBeLessThan(
    spot.height / 2,
  );
  await button('Undo').click();
  await left(way.length);

  await solveOn(cells, 0, wander(board, way.length));
  await expect(status).toContainText('Out of moves');
  expect(await overlaps(game)).toBe(0);
  await button('Hint').click();
  await expect(status).toContainText('ringed square');
  await expect(game.locator('[aria-label$="hint"]')).toHaveCount(1);
  if (await button('Reset').isEnabled()) await button('Reset').click();
  await left(way.length);

  await solveOn(cells, 0, way);
  await expect(status).toContainText(`Solved in ${way.length} moves`);
  await game.getByRole('button', { name: 'Brilliant' }).click();

  await expect(game.getByText('Puzzle 2 of 3')).toBeVisible();
  await button('Give up').click();
  await button('Keep trying').click();
  await button('Give up').click();
  await button('Show solution').click();
  await expect(status).toContainText('one way to solve it');
  await game.getByRole('button', { name: 'So-so' }).click();

  await expect(game.getByText('Puzzle 3 of 3')).toBeVisible();
  await solveOn(cells);
  await game.getByRole('button', { name: 'Clever' }).click();

  await expect(game.getByRole('heading', { name: 'Build your own' })).toBeVisible();
  await expect(status).toContainText('Too easy');
  await expect(button('Try it')).toBeDisabled();
  await button('Clear').click();
  await expect(status).toContainText('Place the wisp');

  const kit = game.getByRole('group', { name: 'Pieces' });
  const place = async (name: string, i: number) => {
    await kit.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    await cells.nth(i).click();
  };
  await place('Wisp', 25);
  await place('Imp', 26);
  await place('Rock', 29);
  await cells.nth(30).click();
  await place('Snare', 32);
  await drag(32, 31);
  await expect(cells.nth(31)).toHaveAccessibleName(/snare/);
  await expect(status).toContainText('Solvable in 3 moves');

  await button('Try it').click();
  await expect(status).toContainText('Prove it');
  await button('Edit').click();
  await expect(status).toContainText('Solvable in 3 moves');
  await button('Try it').click();
  await solveOn(cells);
  await expect(status).toContainText('It works');
  const title = await game.getByRole('heading').textContent();
  await button('New name').click();
  await expect(game.getByRole('heading')).not.toHaveText(title!);
  await button('Finish').click();

  await expect(page.getByText('Solved 2 of 3 and built a puzzle')).toBeVisible();
  await expect(game.getByText('Your practice puzzle')).toBeVisible();
  await expect(game.getByText('This week’s builders get')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Little Snares by keyboard and skips ahead', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { game, cells, errors, status, button } = await openSheet(page, 'little-snares', 'Board');
  const way = solve(readField(await read(cells))).way!;
  const r = Math.floor(way[0] / 6);
  const c = way[0] % 6;
  await cells.nth(0).focus();
  for (let i = 0; i < r; i++) await page.keyboard.press('ArrowDown');
  for (let i = 0; i < c; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(cells.nth(way[0])).toHaveAccessibleName(/wisp/);
  await page.keyboard.press('Backspace');
  await expect(button('Undo')).toBeDisabled();

  await button('Skip ahead and build my own').click();
  await expect(game.getByRole('heading', { name: 'Build your own' })).toBeVisible();
  await page.keyboard.press('2');
  await expect(game.getByText('Runs straight to the wisp')).toBeVisible();
  await cells.nth(7).focus();
  await page.keyboard.press('Delete');
  await expect(status).toContainText('Place an imp');
  await page.keyboard.press('u');
  await expect(status).toContainText('Too easy');
  await button('Skip').click();
  await button('Finish').click();
  await expect(page.getByText('No puzzles played')).toBeVisible();
  await expect(game.getByText('This week’s builders get')).toBeVisible();
  expect(errors).toEqual([]);
});

type Secret = { board: string; way: string; name: number };
const WEEKS: { name: string; extras: string; puzzles: string[] }[] = JSON.parse(
  readFileSync('games/little-snares/weeks.json', 'utf8'),
);
const secretOf = (p: string, name = 0): Secret => {
  const [board, way] = p.split(' ');
  return { board, way, name };
};

test.describe('on the weekly board', () => {
  let s: Awaited<ReturnType<typeof boardsServer>>;
  test.beforeAll(async () => {
    s = await boardsServer();
  });
  test.afterAll(() => s?.close());

  const seed = (
    slug: string,
    name: string,
    secret: Secret,
    more: { day?: string; prompt?: Json } = {},
  ) =>
    s.put(
      slug,
      'week',
      name,
      {
        title: `Puzzle by ${name}`,
        caption: `Catch every imp in ${secret.way.length} moves.`,
        scene: sceneOf(secret.board, `A puzzle board by ${name}`) as Json,
      },
      { secret, group: sameAs(secret.board), ...more },
    );

  async function open(page: Page, slug: string) {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${s.url}/play/${slug}?mode=daily`);
    const game = page.frameLocator('iframe');
    const cells = game.getByRole('group', { name: 'Board' }).locator('[data-cell]');
    await expect(cells.first()).toBeVisible();
    const button = (name: string) => game.getByRole('button', { name, exact: true });
    return { game, cells, button, status: game.getByRole('status') };
  }
  const prompted = async (game: ReturnType<Page['frameLocator']>) => {
    await expect(game.getByText('This week’s builders get')).toBeVisible();
    const name = await game.getByRole('heading').textContent();
    return WEEKS.find((w) => w.name === name)!;
  };

  test('judges other players’ puzzles and enters one a week @phone', async ({ page, browser }) => {
    test.setTimeout(90_000);
    const slug = await s.real('little-snares');
    // The last puzzle of each set is never dealt as an example.
    const made = WEEKS.slice(0, 4).map((w, i) => ({
      name: `maker${i}`,
      secret: secretOf(w.puzzles[w.puzzles.length - 1], i),
    }));
    for (const m of made) await seed(slug, m.name, m.secret);

    // Guests play examples.
    const guest = await browser.newPage({ viewport: page.viewportSize() });
    const g = await open(guest, slug);
    await expect(g.game.getByText('Puzzle 1 of 3', { exact: true })).toBeVisible();
    await g.button('Skip ahead and build my own').click();
    await g.button('Skip').click();
    await g.button('Finish').click();
    const week = await prompted(g.game);
    expect(week).toBeTruthy();
    await guest.close();

    await page.context().addCookies([await s.cookie('ann')]);
    const { game, cells, button, status } = await open(page, slug);
    await expect(page.getByText('One entry a week')).toBeVisible();
    const dealt: string[] = [];
    for (const [i, rating] of ['Brilliant', 'Clever', 'So-so'].entries()) {
      await expect(game.getByText(`Puzzle ${i + 1} of 3`, { exact: true })).toBeVisible();
      const board = await read(cells);
      const m = made.find((o) => o.secret.board === board)!;
      expect(m).toBeTruthy();
      dealt.push(m.name);
      await solveOn(cells, 0, unpackWay(m.secret.way)!);
      await expect(status).toContainText('How was this puzzle?');
      await button(rating).click();
    }

    await expect(game.getByRole('heading', { name: 'Build your own' })).toBeVisible();
    await button('Clear').click();
    const kit = game.getByRole('group', { name: 'Pieces' });
    for (const [name, at] of [
      ['Wisp', 25],
      ['Imp', 26],
      ['Rock', 29],
      ['Rock', 30],
      ['Snare', 31],
    ] as const) {
      await kit.getByRole('button', { name: new RegExp(`^${name}`) }).click();
      await cells.nth(at).click();
    }
    await button('Try it').click();
    await solveOn(cells);
    await expect(status).toContainText('one entry a week');
    await button('Enter puzzle').click();
    await expect(page.getByText('Solved 3 of 3 and entered a puzzle')).toBeVisible();
    expect(await prompted(game)).toEqual(week);
    await expect(game.getByText('Your puzzle')).toBeVisible();

    const after = page.getByRole('region', { name: "You're in" });
    await expect(after.getByText('Your entry')).toBeVisible();
    await after.getByRole('button', { name: 'What you played (3)' }).click();
    for (const [i, name] of dealt.entries())
      await expect(
        after.getByRole('article').filter({ hasText: `Puzzle by ${name}` }),
      ).toContainText(`You gave it ${3 - i} of 3`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );

    // Whoever entered earlier in the week only plays and judges.
    await page.context().addCookies([await s.cookie('maker0')]);
    await open(page, slug);
    await expect(game.getByText('Puzzle 1 of 3', { exact: true })).toBeVisible();
    await expect(button('Skip ahead and build my own')).toHaveCount(0);
    for (let i = 1; i <= 3; i++) {
      await expect(game.getByText(`Puzzle ${i} of 3`, { exact: true })).toBeVisible();
      await button('Give up').click();
      await button('Show solution').click();
      await button('Clever').click();
    }
    await expect(page.getByText('Solved 0 of 3')).toBeVisible();
    expect(await prompted(game)).toEqual(week);
    await expect(game.getByText('already in')).toBeVisible();
    await expect(after.getByText('Your entry')).toBeVisible();
  });

  test('shows a finished week’s results @phone', async ({ page }) => {
    const slug = await s.real('little-snares');
    const day = s.finished(slug, 'week');
    const prompt = { title: 'The Old Grove', text: 'Builders got imps, snares, and rocks.' };
    const names = [0, 1, 2, 3, 4, 5].map((i) => `maker${i}`);
    for (const [i, name] of names.entries())
      await seed(slug, name, secretOf(WEEKS[0].puzzles[i]), { day, prompt });
    for (let i = 0; i < 6; i++) await s.rate(slug, 'week', `judge${i}`, () => 3, 99, day);

    await page.context().addCookies([await s.cookie('ann')]);
    await page.goto(`${s.url}/boards/${slug}`);
    await expect(page.getByText('The Old Grove')).toBeVisible();
    const rows = page.getByRole('list', { name: 'This week’s puzzles' }).getByRole('listitem');
    await expect(rows).toHaveCount(6);
    await expect(rows.first()).toContainText(/^1.*3(\.0)? of 3/);
    await expect(rows.first().getByRole('img', { name: /A puzzle board/ })).toBeVisible();
    for (const name of names) await expect(page.getByText(`Puzzle by ${name}`)).toBeVisible();
  });

  test('plays a past favorite from the showcase @phone', async ({ page }) => {
    const slug = await s.real('little-snares');
    const day = s.finished(slug, 'week');
    const secret = secretOf(WEEKS[0].puzzles[0]);
    await seed(slug, 'mira', secret, { day });
    for (const i of [0, 1]) await s.rate(slug, 'week', `judge${i}`, () => 3, 1, day);
    await s.approve(slug);

    const { game, cells, button } = await open(page, slug);
    await button('Skip ahead and build my own').click();
    await button('Skip').click();
    await button('Finish').click();
    const shelf = page.getByRole('region', { name: 'Favorites from past rounds' });
    await expect(shelf).toContainText('Puzzle by mira');
    await shelf.getByRole('link', { name: /^Try it/ }).click();
    await expect(game.getByText('Shared puzzle')).toBeVisible();
    await expect(cells.first()).toBeVisible();
    await solveOn(cells, 0, unpackWay(secret.way)!);
    await expect(page.getByText(/^Solved in \d+ moves?$/)).toBeVisible();
    await expect(page.getByText("mira's entry · 3 of 3")).toBeVisible();
    await expect(page.getByRole('link', { name: /^Play .* game$/ })).toHaveCount(0);
    await page.getByRole('link', { name: 'Back', exact: true }).last().click();
    await expect(shelf).toContainText('3 of 3');
    await expect(shelf.getByRole('link', { name: /^Try it/ })).toHaveCount(0);
  });
});
