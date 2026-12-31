import { expect, type Page, test } from '@playwright/test';
import { across, clash, fitting, type Square, search } from '../games/eightfold/square';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const LINES = [0, 1, 2, 3, 4, 5, 6, 7];
const nameOf = (l: number) => `${l < 4 ? 'Row' : 'Column'} ${(l % 4) + 1}`;

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'eightfold', 'Word square', mode);
  const labels = (q: string) =>
    o.game.locator(q).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!));
  const words = (await labels('.e-word')).map((l) => l.slice(0, 4).toLowerCase());
  const tabs = await labels('.e-tab');
  const given = LINES.map((l) => {
    const t = tabs.find((x) => x.startsWith(`${nameOf(l)},`))!;
    return t.endsWith('fixed') ? words.indexOf(t.split(', ')[1].toLowerCase()) + 1 : 0;
  });
  const s: Square = { words, given };
  const way = search(s).list[0];
  const start = given.findIndex(Boolean);
  const crossing = [0, 1, 2, 3].map((k) => across(start, k));
  const wrong = crossing.flatMap((l) =>
    fitting(s, given, l)
      .filter((v) => v !== way[l])
      .map((v) => [l, v] as const),
  )[0];
  const misfit = crossing.flatMap((l) =>
    words.flatMap((_, i) =>
      i + 1 !== given[start] && clash(s, given, l, i + 1) >= 0 ? [[l, i + 1] as const] : [],
    ),
  )[0];
  const up = (v: number) => words[v - 1].toUpperCase();
  const word = (v: number) =>
    o.game
      .getByRole('group', { name: 'Words' })
      .getByRole('button', { name: new RegExp(`^${up(v)}`) });
  const tab = (l: number) =>
    o.game.getByRole('button', { name: new RegExp(`^${nameOf(l)}, (?!column)`) });
  const place = async (l: number, v = way[l]) => {
    await word(v).click();
    await tab(l).click();
  };
  /** Finishes by filling the lines parallel to the given one. */
  const finish = async () => {
    for (const l of LINES) {
      if (l < 4 === start < 4 && l !== start) await place(l);
    }
  };
  return { ...o, s, way, start, crossing, wrong, misfit, up, word, tab, place, finish };
}

test('solves an Eightfold square @phone', async ({ page }) => {
  const g = await open(page);
  const { status, button, tab, word, up, place } = g;
  await expect(status).toContainText('Tap a word');
  await expect(button('Check')).toBeDisabled();

  await tab(g.start).click();
  await expect(status).toContainText('is fixed in place');

  await place(...g.misfit);
  await expect(status).toContainText(`${up(g.misfit[1])} doesn't fit`);
  await word(g.misfit[1]).click();

  const [line, bad] = g.wrong;
  await place(line, bad);
  await expect(tab(line)).toHaveAccessibleName(new RegExp(up(bad)));
  await word(bad).click();
  await expect(tab(line)).toHaveAccessibleName(/empty/);
  await button('Undo').click();
  await expect(tab(line)).toHaveAccessibleName(new RegExp(up(bad)));

  await button('Check').click();
  await expect(status).toHaveText('1 word is wrong.');
  await button('Hint').click();
  await expect(tab(line)).toHaveAccessibleName(`${nameOf(line)}, ${up(g.way[line])}`);

  // A line first, then its word.
  const other = g.crossing.find((l) => l !== line)!;
  await tab(other).click();
  await expect(status).toContainText('Choose a word for');
  await word(g.way[other]).click();
  await expect(tab(other)).toHaveAccessibleName(new RegExp(up(g.way[other])));

  await g.finish();
  await expect(page.getByText('Solved medium Eightfold with 2 hints')).toBeVisible();
  await expect(g.game.getByRole('img', { name: 'Words: 8 of 8' })).toBeVisible();

  await reconfigure(page, 'Difficulty', 'hard');
  await expect(g.game.locator('.e-word')).toHaveCount(16);
  expect(g.errors).toEqual([]);
});

test('shows where words fit on easy', async ({ page }) => {
  await page.goto('/play/eightfold?mode=local');
  await reconfigure(page, 'Difficulty', 'easy');
  const game = page.frameLocator('iframe');
  await expect(game.locator('.e-tab[data-state="fixed"]')).toHaveCount(2);
  await game.locator('.e-tab[data-open]').first().click();
  await expect(game.locator('.e-off').first()).toBeVisible();
});

test('plays Eightfold by keyboard', async ({ page }) => {
  const g = await open(page);
  const line = g.crossing[0];
  const v = g.way[line];
  await g.word(v).focus();
  await page.keyboard.press('Enter');
  await expect(g.word(v)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press(String(line + 1));
  await expect(g.tab(line)).toHaveAccessibleName(new RegExp(g.up(v)));
  await g.tab(line).focus();
  await page.keyboard.press('Backspace');
  await expect(g.tab(line)).toHaveAccessibleName(/empty/);
  await page.keyboard.press('u');
  await expect(g.tab(line)).toHaveAccessibleName(new RegExp(g.up(v)));
  await g.tab(line).click({ button: 'right' });
  await expect(g.tab(line)).toHaveAccessibleName(/empty/);

  // A cell on the given word can only mean the line crossing it.
  const k = g.start % 4;
  await g.word(v).click();
  await g.cells.nth(g.start < 4 ? k * 4 : k).click();
  await expect(g.tab(line)).toHaveAccessibleName(new RegExp(g.up(v)));
});

test('ranks a daily Eightfold', async ({ page }) => {
  await signIn(page.request, unique('ef'));
  const g = await open(page, 'daily');
  await g.finish();
  await ranked(page);
});
