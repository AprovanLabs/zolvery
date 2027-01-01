import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

const bank = readFileSync('games/riddlewright/clues.txt', 'utf8')
  .trim()
  .split('\n')
  .map((l) => {
    const [word, , obvious, sly, plain] = l.split('|');
    return { word, obvious: obvious.split(' ').filter(Boolean), sly, plain };
  });

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/play/riddlewright?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const fold = game.getByRole('button', { name: /Open for a hint/ });
  await expect(fold).toBeVisible();
  const keys = game.getByRole('region', { name: 'Keyboard' });
  const press = (k: string) => keys.getByRole('button', { name: k, exact: true }).click();
  const current = async () => {
    await expect(fold).toBeVisible();
    const sly = await game.locator('.r-clue').first().textContent();
    return bank.find((c) => c.sly === sly)!;
  };
  const tap = async (word: string) => {
    for (const c of word) await press(c.toUpperCase());
    await press('Guess');
  };
  const fits = async () => {
    const over = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(over).toBeLessThanOrEqual(0);
  };
  const button = (name: string) => game.getByRole('button', { name, exact: true });
  const chosen = async () => {
    const w = (await game.locator('.r-words [aria-pressed="true"]').textContent())!.toLowerCase();
    return bank.find((c) => c.word === w)!;
  };
  return { game, errors, fold, press, current, tap, fits, button, chosen };
}

test('solves three clues and writes one in Riddlewright @phone', async ({ page }) => {
  const { game, errors, fold, press, current, tap, fits, button, chosen } = await open(page);
  await fits();

  let c = await current();
  await press('Guess');
  await expect(game.getByText(`Fill in all ${c.word.length} letters`)).toBeVisible();
  await tap(c.word);
  await expect(game.getByText('Cracked it on the sly half! +2')).toBeVisible();
  await expect(game.getByText(c.plain)).toBeVisible();
  await button('Brilliant').click();

  c = await current();
  await tap('q'.repeat(c.word.length));
  await expect(game.getByText('One more guess.')).toBeVisible();
  await expect(game.getByText(c.plain)).toBeVisible();
  await tap(c.word.slice(1));
  await expect(game.getByText('Solved with both halves. +1')).toBeVisible();
  await button('Fine').click();

  c = await current();
  await fold.click();
  await button('Give up').click();
  await expect(game.getByRole('img', { name: `Answer: ${c.word}` })).toBeVisible();
  await button('Flat').click();

  const sly = game.getByRole('textbox', { name: 'Sly half' });
  const plain = game.getByRole('textbox', { name: 'Plain half' });
  const submit = game.getByRole('button', { name: /^(Submit|Finish) clue$/ });
  await expect(submit).toBeDisabled();
  await fits();
  const first = await chosen();
  await sly.fill(`It is a ${first.word} of course`);
  await expect(game.getByText('gives away the answer')).toBeVisible();
  await expect(sly).toHaveAttribute('aria-invalid', 'true');

  await game.locator('.r-words button').nth(1).click();
  await expect(sly).toHaveValue('');
  const mine = await chosen();
  expect(mine.word).not.toBe(first.word);
  if (mine.obvious.length) {
    await sly.fill(`Something about ${mine.obvious[0]}`);
    await expect(game.getByText(/may be too easy|gives away/)).toBeVisible();
  }
  await sly.fill(mine.sly);
  await expect(game.getByText('Now say it plainly')).toBeVisible();
  await plain.fill(mine.plain);
  await expect(game.getByText('Best when solvers need both halves.')).toBeVisible();

  await button('Skip writing').click();
  await button('Keep writing').click();
  await submit.click();
  await expect(page.getByText('Solved 2 of 3')).toBeVisible();
  await expect(
    game.getByText(`Your clue for ${mine.word[0].toUpperCase()}${mine.word.slice(1)}`),
  ).toBeVisible();
  await expect(game.getByRole('list', { name: 'Clues you played' }).locator('li')).toHaveCount(3);
  await fits();
  expect(errors).toEqual([]);
});

test('plays a daily Riddlewright by keyboard', async ({ page }) => {
  await signIn(page.request, unique('rw'));
  const { game, errors, fold, current, button, chosen } = await open(page, 'daily');
  for (let i = 0; i < 3; i++) {
    const c = await current();
    if (i === 1) {
      await fold.focus();
      await page.keyboard.press('Space');
      await expect(game.getByText(c.plain)).toBeVisible();
      await page.keyboard.type(c.word.slice(1));
    } else {
      await game.locator('.r-clue').first().click();
      await page.keyboard.type(c.word);
    }
    await page.keyboard.press('Enter');
    await expect(button('Fine')).toBeVisible();
    await page.keyboard.press('2');
  }
  const sly = game.getByRole('textbox', { name: 'Sly half' });
  const plain = game.getByRole('textbox', { name: 'Plain half' });
  await expect(sly).toBeFocused();
  const mine = await chosen();
  await page.keyboard.type(mine.sly);
  await page.keyboard.press('Enter');
  await expect(plain).toBeFocused();
  await page.keyboard.type(mine.plain);
  const kept = () =>
    page.evaluate(() =>
      Object.keys(localStorage)
        .filter((k) => k.startsWith('zolvery.drafts.'))
        .map((k) => localStorage.getItem(k))
        .join(''),
    );
  await expect.poll(kept).toContain(JSON.stringify(mine.plain));
  await page.reload();
  await expect(plain).toHaveValue(mine.plain);
  await plain.press('Enter');
  await expect(page.getByText('Solved 3 of 3')).toBeVisible();
  await expect(game.getByText('Other players get your clue tomorrow.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('skips writing a Riddlewright clue', async ({ page }) => {
  const { fold, button } = await open(page);
  for (let i = 0; i < 3; i++) {
    await fold.click();
    await button('Give up').click();
    await button('Fine').click();
  }
  await button('Skip writing').click();
  await button('Yes, skip').click();
  await expect(page.getByText('Solved 0 of 3')).toBeVisible();
});
