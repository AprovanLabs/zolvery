import { expect, type Locator, type Page, test } from '@playwright/test';
import { glide, PIECES, readField, solve, solvedAt, targets } from '../games/little-snares/snare';
import { BOX } from '../games/little-snares/stage';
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
  await expect(status).toContainText('Imp:');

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
  await expect(game.getByText('Gave up')).toBeVisible();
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
  await expect(game.getByRole('heading', { name: 'That’s all for now' })).toBeVisible();
  expect(errors).toEqual([]);
});
