import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { type BlockMove, solvePuzzle } from 'zolvery';
import { COLS, g, readBars, readWay, room, unpack } from '../games/out-the-back-gate/yard';
import { reconfigure, signIn, unique } from './people';
import { openSheet } from './sheet';

const BANK = readFileSync('games/out-the-back-gate/puzzles.txt', 'utf8').trim().split(/\n+/);

/** What each cell holds, enough to tell which yard is on screen. */
const mark = (line: string) => {
  const out = g.fill('.');
  readBars(line.split('=')[0]).forEach((b, i) => {
    for (let k = 0; k < b.len; k++)
      out[b.at + k * (b.across ? 1 : COLS)] = !i ? 'A' : b.len === 3 ? 'L' : 'c';
  });
  return out.join('');
};
const MARKS = new Map(BANK.map((l) => [mark(l), l]));

/** A way out longer than par, straying somewhere along the shortest one. */
function detour(r: ReturnType<typeof room>, way: readonly number[]): BlockMove[] {
  const t = r.track;
  const who = (m: number) => unpack(m)[0];
  let at: readonly number[] = r.bars.map((b) => b.at);
  for (let k = 0; k < way.length; k++) {
    for (const a of t.moves(at)) {
      if (a === 0 || (k && who(a) === who(way[k - 1]))) continue;
      const one = t.apply(at, a);
      for (const b of [null, ...t.moves(one)]) {
        if (b !== null && (b === 0 || who(b) === who(a))) continue;
        const lead = b === null ? [a] : [a, b];
        const rest = solvePuzzle(b === null ? one : t.apply(one, b), t.space, {
          nodes: 20000,
        }).moves!;
        if (k + lead.length + rest.length > way.length && who(rest[0]) !== who(b ?? a))
          return [...way.slice(0, k), ...lead, ...rest].map(unpack);
      }
    }
    at = t.apply(at, way[k]);
  }
  throw new Error('No longer way out');
}

async function open(page: Page, mode = 'local', level?: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const o = await openSheet(page, 'out-the-back-gate', 'Back yard', mode);
  const seen = async () =>
    (await o.cells.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!)))
      .map((l) =>
        l.startsWith('Cart') ? 'A' : l.startsWith('Long') ? 'L' : l.startsWith('Crate') ? 'c' : '.',
      )
      .join('');
  if (level) {
    await reconfigure(page, 'Difficulty', level);
    await expect
      .poll(async () => readWay(MARKS.get(await seen())!.split('=')[1]).length)
      .toBeLessThan(8);
  }
  const [board, answer] = MARKS.get(await seen())!.split('=');
  const r = room(board);
  const way = readWay(answer).map(unpack);
  let blocks = r.start;
  const moved = (n: number) => expect(o.game.locator('.z-stat b').first()).toHaveText(String(n));
  const reset = () => {
    blocks = r.start;
  };
  const land = (m: BlockMove) => {
    blocks = r.layout.apply(blocks, m);
    const [i, to] = m;
    return to < 0
      ? expect(o.game.locator('[data-block="0"]')).toHaveCount(0)
      : expect(o.game.locator(`[data-block="${i}"]`)).toHaveAttribute(
          'style',
          new RegExp(`translate\\(${g.col(to)}px, ${g.row(to)}px\\)`),
        );
  };
  const aim = ([i, to]: BlockMove) => (to < 0 ? g.col(blocks[i].at) : to);
  const drag = async (m: BlockMove) => {
    await o.drag(blocks[m[0]].at, aim(m));
    await land(m);
  };
  const tap = async (m: BlockMove) => {
    const [i, to] = m;
    const from = blocks[i].at;
    await o.cells.nth(from).click();
    const tip = to > from ? to + (r.bars[i].len - 1) * (r.bars[i].across ? 1 : COLS) : aim(m);
    await o.cells.nth(tip).click();
    await land(m);
  };
  const steer = async (m: BlockMove) => {
    const [i, to] = m;
    const from = blocks[i].at;
    const across = r.bars[i].across;
    const d = (aim(m) - from) / (across ? 1 : COLS);
    const key = across ? (d < 0 ? 'ArrowLeft' : 'ArrowRight') : d < 0 ? 'ArrowUp' : 'ArrowDown';
    await o.cells.nth(from).focus();
    await page.keyboard.press('Enter');
    for (let k = 1; k <= Math.abs(d); k++) {
      await page.keyboard.press(key);
      const next = from + Math.sign(d) * k * (across ? 1 : COLS);
      if (to >= 0 || k < Math.abs(d))
        await expect(o.game.locator(`[data-block="${i}"]`)).toHaveAttribute(
          'style',
          new RegExp(`translate\\(${g.col(next)}px, ${g.row(next)}px\\)`),
        );
    }
    await land(m);
    if (to >= 0) await page.keyboard.press('Escape');
  };
  return { ...o, way, moved, reset, drag, tap, steer, long: () => detour(r, readWay(answer)) };
}

test('drags, taps, and finishes Out the Back Gate @phone', async ({ page }) => {
  const o = await open(page);
  await expect(o.game.locator('.z-stat b').nth(1)).toHaveText(String(o.way.length));
  await expect(o.button('Undo')).toBeDisabled();

  await o.drag(o.way[0]);
  await o.moved(1);
  await o.button('Undo').click();
  await o.moved(0);
  o.reset();
  await o.tap(o.way[0]);
  await o.tap(o.way[1]);
  await o.moved(2);
  await o.button('Start over').click();
  await o.moved(0);
  o.reset();

  const long = o.long();
  for (const [k, m] of long.entries()) await (k % 2 ? o.tap(m) : o.drag(m));
  await expect(o.status).toContainText('over par');
  await o.button('Finish').click();
  await expect(page.getByText(`Out in ${long.length} moves`)).toBeVisible();
  expect(o.errors).toEqual([]);
});

test('steers Out the Back Gate by keyboard', async ({ page }) => {
  const o = await open(page, 'local', 'easy');
  for (const [k, m] of o.way.entries()) {
    await o.steer(m);
    if (m[1] >= 0) await o.moved(k + 1);
  }
  await expect(page.getByText(`Out in ${o.way.length} moves, the fewest possible`)).toBeVisible();
  expect(o.errors).toEqual([]);
});

test('takes a hint in Out the Back Gate', async ({ page }) => {
  const o = await open(page);
  await o.button('Hint').click();
  await o.moved(1);
  expect(o.errors).toEqual([]);
});

test('ranks a daily Out the Back Gate', async ({ page }) => {
  await signIn(page.request, unique('gate'));
  const o = await open(page, 'daily');
  for (const m of o.way) await o.tap(m);
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fewest moves/ })).toBeVisible();
});
