import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { reconfigure, signIn, unique } from './people';
import { ranked } from './sheet';

const bank = readFileSync('games/cryptogram/puzzles.txt', 'utf8').trim().split('\n');
const letters = (t: string) => t.toUpperCase().replace(/[^A-Z]/g, '');
const shape = (t: string) => [...t].map((c) => t.indexOf(c)).join();

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/cryptogram?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const text = game.getByRole('group', { name: 'Coded sentence' });
  const cells = text.getByRole('button');
  await expect(cells.first()).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const labels = await cells.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!));
  const code = labels.map((l) => l[5]).join('');
  const line = bank.find(
    (l) => letters(l).length === code.length && shape(letters(l)) === shape(code),
  )!;
  const plain = letters(line);
  const given = new Set(labels.flatMap((l, i) => (l.endsWith('given') ? [plain[i]] : [])));
  // The answer in the order the cursor visits empty letters.
  const answer = [...new Set(plain)].filter((l) => !given.has(l)).join('');
  const first = plain.indexOf(answer[0]);
  const keys = game.getByRole('region', { name: 'Keyboard' });
  const key = (k: string) => keys.getByRole('button', { name: new RegExp(`^${k}(,|$)`) }).click();
  return {
    game,
    text,
    line,
    answer,
    given,
    key,
    errors,
    first: cells.nth(first),
    code: code[first],
    same: cells.and(game.locator(`[aria-label^="Code ${code[first]},"]`)),
    status: game.getByRole('status'),
    button: (name: string) => game.getByRole('button', { name, exact: true }),
  };
}

test('guesses, checks, and solves a Cryptogram @phone', async ({ page }) => {
  const { text, line, answer, given, key, first, code, same, errors, status, button } =
    await open(page);
  expect(given.size).toBe(3);
  await expect(status).toContainText('Tap one and guess');
  await key(code);
  await expect(status).toContainText('No letter stands for itself');
  await key([...given][0]);
  await expect(status).toContainText('already taken');

  const wrong = [...answer.slice(1)].find((l) => l !== code)!;
  await key(wrong);
  await expect(first).toHaveAccessibleName(`Code ${code}, ${wrong}`);
  await expect(same.last()).toHaveAccessibleName(`Code ${code}, ${wrong}`);
  await button('Check').click();
  await expect(status).toContainText('1 letter is wrong');
  await button('Hint').click();
  await expect(first).toHaveAccessibleName(`Code ${code}, ${answer[0]}`);

  await key(answer[1]);
  await button('Undo').click();
  await expect(button('Undo')).toBeDisabled();
  for (const l of answer.slice(1)) await key(l);
  await expect(page.getByText('Solved medium Cryptogram with 2 hints')).toBeVisible();
  await expect(text).toHaveText(line);
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('Tap one and guess');
  expect(errors).toEqual([]);
});

test('plays Cryptogram by keyboard', async ({ page }) => {
  const { game, answer, first, code, errors } = await open(page);
  await first.click();
  await page.keyboard.press(answer[0].toLowerCase());
  await expect(first).toHaveAccessibleName(`Code ${code}, ${answer[0]}`);
  await expect(first).not.toBeFocused();
  await first.click();
  await page.keyboard.press('Backspace');
  await expect(first).toHaveAccessibleName(`Code ${code}, empty`);
  await page.keyboard.press('ArrowRight');
  await expect(first).not.toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(first).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(first).not.toBeFocused();
  await page.keyboard.press('Enter');
  await expect(first).toBeFocused();
  await reconfigure(page, 'Difficulty', 'hard');
  await expect
    .poll(
      async () =>
        new Set(
          await game
            .locator('[aria-label$=", given"][data-at]')
            .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))),
        ).size,
    )
    .toBe(1);
  expect(errors).toEqual([]);
});

test('ranks a daily Cryptogram', async ({ page }) => {
  await signIn(page.request, unique('cg'));
  const { game, answer, first } = await open(page, 'daily');
  await expect(game.getByText('Today', { exact: true })).toBeVisible();
  await first.click();
  await page.keyboard.type(answer.toLowerCase());
  await ranked(page);
});
