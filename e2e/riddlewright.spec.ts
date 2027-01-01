import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { addDays, platformDay } from 'zolvery/runtime';
import { boardsServer } from './boards-server';
import { signIn, unique } from './people';

const bank = readFileSync('games/riddlewright/clues.txt', 'utf8')
  .trim()
  .split('\n')
  .map((l) => {
    const [word, , obvious, sly, plain] = l.split('|');
    return { word, obvious: obvious.split(' ').filter(Boolean), sly, plain };
  });

const made = [
  {
    word: 'teapot',
    obvious: [],
    sly: 'A stout host with one arm on its hip',
    plain: 'Steeps leaves and pours from a spout',
  },
  {
    word: 'ladder',
    obvious: [],
    sly: 'A staircase that leans on its friends',
    plain: 'Climb its rungs to reach the roof',
  },
  {
    word: 'magnet',
    obvious: [],
    sly: 'Attracts admirers without saying a word',
    plain: 'Holds notes to the fridge door',
  },
  {
    word: 'pillow',
    obvious: [],
    sly: 'The softest witness to every dream',
    plain: 'Rest your head on it in bed',
  },
  {
    word: 'candle',
    obvious: [],
    sly: 'Gives its whole life to one small flame',
    plain: 'A stick of wax with a wick',
  },
];

async function open(page: Page, mode = 'local', at = '/play/riddlewright') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${at}?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const fold = game.getByRole('button', { name: /Open for a hint/ });
  await expect(fold).toBeVisible();
  const keys = game.getByRole('region', { name: 'Keyboard' });
  const press = (k: string) => keys.getByRole('button', { name: k, exact: true }).click();
  const current = async () => {
    await expect(fold).toBeVisible();
    const sly = await game.locator('.r-clue').first().textContent();
    return [...made, ...bank].find((c) => c.sly === sly)!;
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
  await button('Idea').click();
  await expect(button('Another')).toBeVisible();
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
  await expect(
    game.getByRole('img', { name: `${mine.sly.split(' ').length} of 12 words` }),
  ).toBeVisible();
  await plain.fill(mine.sly);
  await expect(game.getByText('Make the two halves different')).toBeVisible();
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
  await expect(game.getByText(mine.plain)).toBeVisible();
  await expect(page.getByText(/Your entry · Judging starts/)).toBeVisible();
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

test.describe('with other players', () => {
  let s: Awaited<ReturnType<typeof boardsServer>>;
  test.beforeAll(async () => {
    s = await boardsServer();
  });
  test.afterAll(() => s?.close());

  const seed = (slug: string, name: string, c: (typeof made)[number], day: string) =>
    s.put(
      slug,
      'today',
      name,
      {
        lines: [c.sly, c.plain],
        caption: `${c.word.length} letters`,
        preview: c.sly,
        reveal: c.word[0].toUpperCase() + c.word.slice(1),
      },
      { secret: { word: c.word, also: [], clue: [c.sly, c.plain] }, group: c.word, day },
    );

  test('judges seeded Riddlewright clues and reads results @phone', async ({ page }) => {
    const slug = await s.real('riddlewright');
    const yesterday = addDays(platformDay(), -1);
    for (const [i, c] of made.slice(0, 3).entries()) await seed(slug, `w${i}`, c, yesterday);
    const past = s.finished(slug, 'today');
    for (const [i, c] of made.entries()) await seed(slug, i ? `w${i}` : 'ann', c, past);
    for (let i = 0; i < 6; i++) await s.rate(slug, 'today', `j${i}`, (k) => 5 - k, 99, past);

    await page.context().addCookies([await s.cookie('ann')]);
    const { game, errors, fold, current, tap, fits, button, chosen } = await open(
      page,
      'daily',
      `${s.url}/play/${slug}`,
    );
    const played = [];
    for (let i = 0; i < 3; i++) {
      const c = await current();
      expect(made).toContain(c);
      played.push(c);
      await expect(game.getByText('Example clue')).toHaveCount(0);
      await fold.click();
      await expect(game.getByText(c.plain)).toBeVisible();
      if (i < 2) {
        await tap(c.word.slice(1));
        await button('Brilliant').click();
      } else {
        await button('Give up').click();
        await button('Flat').click();
      }
    }
    const mine = await chosen();
    await game.getByRole('textbox', { name: 'Sly half' }).fill(mine.sly);
    await game.getByRole('textbox', { name: 'Plain half' }).fill(mine.plain);
    await fits();
    await button('Submit clue').click();
    await expect(page.getByText('Solved 2 of 3')).toBeVisible();
    await expect(game.getByText(mine.plain)).toBeVisible();

    const after = page.getByRole('region', { name: "You're in" });
    await expect(after).toContainText('Judging starts');
    await after.getByRole('button', { name: 'What you played (3)' }).click();
    const cards = after.getByRole('article');
    await expect(cards).toHaveCount(3);
    await expect(cards.filter({ hasText: played[0].sly })).toContainText('You gave it 5 of 5');
    await expect(cards.filter({ hasText: played[2].sly })).toContainText('You gave it 0 of 5');
    await fits();

    await page.goto(`${s.url}/boards/${slug}`);
    const rows = page.getByRole('list', { name: "Today's clues" }).getByRole('listitem');
    await expect(rows).toHaveCount(5);
    await expect(rows.first().locator('.board-rank')).toHaveText('1');
    await expect(rows.first()).toContainText('of 5');
    const row = rows.filter({ hasText: made[1].sly });
    await expect(row).toContainText('6 letters');
    await expect(row).not.toContainText(made[1].plain);
    await row.getByRole('button', { name: 'Reveal' }).click();
    await expect(row).toContainText(made[1].plain);
    await expect(row).toContainText('Ladder');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(errors).toEqual([]);
  });

  test('gives signed-out Riddlewright visitors example clues', async ({ page }) => {
    const slug = await s.real('riddlewright');
    await seed(slug, 'mira', made[0], addDays(platformDay(), -1));
    const { game, errors, fold, current, button, chosen } = await open(
      page,
      'daily',
      `${s.url}/play/${slug}`,
    );
    for (let i = 0; i < 3; i++) {
      expect(bank).toContain(await current());
      await expect(game.getByText(/^\d+ letters$/)).toBeVisible();
      await fold.click();
      await button('Give up').click();
      await button('Fine').click();
    }
    const mine = await chosen();
    await game.getByRole('textbox', { name: 'Sly half' }).fill(mine.sly);
    await game.getByRole('textbox', { name: 'Plain half' }).fill(mine.plain);
    await button('Submit clue').click();
    await expect(game.getByText(mine.plain)).toBeVisible();
    await expect(page.getByText('to play what others made and enter your own.')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('solves one shared Riddlewright clue without an account @phone', async ({ page }) => {
    const slug = await s.real('riddlewright');
    const [c] = made;
    await seed(slug, 'mira', c, platformDay());
    await page.goto(`${s.url}/e/${await s.link(slug, 'today', 'mira')}`);
    await expect(page.getByText(c.sly)).toBeVisible();
    await expect(page.getByText(c.plain)).toHaveCount(0);
    await page.getByRole('link', { name: 'Try it' }).click();
    const game = page.frameLocator('iframe');
    const keys = game.getByRole('region', { name: 'Keyboard' });
    for (const k of [...c.word.toUpperCase(), 'Guess'])
      await keys.getByRole('button', { name: k, exact: true }).click();
    await expect(page.getByText('Solved on the sly half', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: "Play today's game" })).toBeVisible();
    await page.getByRole('link', { name: 'Back to the entry' }).click();
    await expect(page.getByText(c.plain)).toBeVisible();
  });
});
