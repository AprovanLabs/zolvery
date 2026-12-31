import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const CODE = '0123456789abcdefghijklmnopqrstuvwxyz';
const bank = readFileSync('games/gemcount/puzzles.txt', 'utf8')
  .trim()
  .split(/\n+/)
  .map((l) => {
    const [letters, , ...paths] = l.split(' ');
    return { letters, paths: paths.map((p) => [...p].map((c) => CODE.indexOf(c))) };
  });

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'gemcount', 'Letters', mode);
  const { game, cells, labels } = sheet;
  const letters = labels.map((l) => l[0].toLowerCase()).join('');
  const { paths } = bank.find((b) => b.letters === letters)!;
  const spell = (p: number[]) =>
    p
      .map((i) => letters[i])
      .join('')
      .toUpperCase();
  const played = game.getByRole('list', { name: 'Words played' }).locator('[aria-label]');
  const tap = async (p: number[]) => {
    for (const i of p) await cells.nth(i).click();
  };
  const word = (w: string) => game.getByRole('img', { name: `Word ${w}`, exact: true });
  return { ...sheet, paths, spell, played, tap, word };
}

test('traces, undoes, and solves Gemcount @phone', async ({ page }) => {
  const { game, cells, paths, spell, played, tap, word, trace, errors, status, button } =
    await open(page);
  await expect(status).toContainText('Drag through touching letters');
  await expect(button('Undo')).toBeDisabled();
  await expect(button('Collect')).toBeDisabled();

  await trace(paths[0]);
  await expect(played).toHaveCount(1);
  await expect(status).toContainText(`${spell(paths[0])} collected`);
  await expect(cells.and(game.locator('[aria-label*="collected"]')).first()).toBeVisible();
  await button('Undo').click();
  await expect(played).toHaveCount(0);

  // The same word backwards is refused.
  const back = [...paths[0]].reverse();
  await tap(back);
  await expect(word(spell(back))).toBeVisible();
  await button('Collect').click();
  await expect(status).toContainText(spell(back));
  await button('Clear').click();
  await expect(game.getByRole('img', { name: 'No word yet' })).toBeVisible();

  await tap(paths[0]);
  await expect(status).toContainText(`${spell(paths[0])} collects`);
  await button('Collect').click();
  await expect(played).toHaveCount(1);

  for (let k = 1; k < paths.length; k++) {
    await button('Hint').click();
    await expect(played).toHaveCount(k + 1);
  }
  await expect(page.getByText(/Solved medium Gemcount with \d hints/)).toBeVisible();
  await expect(game.getByText(`${paths.length} words, par ${paths.length}`)).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('Drag through');
  expect(errors).toEqual([]);
});

test('plays Gemcount by keyboard', async ({ page }) => {
  const { game, cells, paths, spell, played, word, errors, status } = await open(page);
  await cells.first().click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('q');
  await expect(status).toContainText('No touching letters spell Q');

  const w = spell(paths[0]);
  await page.keyboard.type(w.toLowerCase());
  await expect(word(w)).toBeVisible();
  await page.keyboard.press('Backspace');
  await expect(word(w.slice(0, -1))).toBeVisible();
  await page.keyboard.type(w.slice(-1).toLowerCase());
  await page.keyboard.press('Enter');
  await expect(played).toHaveCount(1);
  await expect(game.getByRole('img', { name: 'No word yet' })).toBeVisible();
  await page.keyboard.press('Backspace');
  await expect(played).toHaveCount(0);

  await reconfigure(page, 'Difficulty', 'easy');
  await expect(cells).toHaveCount(19);
  expect(errors).toEqual([]);
});

test('ranks a daily Gemcount', async ({ page }) => {
  await signIn(page.request, unique('gc'));
  const { game, paths, played, tap, trace, button, status } = await open(page, 'daily');
  await expect(game.getByText('Today')).toBeVisible();
  await button('Hint').click();
  await expect(status).toContainText('leaderboard');
  await button('Cancel').click();
  await tap(paths[0]);
  await button('Collect').click();
  await expect(played).toHaveCount(1);
  for (let k = 1; k < paths.length; k++) {
    await trace(paths[k]);
    await expect(played).toHaveCount(k + 1);
  }
  await ranked(page);
});
