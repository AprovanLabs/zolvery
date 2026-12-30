import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { layout, spell } from '../games/crossword/crossword';
import { signIn, unique } from './people';

const lines = (f: string) => readFileSync(`games/crossword/${f}`, 'utf8').trim().split('\n');
const clues = new Map(lines('clues.txt').map((l) => l.split('=') as [string, string]));
const bank = lines('puzzles.txt').map((l) => l.replaceAll('/', ''));

async function open(page: Page, mode = 'local') {
  await page.goto(`/play/crossword?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const cells = game.getByRole('group', { name: 'Crossword grid' }).locator('[data-cell]');
  await expect(cells).toHaveCount(25);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const shape = await cells.evaluateAll((all) =>
    all.map((c) => (c.getAttribute('aria-label') === 'Block' ? '#' : '.')).join(''),
  );
  const shown = await game.locator('.c-lists span').allTextContents();
  const solution = bank.find(
    (s) =>
      s.replace(/[a-z]/g, '.') === shape &&
      layout(s, 5, 5).entries.every((e, k) =>
        clues.get(spell(s, e))!.split('|').includes(shown[k]),
      ),
  )!;
  expect(solution).toBeTruthy();
  const { entries } = layout(solution, 5, 5);
  const first = entries[0];
  return {
    game,
    cells,
    solution,
    entries,
    first,
    word: spell(solution, first),
    clue: game.locator('.c-clue'),
    status: game.getByRole('status'),
  };
}

test('solves a Crossword @phone', async ({ page, isMobile }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { game, cells, solution, entries, first, word, clue, status } = await open(page);
  const type = async (text: string) => {
    if (!isMobile) return page.keyboard.type(text);
    for (const k of text.toUpperCase())
      await game.getByRole('button', { name: k, exact: true }).click();
  };
  const at = (i: number) => cells.nth(i);
  const [a, b] = first.cells;

  await expect(clue).toContainText(`${first.number} Across`);
  await at(a).click();
  await expect(clue).toContainText('Down');
  await at(a).click();
  await expect(clue).toContainText(`${first.number} Across`);

  const wrong = word[0] === 'z' ? 'q' : 'z';
  await type(wrong);
  await expect(at(a)).toContainText(wrong.toUpperCase());
  await expect(at(b)).toHaveAttribute('aria-pressed', 'true');
  await game.getByRole('button', { name: 'Check' }).click();
  await expect(status).toHaveText('1 letter is wrong.');
  await game.getByRole('button', { name: 'Delete' }).click();
  await expect(at(a)).toHaveAccessibleName(/empty/);

  await game.getByRole('button', { name: 'Reveal letter' }).click();
  await expect(at(a)).toHaveAccessibleName(new RegExp(`, ${word[0].toUpperCase()}$`));

  await game.getByRole('button', { name: 'Next clue' }).click();
  await expect(clue).toContainText(`${entries[1].number} Across`);
  await game.getByRole('button', { name: 'Previous clue' }).click();
  await expect(at(b)).toHaveAttribute('aria-pressed', 'true');

  await game.locator('.c-lists button').last().click();
  await expect(clue).toContainText(`${entries[entries.length - 1].number} Down`);
  await game.locator('.c-lists button').first().click();

  // The cursor walks on through every empty cell.
  const rest = [...solution].filter((c, i) => c !== '#' && i !== a).join('');
  await type(rest.slice(0, -1));
  await type(rest.at(-1) === 'z' ? 'q' : 'z');
  await expect(status).toContainText('Something is off');
  await page.keyboard.press(rest.at(-1)!);
  await expect(page.getByText('Solved with 2 hints')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(game.getByRole('button', { name: 'Check' })).toBeDisabled();
  expect(errors).toEqual([]);
});

test('ranks a daily Crossword', async ({ page }) => {
  await signIn(page.request, unique('cw'));
  const { game, cells, solution, first, status } = await open(page, 'daily');
  await game.getByRole('button', { name: 'Reveal letter' }).click();
  await expect(status).toContainText('leaderboard');
  await game.getByRole('button', { name: 'Cancel' }).click();

  const a = first.cells[0];
  await cells.nth(a).focus();
  const saved = page.waitForResponse((r) => r.url().endsWith('/moves'));
  await page.keyboard.press(solution[a]);
  await saved;
  await page.reload();
  await expect(cells.nth(a)).toContainText(solution[a].toUpperCase());
  await expect(cells.nth(first.cells[1])).toHaveAttribute('aria-pressed', 'true');

  await cells.nth(first.cells[1]).focus();
  await page.keyboard.type([...solution].filter((c, i) => c !== '#' && i !== a).join(''));
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Fastest solve/ })).toBeVisible();
});
