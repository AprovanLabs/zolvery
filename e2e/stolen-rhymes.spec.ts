import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

const LINES = [
  'Last night I dreamed about the',
  'and woke up tangled in a',
  'My brother swears it was the',
  'So who will pay for all this',
];

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/stolen-rhymes?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const boxes = game.getByRole('textbox');
  await expect(boxes).toHaveCount(4);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const endings = await game.locator('.r-end b').allTextContents();
  return {
    game,
    boxes,
    endings,
    errors,
    status: game.getByRole('status'),
    button: (name: string) => game.getByRole('button', { name, exact: true }),
    poem: game.getByRole('group', { name: 'Your poem' }),
  };
}

test('writes, reviews, and finishes a practice poem @phone', async ({ page }) => {
  const { game, boxes, endings, errors, status, button, poem } = await open(page);
  const review = button('Review poem');
  await expect(status).toContainText(`"${endings[0]}" rhymes with`);
  await expect(review).toBeDisabled();

  await button('Idea').click();
  const first = await status.textContent();
  await button('Another idea').click();
  await expect(status).not.toHaveText(first!);

  await boxes.nth(0).click();
  await boxes.nth(0).fill('Visit www.example.com for');
  await expect(status).toHaveText('Leave out links');

  for (const [i, text] of LINES.entries()) {
    await boxes.nth(i).click();
    await boxes.nth(i).fill(text);
  }
  await button('Question mark').click();
  await expect(button('Question mark')).toHaveAttribute('aria-pressed', 'true');
  await expect(game.locator('.r-end').nth(3)).toHaveText(`${endings[3]}?`);

  await review.click();
  await expect(poem).toContainText(`${LINES[3]} ${endings[3]}?`);
  await button('Keep writing').click();
  await expect(boxes.nth(2)).toHaveValue(LINES[2]);
  await review.click();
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
  const { boxes, endings, button, poem } = await open(page);
  await boxes.nth(0).focus();
  for (const [i, text] of LINES.entries()) {
    await expect(boxes.nth(i)).toBeFocused();
    // The ending typed out of habit and trailing punctuation both settle.
    await page.keyboard.type(i === 0 ? `${text} ${endings[0]},` : `${text}.`);
    await page.keyboard.press('Enter');
  }
  await expect(poem).toContainText(`${LINES[0]} ${endings[0]},`);
  await expect(poem).toContainText(`${LINES[1]} ${endings[1]}.`);
  await expect(button('Finish poem')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Practice poem finished')).toBeVisible();
});

test("keeps a draft and enters this week's poem", async ({ page }) => {
  await signIn(page.request, unique('poet'));
  const { game, boxes, endings, button, poem, status } = await open(page, 'daily');
  await expect(game.getByText("This week's endings")).toBeVisible();
  await boxes.nth(0).fill(LINES[0]);
  await page.waitForTimeout(400);
  await page.reload();
  await expect(boxes.nth(0)).toHaveValue(LINES[0]);
  for (const [i, text] of LINES.entries()) await boxes.nth(i).fill(text);
  await button('Review poem').click();
  await expect(status).toContainText('first poem of the week');
  await button('Enter poem').click();
  await expect(page.getByText('Poem entered')).toBeVisible();
  await expect(poem).toContainText(`${LINES[0]} ${endings[0]}`);
});
