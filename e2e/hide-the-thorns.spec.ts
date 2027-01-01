import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import {
  creaseOf,
  foldName,
  folds,
  follow,
  readPaper,
  tally,
  fold as turn,
} from '../games/hide-the-thorns/paper';
import { signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const BANK = readFileSync('games/hide-the-thorns/puzzles.txt', 'utf8').trim().split(/\n+/);
const KEYS = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
const START = 'Tap a fold tab, or drag the paper.';
const NEXT = 'Pick the next crease.';

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const o = await openSheet(page, 'hide-the-thorns', 'Paper', mode);
  const read = async () =>
    (await o.cells.evaluateAll((els) => els.map((e) => e.getAttribute('data-print')))).join('');
  const first = await read();
  const [sheet, answer] = BANK.find(
    (l) => l.split('=')[0].split(' ')[1].replaceAll('/', '') === first,
  )!.split('=');
  const lines = sheet.split(' ')[1].split('/');
  const way = answer.match(/../g)!;

  /** Each fold of the answer, with the sheet's size before it. */
  let cols = lines[0].length;
  let rows = lines.length;
  const buttons = (dir: number, size: number, at: number) => ({
    crease: o.button(`Crease between ${dir % 2 ? 'rows' : 'columns'} ${at} and ${at + 1}`),
    side: o.button(foldName({ way: dir, size })),
  });
  const plan = way.map((f) => {
    const dir = 'rdlu'.indexOf(f[0]);
    const size = +f[1];
    const len = dir % 2 ? rows : cols;
    const at = dir < 2 ? size : len - size;
    const out = { dir, size, at, ...buttons(dir, size, at) };
    const next = Math.max(size, len - size);
    if (dir % 2) rows = next;
    else cols = next;
    return out;
  });
  const fold = async (from = 0, to = plan.length) => {
    for (const f of plan.slice(from, to)) {
      await f.crease.click();
      await f.side.click();
    }
  };
  /** The earliest fold along the answer that covers a flower. */
  const slip = () => {
    const p = readPaper(sheet);
    const all = follow(p, way);
    for (let k = 0; k < way.length; k++)
      for (const t of folds(all[k])) {
        const n = tally(p, turn(all[k], t));
        if (n.showing < n.flowers) return { k, ...buttons(t.way, t.size, creaseOf(all[k], t)) };
      }
    return null;
  };
  return { ...o, read, first, plan, fold, slip, cols: lines[0].length };
}

test('folds a Hide the Thorns sheet @phone', async ({ page }) => {
  const g = await open(page);
  await expect(g.status).toHaveText(START);
  const goals = g.game.getByRole('list', { name: 'Goals' });
  await expect(goals).toContainText(/0\/\d+ thorns hidden/);
  const top = (await g.button('Hint').boundingBox())!.y;

  // Picking a crease offers both sides, and picking it again puts them away.
  const [f] = g.plan;
  await f.crease.click();
  await expect(f.crease).toHaveAttribute('aria-pressed', 'true');
  await expect(g.status).toHaveText('Which side goes on top?');
  await f.crease.click();
  await expect(f.side).toHaveCount(0);

  // Carry the square beside the crease across it.
  const a = f.dir < 2 ? f.at - 1 : f.at;
  const b = f.dir < 2 ? f.at : f.at - 1;
  const cell = (i: number) => (f.dir % 2 ? i * g.cols : i);
  await g.drag(cell(a), cell(b));
  await expect(g.status).toHaveText(NEXT);
  const once = await g.read();
  expect((await g.button('Hint').boundingBox())!.y).toBeCloseTo(top, 0);
  await g.button('Undo').click();
  await expect(g.status).toHaveText(START);

  // Tapping a side of the paper folds it too.
  await f.crease.click();
  await g.cells.nth(cell(a)).click();
  await expect(g.status).toHaveText(NEXT);
  expect(await g.read()).toBe(once);
  await g.button('Start over').click();
  expect(await g.read()).toBe(g.first);

  await g.button('Hint').click();
  await expect(g.status).toHaveText(NEXT);
  await g.fold(1);
  await expect(page.getByText('Solved medium Hide the Thorns with 1 hint')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('stops Hide the Thorns when a flower is covered', async ({ page }) => {
  const g = await open(page);
  const tabs = g.game.getByRole('button', { name: /^Crease/ });
  const count = await tabs.count();
  let covered = false;
  for (let i = 0; i < count * 2 && !covered; i++) {
    await tabs.nth(i >> 1).click();
    await g.game
      .getByRole('button', { name: /^Fold the/ })
      .nth(i % 2)
      .click();
    await expect(g.button('Undo')).toBeEnabled();
    covered = /covered/.test((await g.status.textContent())!);
    if (covered) await expect(tabs).toHaveCount(0);
    await g.button('Undo').click();
    await expect(g.status).toHaveText(START);
  }
  expect(g.errors).toEqual([]);
});

test('plays Hide the Thorns by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.game
    .getByRole('button', { name: /^Crease/ })
    .first()
    .focus();
  for (const f of g.plan) {
    for (let k = 0; k < f.size; k++) await page.keyboard.press(KEYS[f.dir]);
    await expect(f.crease).toBeFocused();
    await page.keyboard.press(`Shift+${KEYS[f.dir]}`);
  }
  await expect(page.getByText('Solved medium Hide the Thorns')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('ranks a daily Hide the Thorns', async ({ page }) => {
  await signIn(page.request, unique('thorns'));
  const g = await open(page, 'daily');
  await g.fold();
  await ranked(page);
});
