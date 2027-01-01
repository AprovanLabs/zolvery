import { expect, test } from '@playwright/test';
import { openParty } from './party';

test('acts out one prompt in Charades @phone', async ({ page }) => {
  const g = await openParty(page, 'charades');
  await g.fits();
  await g.button(/^Animals/).click();
  await g.fits();
  await g.button('Start turn').click();
  await expect(g.game.getByText('Pass to Player 1 for Blue')).toBeVisible();
  await g.peek();
  const offer = g.game.locator('.z-party-offers button').first();
  await g.hideAndShow(offer);
  const prompt = (await offer.textContent())!;
  await offer.click();
  await g.begin();
  await expect(g.word).toHaveText(prompt);
  await g.fits();
  await g.hideAndShow(g.word, async () => {
    await page.clock.fastForward(10_000);
    await expect(g.game.getByRole('timer')).toHaveText('1:20');
  });
  await expect(g.word).toHaveText(prompt);
  await g.button('Got it').click();
  await expect(g.card).toHaveAttribute('data-tone', 'over');
  await page.clock.fastForward(1300);
  await page.clock.resume();
  await expect(g.game.getByRole('heading', { name: '1 point' })).toBeVisible();
  await g.button('End game').click();
  await g.button('Tap again to end').click();
  await expect(page.getByText('Blue wins with 1 point')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('acts out many prompts in one Charades turn', async ({ page }) => {
  const g = await openParty(page, 'charades', { pick: { 'Each turn': 'many' } });
  await g.button(/^Movies/).click();
  await g.button('Start turn').click();
  await g.begin();
  await g.answer('Got it');
  await page.keyboard.press('h');
  await expect(g.word).toBeHidden();
  await g.game.locator('.z-cover').click();
  await expect(g.word).toBeVisible();
  await g.answer('Pass', 'pass');
  await g.answer('Got it');
  await g.timeUp(90);
  await expect(g.game.getByRole('heading', { name: '2 points' })).toBeVisible();
  await expect(g.button('Next: Player 2 for Orange')).toBeVisible();
  expect(g.errors).toEqual([]);
});
