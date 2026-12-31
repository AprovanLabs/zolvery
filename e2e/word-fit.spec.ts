import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

interface Slot {
  word: string;
  cells: number[];
  given: boolean;
}
const bank = readFileSync('games/word-fit/puzzles.txt', 'utf8')
  .trim()
  .split(/\n+/)
  .map((line) => {
    const [start, grid] = line.split(': ');
    const rows = grid.split('/');
    const cols = rows[0].length;
    const raw = rows.join('');
    const on = (r: number, c: number) =>
      r >= 0 && c >= 0 && r < rows.length && c < cols && rows[r][c] !== '.';
    const slots: Slot[] = [];
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < cols; c++) {
        if (!on(r, c)) continue;
        for (const [dr, dc] of [
          [0, 1],
          [1, 0],
        ]) {
          if (on(r - dr, c - dc) || !on(r + dr, c + dc)) continue;
          const cells: number[] = [];
          for (let y = r, x = c; on(y, x); y += dr, x += dc) cells.push(y * cols + x);
          const w = cells.map((i) => raw[i]).join('');
          slots.push({ word: w.toUpperCase(), cells, given: w === start });
        }
      }
    }
    return {
      slots,
      key: slots
        .map((s) => s.word)
        .sort()
        .join(),
    };
  });

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'word-fit', 'Word grid', mode);
  const { game } = sheet;
  const list = game.getByRole('region', { name: 'Word list' });
  const chips = list.getByRole('button');
  const key = (await chips.allTextContents()).sort().join();
  const { slots } = bank.find((b) => b.key === key)!;
  const todo = slots.filter((s) => !s.given);
  const chip = (w: string) => list.getByRole('button', { name: new RegExp(`^${w}(,|$)`) });
  const cell = (i: number) => game.locator(`[data-cell="${i}"]`);
  const alone = (s: Slot) =>
    cell(s.cells.find((i) => slots.every((o) => o === s || !o.cells.includes(i)))!);
  const chosen = async () => {
    const all = await game
      .locator('.f-on')
      .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-cell'))));
    return slots.find((s) => s.cells.join() === all.join())!;
  };
  const place = async (s: Slot) => {
    await alone(s).click();
    await chip(s.word).click();
  };
  return { ...sheet, list, chips, chip, todo, alone, chosen, place };
}

test('places, swaps, and solves a Word Fit @phone', async ({ page }) => {
  const { chips, chip, todo, alone, chosen, place, errors, status, button } = await open(page);
  await expect(chips).toHaveCount(10);
  await expect(status).toContainText('Pick a word');
  const first = await chosen();

  // A word of the right length in the wrong space.
  const twin = todo.find((s) => s !== first && s.word.length === first.word.length);
  if (twin) {
    await chip(twin.word).click();
    await expect(chip(twin.word)).toHaveAccessibleName(`${twin.word}, placed`);
    await button('Check').click();
    await expect(status).toContainText('1 word is wrong');
    await chip(twin.word).click();
    await expect(chip(twin.word)).toHaveAccessibleName(twin.word);
  } else {
    await place(first);
    await button('Check').click();
    await expect(status).toContainText('No mistakes');
    await chip(first.word).click();
  }

  await chip(first.word).click();
  await expect(chip(first.word)).toHaveAccessibleName(`${first.word}, placed`);
  await alone(first).click();
  await button('Take out').click();
  await expect(chip(first.word)).toHaveAccessibleName(first.word);
  await button('Undo').click();
  await expect(chip(first.word)).toHaveAccessibleName(`${first.word}, placed`);
  await button('Clear').click();
  await expect(chip(first.word)).toHaveAccessibleName(first.word);

  await button('Hint').click();
  await expect(
    chips.and(page.frameLocator('iframe').locator('[aria-label$="placed"]')),
  ).toHaveCount(1);
  for (const s of todo) {
    if ((await chip(s.word).getAttribute('aria-label')) === s.word) await place(s);
  }
  await expect(page.getByText('Solved medium Word Fit with 2 hints')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('Pick a word');
  expect(errors).toEqual([]);
});

test('plays Word Fit by keyboard and from the list', async ({ page }) => {
  const { game, chips, chip, todo, alone, chosen, errors, status } = await open(page);
  const first = await chosen();
  await alone(first).click();
  await page.keyboard.type(first.word.toLowerCase().slice(0, 1));
  if ((await chip(first.word).getAttribute('aria-label')) === first.word) {
    await expect(status).toContainText('Keep typing');
    await page.keyboard.press('Escape');
    const rivals = todo.filter((s) => s.word.length === first.word.length && s !== first);
    let n = 1;
    while (rivals.some((s) => s.word.startsWith(first.word.slice(0, n)))) n++;
    await page.keyboard.type(first.word.toLowerCase().slice(0, n));
  }
  await expect(chip(first.word)).toHaveAccessibleName(`${first.word}, placed`);
  await alone(first).click();
  await page.keyboard.press('Backspace');
  await expect(chip(first.word)).toHaveAccessibleName(first.word);
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await chosen()).word).not.toBe(first.word);

  // Starting from a word of another length.
  const now = await chosen();
  const other = todo.find(
    (s) =>
      s.word.length !== now.word.length &&
      todo.filter((o) => o.word.length === s.word.length).length > 1,
  );
  if (other) {
    await chip(other.word).click();
    await expect(status).toContainText(`space for ${other.word}`);
    await alone(other).click();
    await expect(chip(other.word)).toHaveAccessibleName(`${other.word}, placed`);
  }
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(chips).toHaveCount(7);
  await expect(game.getByText('Easy', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('ranks a daily Word Fit', async ({ page }) => {
  await signIn(page.request, unique('wf'));
  const { game, todo, place } = await open(page, 'daily');
  await expect(game.getByText('Today', { exact: true })).toBeVisible();
  for (const s of todo) await place(s);
  await ranked(page);
});
