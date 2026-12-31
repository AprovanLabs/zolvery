import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { homesOf, judge, read, type Street, search } from '../games/who-lives-where/street';
import { themeOf } from '../games/who-lives-where/themes';
import { cap, sentence } from '../games/who-lives-where/words';
import { reconfigure, signIn, unique } from './people';
import { drag, ranked } from './sheet';

const keyOf = (cast: string[], clues: string[]) => `${cast.join()}|${clues.join()}`;
const bank = new Map<string, Street>();
for (const line of readFileSync('games/who-lives-where/puzzles.txt', 'utf8').trim().split(/\n+/)) {
  const s = read(line);
  bank.set(
    keyOf(
      s.cast.map(cap),
      s.clues.map((_, k) => sentence(s, k)),
    ),
    s,
  );
}

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/who-lives-where?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const tray = game.getByRole('region', { name: 'Waiting to move in' });
  await expect(tray.getByRole('button').first()).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const names = (sel: string) =>
    game.locator(sel).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!));
  const clues = game.getByRole('list', { name: 'Clues' }).getByRole('button');
  const s = bank.get(keyOf(await names('.w-wait'), await names('.w-clue')))!;
  expect(s).toBeTruthy();
  const answer = search(s).list[0];
  const at = homesOf(answer);
  const home = cap(themeOf(s.theme)!.home);
  const cell = (i: number) => game.locator(`[data-cell="${i}"]`);
  const spot = (item: number, h = at[item]) => cell((item < s.n ? 0 : s.n) + h);
  const waiting = (item: number) =>
    tray.getByRole('button', { name: cap(s.cast[item]), exact: true });
  const holds = (item: number, h = at[item]) =>
    expect(spot(item, h)).toHaveAccessibleName(new RegExp(`^${home} ${h + 1}, ${s.cast[item]}`));
  const tap = async (item: number, h = at[item]) => {
    await waiting(item).click();
    await spot(item, h).click();
    await holds(item, h);
  };
  const finish = async (skip: number[] = []) => {
    for (let i = 0; i < s.cast.length; i++) if (!skip.includes(i)) await tap(i);
  };
  return {
    game,
    s,
    at,
    answer,
    tray,
    clues,
    cell,
    spot,
    waiting,
    holds,
    tap,
    finish,
    errors,
    status: game.getByRole('status'),
    button: (name: string) => game.getByRole('button', { name, exact: true }),
  };
}

test('drags and taps neighbors home in Who Lives Where @phone', async ({ page }) => {
  const g = await open(page);
  const { s, at, waiting, spot, cell, holds, tap, status, button } = g;
  await expect(status).toContainText('Drag or tap');
  await expect(button('Undo')).toBeDisabled();

  // Dragging onto either spot of a home fills the right one.
  await drag(page, [waiting(0), spot(0)]);
  await holds(0);
  await drag(page, [waiting(s.n), cell(at[s.n])]);
  await holds(s.n);
  const other = (at[0] + 1) % s.n;
  await drag(page, [spot(0), spot(0, other)]);
  await holds(0, other);
  await drag(page, [spot(0, other), g.tray]);
  await expect(waiting(0)).toBeVisible();

  // Tapping works in either order.
  await waiting(1).click();
  await expect(waiting(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toContainText(`for ${s.cast[1]}`);
  await spot(1).click();
  await holds(1);
  await spot(2).click();
  await expect(status).toContainText('Pick a resident');
  await waiting(2).click();
  await holds(2);
  await spot(2).click();
  await spot(2).click();
  await expect(waiting(2)).toBeVisible();
  await button('Undo').click();
  await holds(2);

  await g.clues.first().click();
  await expect(g.clues.first()).toHaveAttribute('aria-pressed', 'true');
  await g.clues.first().click();

  // A full street with two swapped flags the broken clues.
  await button('Clear').click();
  const wrong = g.answer.slice();
  [wrong[0], wrong[1]] = [wrong[1], wrong[0]];
  const k = s.clues.findIndex((c) => judge(s.n, c, homesOf(wrong)) === 'broken');
  for (let c = 0; c < wrong.length; c++) await tap(wrong[c] - 1, c % s.n);
  await expect(g.clues.nth(k)).toHaveAccessibleName(/Broken\.$/);
  await expect(status).toContainText('Not quite');
  await button('Check').click();
  await expect(cell(0)).toHaveAccessibleName(/wrong/);
  await button('Hint').click();
  await expect(page.getByText('Solved medium Who Lives Where with 2 hints')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(button('Undo')).toBeDisabled();
  expect(g.errors).toEqual([]);
});

test('plays Who Lives Where by keyboard', async ({ page }) => {
  const g = await open(page);
  const { s, at, waiting, spot, cell, holds, status } = g;
  const key = (k: string) => page.keyboard.press(k);
  await cell(0).focus();
  await key('1');
  await expect(status).toContainText('Pick someone first');

  await waiting(0).focus();
  await key('Enter');
  await expect(waiting(0)).toHaveAttribute('aria-pressed', 'true');
  await key('Escape');
  await expect(waiting(0)).toHaveAttribute('aria-pressed', 'false');
  await key('Enter');
  await key('ArrowUp');
  await key('ArrowUp');
  await expect(cell(0)).toBeFocused();
  await key('ArrowRight');
  await expect(cell(1)).toBeFocused();
  await key('Enter');
  await holds(0, 1);
  await expect(waiting(1)).toBeFocused();

  await key(s.cast[0][0].toLowerCase());
  await expect(spot(0, 1)).toBeFocused();
  await key('3');
  await holds(0, 2);
  await expect(spot(0, 2)).toBeFocused();
  await key('Backspace');
  await expect(waiting(0)).toBeVisible();

  for (let i = 0; i < s.cast.length; i++) {
    await key(s.cast[i][0].toLowerCase());
    await expect(waiting(i)).toBeFocused();
    await key(String(at[i] + 1));
    if (i < s.cast.length - 1) await holds(i);
  }
  await expect(page.getByText('Solved medium Who Lives Where')).toBeVisible();
  await reconfigure(page, 'Difficulty', 'hard');
  await expect(g.game.locator('[data-cell]')).toHaveCount(10);
  await expect(g.game.getByText(/Extra clue/)).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('ranks a daily Who Lives Where', async ({ page }) => {
  await signIn(page.request, unique('wlw'));
  const g = await open(page, 'daily');
  await g.button('Hint').click();
  await expect(g.status).toContainText('leaderboard');
  await g.button('Cancel').click();
  await g.finish();
  await ranked(page);
});
