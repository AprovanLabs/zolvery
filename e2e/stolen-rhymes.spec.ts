import { expect, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { agree, fits } from './people';

const LINES = [
  'Last night I dreamed about the',
  'and woke up tangled in a',
  'My brother swears it was the',
  'So who will pay for all this',
];
const MIRA = [
  'A heron wandered past the',
  'and left behind a single',
  'I followed footprints to the',
  'and came home humming of',
];
const THEO = [
  'Our baker dreams about the',
  'while kneading dough beside the',
  'The oven sings about the',
  'and everyone applauds the',
];
const ASK = 'Which poem do you like more?';

async function open(page: Page, url = '/play/stolen-rhymes?mode=local', start?: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // The shared editor asks for focus before the first press, which the frame may decline.
    if (m.type() === 'error' && !m.text().includes('focus-without-user-activation'))
      errors.push(m.text());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(url);
  if (start) await page.getByRole('button', { name: start }).click();
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const boxes = game.getByRole('textbox');
  await expect(boxes).toHaveCount(4);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const endings = await game.locator('.z-entry-end b').allTextContents();
  const button = (name: string) => game.getByRole('button', { name, exact: true });
  const write = async () => {
    for (const [i, text] of LINES.entries()) await boxes.nth(i).fill(text);
  };
  return {
    game,
    boxes,
    endings,
    errors,
    button,
    write,
    status: game.getByRole('status'),
    poem: game.getByRole('group', { name: 'Your poem' }),
    review: game.locator('.z-entry-read'),
    enter: async () => {
      await write();
      await button('Review poem').click();
      await button('Enter poem').click();
      await expect(page.getByText('Poem finished')).toBeVisible();
    },
  };
}

test('writes, reviews, and finishes a practice poem @phone', async ({ page }) => {
  const { game, boxes, endings, errors, status, button, poem, review } = await open(page);
  const next = button('Review poem');
  await expect(status).toContainText(`"${endings[0]}" rhymes with`);
  await expect(next).toBeDisabled();

  await button('Idea').click();
  const first = await status.textContent();
  await button('Another').click();
  await expect(status).not.toHaveText(first!);

  await boxes.nth(0).click();
  await boxes.nth(0).fill('Visit www.example.com for');
  await expect(game.getByText('Leave out links')).toBeVisible();

  for (const [i, text] of LINES.entries()) {
    await boxes.nth(i).click();
    await boxes.nth(i).fill(text);
  }
  await boxes.nth(3).fill(LINES[0]);
  await expect(game.getByText('Line 4 repeats line 1')).toBeVisible();
  await expect(next).toBeDisabled();
  await boxes.nth(3).fill(LINES[3]);
  await button('Question mark').click();
  await expect(button('Question mark')).toHaveAttribute('aria-pressed', 'true');
  await expect(game.locator('.z-entry-end').nth(3)).toHaveText(`${endings[3]}?`);

  await next.click();
  await expect(review).toContainText(`${LINES[3]} ${endings[3]}?`);
  await button('Keep writing').click();
  await expect(boxes.nth(2)).toHaveValue(LINES[2]);
  await next.click();
  await button('Finish poem').click();

  await expect(page.getByText('Practice poem finished')).toBeVisible();
  await expect(poem.locator('b')).toHaveText(endings);
  await button('See an example').click();
  await expect(game.getByText('Example 1 of 4')).toBeVisible();
  await button('Another example').click();
  await expect(game.getByText('Example 2 of 4')).toBeVisible();

  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(boxes.nth(0)).toHaveValue('');
  expect(errors).toEqual([]);
});

test('writes a whole poem from the keyboard', async ({ page }) => {
  const { boxes, endings, button, review } = await open(page);
  await boxes.nth(0).focus();
  for (const [i, text] of LINES.entries()) {
    await expect(boxes.nth(i)).toBeFocused();
    // The ending typed out of habit and trailing punctuation both settle.
    await page.keyboard.type(i === 0 ? `${text} ${endings[0]},` : `${text}.`);
    await page.keyboard.press('Enter');
  }
  await expect(review).toContainText(`${LINES[0]} ${endings[0]},`);
  await expect(review).toContainText(`${LINES[1]} ${endings[1]}.`);
  await expect(button('Finish poem')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Practice poem finished')).toBeVisible();
});

test.describe('weekly round', () => {
  let s: Awaited<ReturnType<typeof boardsServer>>;
  test.beforeAll(async () => {
    s = await boardsServer();
  });
  test.afterAll(() => s?.close());

  const seeded = async () => {
    const slug = await s.real('stolen-rhymes');
    await s.moves(slug, 'mira', [['submit', MIRA]]);
    await s.moves(slug, 'theo', [['submit', THEO]]);
    return slug;
  };

  test("enters this week's poem, judges others, and reads results @phone", async ({ page }) => {
    const slug = await seeded();
    const day = s.finished(slug, 'week');
    const old = ['lantern', 'rain', 'pattern', 'train'];
    for (let i = 0; i < 6; i++)
      await s.put(
        slug,
        'week',
        i ? `poet${i}` : 'ann',
        {
          lines: [
            `Poet ${'abcdef'[i]} carried a lantern`,
            'out into the rain',
            'and traced a silver pattern',
            'beside the evening train.',
          ],
          bold: old,
        },
        { day, prompt: 'Lines ending in lantern, rain, pattern, and train' },
      );
    for (let i = 0; i < 6; i++) await s.rate(slug, 'week', `judge${i}`, () => 0, 4, day);

    await page.context().addCookies([await s.cookie('ann')]);
    const { game, boxes, endings, button, poem, status, write } = await open(
      page,
      `${s.url}/play/${slug}?mode=daily`,
    );
    await expect(game.getByText("This week's endings")).toBeVisible();
    await expect(page.getByText('One attempt a week')).toBeVisible();
    await boxes.nth(0).fill(LINES[0]);
    await page.waitForTimeout(400);
    await page.reload();
    await expect(boxes.nth(0)).toHaveValue(LINES[0]);
    await write();
    await button('Review poem').click();
    await expect(status).toContainText('one poem a week');
    await button('Enter poem').click();
    await expect(page.getByText('Poem finished')).toBeVisible();
    await expect(page.getByText('Done for this week')).toBeVisible();
    await expect(poem).toContainText(`${LINES[0]} ${endings[0]}`);
    const [a, b, c, d] = endings;
    await expect(game.getByText(`Lines ending in ${a}, ${b}, ${c}, and ${d}`)).toBeVisible();

    const ballot = page.getByRole('region', { name: ASK });
    await expect(ballot.getByRole('article')).toHaveCount(2);
    await expect(ballot).toContainText(MIRA[0]);
    await expect(ballot).toContainText(THEO[0]);
    await expect(ballot.getByRole('article').first().locator('strong')).toHaveText(endings);
    expect(await fits(page)).toBe(true);
    await ballot.getByRole('button', { name: 'Pick entry 1' }).click();
    await expect(ballot.getByRole('status')).toHaveText('2 of 5');
    await expect(ballot.getByText('Example')).toHaveCount(2);

    await page.reload();
    await expect(poem).toContainText(`${LINES[0]} ${endings[0]}`);
    await expect(boxes).toHaveCount(0);

    await page.goto(`${s.url}/boards/${slug}`);
    await expect(page.getByText('Lines ending in lantern, rain, pattern, and train')).toBeVisible();
    const rows = page.getByRole('list', { name: 'Best poems' }).getByRole('listitem');
    await expect(rows).toHaveCount(6);
    await expect(rows.first()).toContainText(/^1.*Picked \d+ of \d+/);
    expect(await fits(page)).toBe(true);
  });

  test('keeps a guest poem and enters it after sign-up', async ({ page }) => {
    const slug = await seeded();
    const { endings, poem, enter } = await open(
      page,
      `${s.url}/play/${slug}`,
      "Play this week's game",
    );
    await enter();
    await expect(page.getByText("to enter it in this week's vote")).toBeVisible();
    const ballot = page.getByRole('region', { name: ASK });
    await expect(ballot).toHaveCount(0);

    await page.getByRole('link', { name: 'Create a free account' }).click();
    await page.getByLabel('Test account').fill('newpoet');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByLabel('Display name').fill('newpoet');
    await agree(page);
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(ballot).toContainText(MIRA[0]);
    await expect(poem).toContainText(`${LINES[0]} ${endings[0]}`);
  });
});
