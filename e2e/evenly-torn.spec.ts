import { expect, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';

async function open(page: Page, url = '/play/evenly-torn?mode=local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(url);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const a = game.getByRole('textbox', { name: 'Choice A' });
  const b = game.getByRole('textbox', { name: 'Choice B' });
  await expect(a).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return {
    game,
    a,
    b,
    errors,
    status: game.getByRole('status'),
    button: (name: string | RegExp) => game.getByRole('button', { name, exact: true }),
  };
}

test('writes and balances a question in Evenly Torn @phone', async ({ page }) => {
  const { game, a, b, button, status, errors } = await open(page);
  await expect(
    game.getByRole('img', { name: 'Goal: five in ten on each side: 50% pick A, 50% pick B' }),
  ).toBeVisible();
  await expect(button('Finish')).toBeDisabled();

  await button('Idea').click();
  const first = await a.inputValue();
  expect(first).not.toBe('');
  await button('Another').click();
  await expect(a).not.toHaveValue(first);
  await button('Clear').click();
  await expect(a).toHaveValue('');
  await button('Undo').click();
  await expect(a).not.toHaveValue('');

  await a.fill('Own a lighthouse');
  await expect(status).toContainText('pick over A');
  await b.fill('own a lighthouse?');
  await expect(status).toContainText('same thing');
  await expect(button('Finish')).toBeDisabled();

  await b.fill('Own a lighthouse and a boat');
  await expect(status).toContainText('B is A plus extra');
  await expect(game.getByRole('img', { name: /A quick hunch/ })).toBeVisible();

  await b.fill('Own 2 canal boats');
  await button('Raise 2 in choice B').click();
  await expect(b).toHaveValue('Own 3 canal boats');

  await button('Pick A').click();
  await expect(
    game.getByRole('img', { name: 'Just your hunch. Practice only: more might pick A' }),
  ).toBeVisible();
  await expect(game.getByText('Just your hunch. Practice only')).toBeVisible();
  await expect(game.locator('.et-crowd')).not.toContainText('%');
  await button('Add a catch').click();
  await expect(a).toBeFocused();
  await expect(status).toContainText("What's the catch on A?");
  await page.keyboard.type('no stairs');
  await expect(a).toHaveValue('Own a lighthouse, but no stairs');

  await button('Swap').click();
  await expect(a).toHaveValue('Own 3 canal boats');
  await button('Idea').click();
  await expect(status).toContainText('ten friends');
  await button("I'm torn").click();
  await expect(game.getByText(/sweet spot/)).toBeVisible();

  await button('Finish').click();
  await expect(page.getByText('Practice question finished')).toBeVisible();
  await expect(game.getByText('Own a lighthouse, but no stairs')).toBeVisible();
  await button('See examples').click();
  await expect(game.locator('.et-examples .et-sheet')).toHaveCount(3);
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(a).toHaveValue('');
  expect(errors).toEqual([]);
});

test('writes an Evenly Torn question by keyboard or paste', async ({ page }) => {
  const { a, b, button, errors } = await open(page);
  await a.click();
  await page.keyboard.type('would you rather juggle geese');
  await page.keyboard.press('Enter');
  await expect(b).toBeFocused();
  await page.keyboard.type('or herd cats?');
  await page.keyboard.press('Enter');
  await expect(button('Finish')).toBeFocused();

  await button('Clear').click();
  await a.evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text', 'Would you rather nap in a canoe or doze in a hammock?');
    el.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  await expect(a).toHaveValue('Nap in a canoe');
  await expect(b).toHaveValue('Doze in a hammock');
  await b.press('Control+Enter');
  await expect(page.getByText('Practice question finished')).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('with other players', () => {
  let s: Awaited<ReturnType<typeof boardsServer>>;
  test.beforeAll(async () => {
    s = await boardsServer();
  });
  test.afterAll(() => s?.close());

  const submit = async (page: Page, slug: string) => {
    const o = await open(page, `${s.url}/play/${slug}?mode=daily`);
    await expect(o.game.getByText(/Today's theme/)).toBeVisible();
    await o.a.fill('Juggle geese');
    await o.b.fill('Herd cats');
    await expect(o.status).toContainText('one question a day');
    await o.button('Pick B').click();
    await expect(o.game.getByText('Just your hunch. Real votes come later')).toBeVisible();
    await o.button('Submit').click();
    await expect(page.getByText('Question submitted').first()).toBeVisible();
    await expect(o.game.getByText('Juggle geese')).toBeVisible();
    await expect(o.button('See examples')).toHaveCount(0);
    return o;
  };
  const ballot = (page: Page) => page.getByRole('region', { name: 'Would you rather…' });

  test('answers other questions and reads Evenly Torn results @phone', async ({ page }) => {
    const slug = await s.real('evenly-torn');
    await s.moves(slug, 'mira', [['submit', ['Tea forever', 'Coffee forever']]]);
    await s.rate(slug, 'today', 'judge0', () => 1, 1);

    const day = s.finished(slug, 'today');
    const past = ['Cats', 'Rain', 'Trains', 'Pears', 'Maps'].map((w) => [w, `${w} twice over`]);
    await s.put(slug, 'today', 'w0', { choices: past[0] }, { day });
    for (let i = 0; i < 4; i++) await s.rate(slug, 'today', `judge${i}`, () => i % 2, 1, day);
    for (let i = 1; i < past.length; i++)
      await s.put(slug, 'today', `w${i}`, { choices: past[i] }, { day });
    for (let i = 4; i < 10; i++) await s.rate(slug, 'today', `judge${i}`, () => 0, 99, day);

    await page.context().addCookies([await s.cookie('ann')]);
    const { errors } = await submit(page, slug);
    const b = ballot(page);
    await expect(b.getByText('Choose one to see how others answered.')).toBeVisible();
    // The finished view gives its room to the ballot.
    await expect
      .poll(async () => (await page.locator('iframe').boundingBox())!.height)
      .toBeLessThan(320);
    await b.getByRole('button', { name: 'Tea forever' }).click();
    await expect(b.getByRole('button', { name: /Tea forever\s*50%/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(b.getByText('2 answers so far')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );

    await b.getByRole('button', { name: 'Next' }).click();
    await expect(b.getByText('Choose one to see how others answered.')).toBeVisible();
    await expect(b.getByRole('button', { name: /Tea forever/ })).toHaveCount(0);
    await expect(b.getByText('Example', { exact: true })).toHaveCount(0);

    await page.goto(`${s.url}/boards/${slug}`);
    const rows = page.getByRole('list', { name: 'Closest splits' }).getByRole('listitem');
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toContainText(/^1/);
    await expect(rows.first()).toContainText('Cats');
    await expect(rows.last()).toContainText('100%');
    expect(errors).toEqual([]);
  });

  test('keeps a signed-out Evenly Torn question private', async ({ page }) => {
    const slug = await s.real('evenly-torn');
    await s.moves(slug, 'mira', [['submit', ['Tea forever', 'Coffee forever']]]);
    await submit(page, slug);
    await expect(page.getByText(/Only you can see this entry/)).toBeVisible();
    await expect(ballot(page)).toHaveCount(0);
    await expect(page.getByText('Tea forever')).toHaveCount(0);
  });

  test('answers past Evenly Torn favorites after submitting @phone', async ({ page }) => {
    const slug = await s.real('evenly-torn');
    const day = s.finished(slug, 'today');
    await s.put(
      slug,
      'today',
      'mira',
      { choices: ['Own a lighthouse', 'Own a canal boat'] },
      { day },
    );
    for (let i = 0; i < 4; i++) await s.rate(slug, 'today', `judge${i}`, () => i % 2, 1, day);
    await s.approve(slug);

    await page.context().addCookies([await s.cookie('ann')]);
    const { errors } = await submit(page, slug);
    await expect(page.getByRole('button', { name: 'Share your entry' })).toBeVisible();
    const b = ballot(page);
    const shelf = page.getByRole('region', { name: 'Favorites from past rounds' });
    for (let i = 0; i < 3; i++) {
      await expect(b.getByText(`${i + 1} of 3`)).toBeVisible();
      await expect(shelf).toHaveCount(0);
      await b.locator('button.entry-choice').first().click();
      await b.getByRole('button', { name: /^(Next|Done)$/ }).click();
    }
    // The ballot gives its room back.
    await expect(shelf).toBeVisible();
    const rested = page.getByRole('region', { name: 'Thanks for judging' });
    expect((await rested.boundingBox())!.height).toBeLessThan(250);
    await shelf.getByRole('button', { name: 'Own a canal boat' }).click();
    await expect(shelf.getByRole('button', { name: /Own a canal boat\s*50%/ })).toBeVisible();
    await expect(shelf).toContainText('4 answers');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(errors).toEqual([]);
  });
});
