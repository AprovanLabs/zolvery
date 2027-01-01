import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/evenly-torn?mode=${mode}`);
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

  await button('Inspire me').click();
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
  await expect(button('Finish')).toBeDisabled();
  await page.keyboard.type('no stairs');
  await expect(a).toHaveValue('Own a lighthouse, but no stairs');

  await button('Swap choices').click();
  await expect(a).toHaveValue('Own 3 canal boats');
  await button('Tip').click();
  await expect(status).toContainText('ten friends');
  await button("I'm torn").click();
  await expect(status).toContainText('sweet spot');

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

test('submits a daily Evenly Torn question', async ({ page }) => {
  await signIn(page.request, unique('et'));
  const { game, a, b, button, status } = await open(page, 'daily');
  await expect(game.getByText(/Today's theme/)).toBeVisible();
  await a.fill('Juggle geese');
  await b.fill('Herd cats');
  await expect(status).toContainText('one question a day');
  await button('Pick B').click();
  await expect(game.getByText('Just your hunch. Real votes come later')).toBeVisible();
  await button('Submit').click();
  await expect(page.getByText('Question submitted').first()).toBeVisible();
  await expect(game.getByText('Juggle geese')).toBeVisible();
  await expect(button('See examples')).toHaveCount(0);
});
