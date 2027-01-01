import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import {
  apply,
  fromOf,
  links,
  moves,
  nameOf,
  read,
  readWay,
  type Step,
  toOf,
  total,
} from '../games/maze-solitaire/maze';
import { fits, reconfigure, signIn, unique } from './people';
import { drag, ranked } from './sheet';

const BANK = readFileSync('games/maze-solitaire/puzzles.txt', 'utf8')
  .trim()
  .split(/\n+/)
  .map((line) => {
    const [deal, way] = line.split('=');
    const d = read(deal);
    return { d, way: readWay(way), key: d.cells.map((c) => (c < 0 ? '' : nameOf(d, c))).join() };
  });

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/play/maze-solitaire?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const cells = game.getByRole('group', { name: 'Cards' }).locator('.z-pile');
  await expect(cells.first()).toBeVisible();
  expect(await fits(page)).toBe(true);
  const labels = await cells.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!));
  const key = labels.map((l) => l.split(': ')[1]).map((l) => (l === 'empty' ? '' : l));
  const { d, way } = BANK.find((p) => p.key === key.join())!;
  const tap = async (m: Step) => {
    await cells.nth(fromOf(m)).click();
    await cells.nth(toOf(m)).click();
  };
  const at = (n: number) => {
    const b = way.slice(0, n).reduce(apply, d.cells);
    return expect(
      game.getByRole('img', { name: `In order: ${links(d, b)} of ${total(d) - 1}` }),
    ).toBeVisible();
  };
  const button = (name: string) => game.getByRole('button', { name, exact: true });
  return { game, cells, d, way, tap, at, button, errors, status: game.getByRole('status') };
}

test('solves a Maze Solitaire deal @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { cells, d, way, tap, at, button, errors, status } = await open(page);
  await expect(status).toContainText('from A to 5');
  const open0 = moves(d, d.cells).map(fromOf);
  const idle = d.cells.findIndex((c, i) => c >= 0 && !open0.includes(i));
  await cells.nth(idle).click();
  await expect(status).toContainText('No gap takes');

  const [from, to] = [fromOf(way[0]), toOf(way[0])];
  await tap(way[0]);
  await expect(button('Undo')).toBeEnabled();
  await at(1);
  await button('Undo').click();
  await expect(button('Undo')).toBeDisabled();

  // Gap first.
  await cells.nth(to).click();
  await expect(status).toContainText('This gap takes');
  await cells.nth(from).click();
  await expect(button('Undo')).toBeEnabled();
  await button('Undo').click();
  await expect(button('Undo')).toBeDisabled();

  await drag(page, [cells.nth(from), cells.nth(to)]);
  await expect(button('Undo')).toBeEnabled();
  await at(1);
  await button('Hint').click();
  await expect(cells.nth(toOf(way[1]))).toHaveClass(/mz-last/);
  for (const m of way.slice(2)) await tap(m);
  await expect(page.getByText('Solved medium Maze Solitaire with 1 hint')).toBeVisible();
  await at(way.length);

  await reconfigure(page, 'Difficulty', 'easy');
  await expect(cells).toHaveCount(20);
  expect(errors).toEqual([]);
});

test('plays Maze Solitaire by keyboard', async ({ page }) => {
  const { cells, way, button } = await open(page);
  for (const i of [fromOf(way[0]), toOf(way[0])]) {
    await cells.nth(i).focus();
    await page.keyboard.press('Enter');
  }
  await expect(button('Undo')).toBeEnabled();
  await page.keyboard.press('u');
  await expect(button('Undo')).toBeDisabled();
});

test('ranks a daily Maze Solitaire', async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page.request, unique('mz'));
  const { way, tap } = await open(page, 'daily');
  for (const m of way) await tap(m);
  await ranked(page);
});
