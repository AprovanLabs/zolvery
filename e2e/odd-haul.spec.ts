import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const BANK = readFileSync('games/odd-haul/puzzles.txt', 'utf8').trim().split(/\n+/);
const CELLS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ+/';
const KEYS: Record<string, string> = {
  u: 'ArrowUp',
  r: 'ArrowRight',
  d: 'ArrowDown',
  l: 'ArrowLeft',
};
const PAD: Record<string, string> = { u: 'Up', r: 'Right', d: 'Down', l: 'Left' };

/** Walls, targets, and pieces, enough to tell which yard is on screen. */
function mark(line: string) {
  const [, , floor, pieces] = line.split('=')[0].split(' ');
  const out: string[] = [...floor].map((c) => (c === '#' ? '#' : c === 'o' ? 'o' : '.'));
  for (let i = 0; i < pieces.length; i += 2)
    out[CELLS.indexOf(pieces[i + 1])] = pieces[i] === '@' ? '@' : 'b';
  return out.join('');
}

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const o = await openSheet(page, 'odd-haul', 'Yard', mode);
  const seen = (
    await o.cells.evaluateAll((els) =>
      els.map((e) => {
        const l = e.getAttribute('aria-label')!;
        if (l === 'wall') return '#';
        if (l.startsWith('you')) return '@';
        if (e.querySelector('[data-piece]')) return 'b';
        return l.startsWith('target') ? 'o' : '.';
      }),
    )
  ).join('');
  const line = BANK.find((l) => mark(l) === seen)!;
  const [yard, way] = line.split('=');
  const [tricks, cols] = yard.split(' ');
  const steps = (n: number) =>
    expect(o.status).toContainText(n ? `${n} step` : 'Swipe, tap, or use the arrows');
  const pad = async (w: string) => {
    for (const c of w) await o.button(PAD[c]).click();
  };
  const keys = async (w: string) => {
    for (const c of w) await page.keyboard.press(KEYS[c]);
  };
  return { ...o, way, cols: +cols, tricks: tricks.length, steps, pad, keys };
}

test('plays an Odd Haul yard @phone', async ({ page }) => {
  const g = await open(page);
  await expect(
    g.game.getByRole('list', { name: 'Tricks in this puzzle' }).locator('li'),
  ).toHaveCount(g.tricks);
  await g.steps(0);

  // Walls are drawn beneath the cells and line up with them.
  const walls = g.game.locator('.oh-wall-edge');
  await expect(walls).toHaveAttribute('d', /^M/);
  const off = await g.cells.evaluateAll((els) => {
    const edge = els[0].parentElement!.querySelector<SVGPathElement>('.oh-wall-edge')!;
    const m = edge.getScreenCTM()!.inverse();
    return els.filter((e) => {
      const b = e.getBoundingClientRect();
      const at = new DOMPoint(b.x + b.width / 2, b.y + b.height / 2).matrixTransform(m);
      return edge.isPointInFill(at) !== (e.getAttribute('aria-label') === 'wall');
    }).length;
  });
  expect(off).toBe(0);

  // Swipe one cell's width from the middle of the board.
  const mid = Math.floor(g.cols * 2.5);
  const by: Record<string, number> = { u: -g.cols, r: 1, d: g.cols, l: -1 };
  await g.drag(mid, mid + by[g.way[0]]);
  await g.steps(1);
  await g.button('Undo').click();
  await g.steps(0);

  await g.pad(g.way.slice(0, 3));
  await g.steps(3);
  await g.button('Start over').click();
  await g.steps(0);

  await g.button('Hint').click();
  await expect(g.status).toContainText(/\d+ steps?/);
  const n = Number(/(\d+) step/.exec((await g.status.textContent())!)![1]);
  await g.pad(g.way.slice(n));
  await expect(page.getByText('Solved medium Odd Haul with 1 hint')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('plays Odd Haul by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.cells.first().focus();
  await g.keys(g.way.slice(0, 2));
  await g.steps(2);
  await page.keyboard.press('z');
  await g.steps(1);
  await page.keyboard.press('r');
  await g.steps(0);
  await page.keyboard.press({ u: 'w', r: 'd', d: 's', l: 'a' }[g.way[0]]!);
  await g.steps(1);
  expect(g.errors).toEqual([]);
});

test('ranks a daily Odd Haul', async ({ page }) => {
  await signIn(page.request, unique('haul'));
  const g = await open(page, 'daily');
  await g.pad(g.way);
  await ranked(page);
});
