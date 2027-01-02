import { expect, test } from '@playwright/test';
import { cleanUp, draft, fits, maker, pick, source } from './people';

test.afterEach(({ page }) => cleanUp(page));

const mini = (fail = 'false') => `import { defineMini, miniGrid } from 'zolvery';
export default defineMini({ view: (v) => {
  if (${fail}) throw new Error('Out of taps');
  return {
    parts: [miniGrid(1, 2, (i) => (i ? { text: String(v.count), a11y: v.count + ' taps' } : { text: '+' }))],
    moves: v.count < 3 ? [{ to: 0, move: ['tap'], a11y: 'Tap once' }] : [],
  };
} });`;

test('plays the mini view of a draft in the editor @phone', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const plain = await draft(page, { 'game.tsx': source('Plain') });
  await page.goto(`/make/${plain.id}`);
  const game = page.frameLocator('iframe');
  await expect(game.getByText('Taps: 0')).toBeVisible();
  const view = page.getByRole('combobox', { name: 'View' });
  await expect(view).toHaveCount(0);

  const d = await draft(page, { 'game.tsx': source('Small'), 'mini.ts': mini() });
  await page.goto(`/make/${d.id}`);
  await game.getByRole('button', { name: 'Tap' }).click();
  await expect(game.getByText('Taps: 1')).toBeVisible();
  await pick(view, 'mini');
  const widget = page.locator('section.widget');
  await expect(widget.getByRole('img', { name: /0 taps/ })).toBeAttached();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(widget.getByRole('link')).toHaveCount(0);
  await widget.getByRole('button', { name: /Tap once/ }).click();
  await expect(widget.getByRole('img', { name: /1 taps/ })).toBeAttached();
  expect(await fits(page)).toBe(true);
  await widget.getByRole('button', { name: 'New game' }).click();
  await expect(widget.getByRole('img', { name: /0 taps/ })).toBeAttached();

  await pick(view, 'full');
  await expect(game.getByText('Taps: 1')).toBeVisible();
});

test('says why the mini view of a draft failed', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const d = await draft(page, { 'game.tsx': source('Broken'), 'mini.ts': mini('v.count > 0') });
  await page.goto(`/make/${d.id}`);
  await pick(page.getByRole('combobox', { name: 'View' }), 'mini');
  await page
    .locator('section.widget')
    .getByRole('button', { name: /Tap once/ })
    .click();
  await expect(page.getByRole('alert').filter({ hasText: 'Out of taps' })).toBeVisible();
});
