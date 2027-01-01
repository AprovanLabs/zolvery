import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const BANK = readFileSync('games/sun-on-loan/puzzles.txt', 'utf8').trim().split(/\n+/);
const KEYS: Record<string, string> = {
  u: 'ArrowUp',
  r: 'ArrowRight',
  d: 'ArrowDown',
  l: 'ArrowLeft',
};
const PAD: Record<string, string> = { u: 'Up', r: 'Right', d: 'Down', l: 'Left' };
const SUNS: Record<string, string> = { up: '^', right: '>', down: 'v', left: '<' };

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const o = await openSheet(page, 'sun-on-loan', 'Garden', mode);
  const seen = o.labels
    .map((l) => {
      if (l.startsWith('Wall')) return '#';
      if (l.startsWith('You')) return '@';
      if (l.startsWith('Flower')) return '*';
      if (l.startsWith('Mirror')) return l.startsWith('Mirror slanting up') ? 'r' : 'f';
      if (l.startsWith('Sun ')) return SUNS[l.split(' ')[2].replace(',', '')];
      return '.';
    })
    .join('');
  const line = BANK.find((l) => l.split('=')[0].replaceAll('/', '') === seen)!;
  expect(line).toBeDefined();
  const [garden, way] = line.split('=');
  const steps = (n: number) =>
    expect(o.status).toContainText(n ? `${n} step` : 'Push mirrors to light every flower');
  const pad = async (w: string) => {
    for (const c of w) await o.button(PAD[c]).click();
  };
  const keys = async (w: string) => {
    for (const c of w) await page.keyboard.press(KEYS[c]);
  };
  return { ...o, way, seen, cols: garden.indexOf('/'), steps, pad, keys };
}

test('plays a Sun on Loan garden @phone', async ({ page }) => {
  const g = await open(page);
  await g.steps(0);
  await expect(g.game.locator('[data-name="sun"]')).toHaveCount(1);
  await expect(g.game.locator('.sol-flower')).toHaveCount(3);
  const beam = g.game.locator('g.sol-beam > .sol-beam-core');
  const before = await beam.getAttribute('d');
  const box = await g.cells.first().boundingBox();

  // Swipe one cell's width from the middle of the board.
  const mid = Math.floor(g.cols * 2.5);
  const by: Record<string, number> = { u: -g.cols, r: 1, d: g.cols, l: -1 };
  await g.drag(mid, mid + by[g.way[0]]);
  await g.steps(1);
  await g.button('Undo').click();
  await g.steps(0);

  await g.pad(g.way.slice(0, 3));
  await g.steps(3);
  expect(await g.cells.first().boundingBox()).toEqual(box);
  await g.button('Start over').click();
  await g.steps(0);

  await g.button('Hint').click();
  await expect(g.status).toContainText(/\d+ steps?/);
  const n = Number(/(\d+) step/.exec((await g.status.textContent())!)![1]);
  await g.pad(g.way.slice(n));
  await expect(page.getByText('Solved medium Sun on Loan with 1 hint')).toBeVisible();
  await expect(g.game.locator('[data-name="bloom"]')).toHaveCount(3);
  expect(await beam.getAttribute('d')).not.toBe(before);
  expect(g.errors).toEqual([]);
});

test('plays Sun on Loan by keyboard and by tapping', async ({ page }) => {
  const g = await open(page);
  await g.cells.first().focus();
  await g.keys(g.way.slice(0, 2));
  await g.steps(2);
  await page.keyboard.press('z');
  await g.steps(1);
  await page.keyboard.press('r');
  await g.steps(0);
  const by: Record<string, number> = { u: -g.cols, r: 1, d: g.cols, l: -1 };
  await g.cells.nth(g.seen.indexOf('@') + by[g.way[0]]).click();
  await g.steps(1);
  expect(g.errors).toEqual([]);
});

test('ranks a daily Sun on Loan', async ({ page }) => {
  await signIn(page.request, unique('sun'));
  const g = await open(page, 'daily');
  await g.pad(g.way);
  await ranked(page);
});
