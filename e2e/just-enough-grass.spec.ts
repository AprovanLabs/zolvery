import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const BANK = readFileSync('games/just-enough-grass/puzzles.txt', 'utf8').trim().split(/\n+/);
const KEYS: Record<string, string> = {
  u: 'ArrowUp',
  r: 'ArrowRight',
  d: 'ArrowDown',
  l: 'ArrowLeft',
};
const PAD: Record<string, string> = { u: 'Up', r: 'Right', d: 'Down', l: 'Left' };
const MARKS: [string, string][] = [
  ['hedge', '#'],
  ['sheep,', 's'],
  ['hay bale', 'b'],
  ['dog', '@'],
];

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const o = await openSheet(page, 'just-enough-grass', 'Field', mode);
  const seen = o.labels.map((l) => MARKS.find(([m]) => l.startsWith(m))?.[1] ?? '.').join('');
  const stat = (name: string) => o.game.locator('.z-stat', { hasText: name }).locator('b');
  const size = await stat('Grass wanted').textContent();
  const line = BANK.find((l) => {
    const [rows, n] = l.split('=')[0].split(' ');
    return rows.replaceAll('/', '') === seen && n === size;
  })!;
  const [field, way] = line.split('=');
  const pad = async (w: string) => {
    for (const c of w) await o.button(PAD[c]).click();
  };
  const keys = async (w: string) => {
    for (const c of w) await page.keyboard.press(KEYS[c]);
  };
  const dog = async () =>
    (await o.cells.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!))).findIndex(
      (l) => l.startsWith('dog'),
    );
  return {
    ...o,
    way,
    size: size!,
    start: seen.indexOf('@'),
    cols: field.indexOf('/'),
    now: stat('Grass now'),
    pad,
    keys,
    dog,
  };
}

test('fences in the sheep @phone', async ({ page }) => {
  const g = await open(page);
  await expect(g.status).toContainText(`Fence in exactly ${g.size} squares of grass.`);
  const before = await g.now.textContent();

  const by: Record<string, number> = { u: -g.cols, r: 1, d: g.cols, l: -1 };
  const mid = Math.floor(g.cols * 2.5);
  await g.drag(mid, mid + by[g.way[0]]);
  await expect.poll(g.dog).toBe(g.start + by[g.way[0]]);
  await g.button('Undo').click();
  await expect.poll(g.dog).toBe(g.start);

  // A tap on the next square steps there.
  await g.cells.nth(g.start + by[g.way[0]]).click();
  await expect.poll(g.dog).toBe(g.start + by[g.way[0]]);
  await g.button('Start over').click();
  await expect.poll(g.dog).toBe(g.start);

  // A hint makes the first push.
  await g.button('Hint').click();
  await expect(g.status).toContainText(/too many|Too small|inside/);
  await g.button('Start over').click();
  await expect.poll(g.dog).toBe(g.start);
  await expect(g.now).toHaveText(before!);
  await g.pad(g.way);
  await expect(page.getByText('Solved medium Just Enough Grass with 1 hint')).toBeVisible();
  await expect(g.now).toHaveText(g.size);
  expect(g.errors).toEqual([]);
});

test('plays Just Enough Grass by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.cells.first().focus();
  await g.keys(g.way[0]);
  await expect.poll(g.dog).not.toBe(g.start);
  await page.keyboard.press('r');
  await expect.poll(g.dog).toBe(g.start);
  await g.keys(g.way);
  await expect(page.getByText('Solved medium Just Enough Grass')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('ranks a daily Just Enough Grass', async ({ page }) => {
  await signIn(page.request, unique('grass'));
  const g = await open(page, 'daily');
  await g.pad(g.way);
  await ranked(page);
});
