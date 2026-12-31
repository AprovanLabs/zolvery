import { expect, test } from '@playwright/test';
import { openParty } from './party';

test('plays a full game of Link a Few @phone', async ({ page }) => {
  const g = await openParty(page, 'link-a-few');
  const cell = (i: number) => g.game.locator(`[data-cell="${i}"]`);
  const heading = (name: string) => g.game.getByRole('heading', { name });
  const choose = async (...cells: number[]) => {
    for (const i of cells) await cell(i).click();
  };

  await g.button('Add names').click();
  await g.game.getByLabel('Name of Player 1').fill('Sam');
  await g.fits();
  await g.button('Start game').click();
  await expect(heading('Pass to Sam')).toBeVisible();
  await expect(cell(0)).toHaveCount(0);

  await g.peek();
  await g.fits();
  const overflow = await g.game
    .locator('.l-face b')
    .evaluateAll(
      (all) =>
        all.filter((b) => b.getBoundingClientRect().width > b.closest('.z-cell')!.clientWidth)
          .length,
    );
  expect(overflow).toBe(0);
  await choose(0);
  await expect(g.button('Hide my picks')).toBeDisabled();
  await choose(4, 7);
  await expect(g.game.getByText('Worth 6 points if all 3 are found.')).toBeVisible();
  await g.hideAndShow(cell(0));
  await expect(cell(4)).toHaveAttribute('aria-pressed', 'true');
  const linked = await cell(0).getAttribute('aria-label');
  const kept = await cell(1).getAttribute('aria-label');
  const place = () => cell(0).evaluate((el) => JSON.stringify(el.getBoundingClientRect()));
  const before = await place();
  await g.button('Hide my 3 picks').click();

  await expect(heading('Find 3 words')).toBeVisible();
  expect(await place()).toBe(before);
  await expect(g.game.locator('[data-cell][aria-pressed="true"]')).toHaveCount(0);
  await choose(0, 4, 9);
  await expect(cell(10)).toHaveAttribute('aria-disabled', 'true');
  await g.button('Lock in').click();
  await expect(heading('2 of 3 found · +2')).toBeVisible();
  await expect(cell(0)).toHaveAttribute('aria-label', `${linked}, found`);
  await expect(cell(7)).toHaveAttribute('aria-label', /, missed$/);
  await expect(cell(9)).toHaveAttribute('aria-label', /, wrong$/);
  await g.fits();

  await g.button('Next: Player 2').click();
  await expect(heading('Pass to Player 2')).toBeVisible();
  for (let t = 1; t < 6; t++) {
    await g.peek();
    if (t === 1) {
      await expect(cell(0)).not.toHaveAttribute('aria-label', linked!);
      await expect(cell(1)).toHaveAttribute('aria-label', kept!);
    }
    await choose(2, 5, 8);
    await g.button('Hide my 3 picks').click();
    await expect(heading('Find 3 words')).toBeVisible();
    await choose(2, 5, 8);
    await g.button('Lock in').click();
    await expect(heading('All 3 found! +6')).toBeVisible();
    await g.button(t < 5 ? /^Next:/ : 'See final score').click();
  }
  await expect(heading('You did it!')).toBeVisible();
  await expect(page.getByText('Target reached with 32 points')).toBeVisible();
  await g.fits();
  expect(g.errors).toEqual([]);
});

test('plays Link a Few by keyboard', async ({ page }) => {
  const g = await openParty(page, 'link-a-few');
  const press = async (name: string) => {
    await g.button(name).focus();
    await page.keyboard.press('Enter');
  };
  await press('Start game');
  await expect(g.button('Show me')).toBeFocused();
  await page.keyboard.press('Enter');
  const cell = (i: number) => g.game.locator(`[data-cell="${i}"]`);
  await cell(0).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect(cell(1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Tab');
  await expect(g.button('Hide my 2 picks')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(g.game.getByRole('heading', { name: 'Find 2 words' })).toBeVisible();
  await expect(cell(0)).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(g.game.getByRole('heading', { name: '1 of 2 found · +1' })).toBeVisible();
  expect(g.errors).toEqual([]);
});
