import { expect, type Page, test } from '@playwright/test';
import { openParty } from './party';

async function open(page: Page) {
  const g = await openParty(page, 'toss-around');
  const card = g.game.locator('.t-card');
  return {
    ...g,
    card,
    async start(label = 'Start round') {
      await g.button(label).click();
      await expect(card).toHaveAttribute('data-tone', 'count');
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 500));
      await page.clock.fastForward(3100);
      await expect(card).toHaveAttribute('data-tone', 'card');
    },
    async got(next: string) {
      await g.button('Got it').click();
      await expect(card).toContainText(`Pass to ${next}`);
      await page.clock.fastForward(1000);
      await expect(card).toHaveAttribute('data-tone', 'card');
    },
    async settle() {
      await expect(card).toHaveAttribute('data-tone', 'over');
      await page.clock.fastForward(1900);
      await page.clock.resume();
    },
  };
}

test('passes the screen around in Toss Around @phone', async ({ page }) => {
  const g = await open(page);
  await g.fits();
  await g.button(/Change/).click();
  await g.button(/^Animals/).click();
  await g.start();
  await g.fits();
  await expect(g.game.getByRole('timer')).toHaveText('1:00');
  await page.clock.fastForward(12_000);
  await expect(g.game.getByRole('timer')).toHaveText('0:48');
  await expect(g.game.getByRole('img', { name: 'Seconds left: 48 of 60' })).toBeVisible();
  await expect(g.card).toContainText('80%');
  await g.got('Orange team');
  await g.button(/Skip/).click();
  await expect(g.button(/Skip/)).toContainText('2');
  await page.clock.fastForward(80_000);
  await g.settle();
  await expect(g.game.getByRole('heading', { name: 'Blue team scores!' })).toBeVisible();
  await g.fits();
  await g.button('Give this point to Orange team').click();
  await expect(g.game.getByRole('heading', { name: 'Orange team scores!' })).toBeVisible();
  await g.start('Next round');
  await expect(g.card).toContainText('Blue team');
  // The timer runs out while the word is covered.
  await g.button('Hide').click();
  await expect(g.card.locator('.z-bigtext')).toBeHidden();
  await page.clock.fastForward(80_000);
  await g.settle();
  await g.button('End game').click();
  await g.button('Tap again to end').click();
  await expect(page.getByText('Orange team wins with 2 points')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('shows off-limits words in Sidestep @phone', async ({ page }) => {
  const g = await open(page);
  await g.button('Sidestep').click();
  await g.button(/Change/).click();
  // Only cards with off-limits words are counted, fewer than the full supply.
  await expect(g.game.locator('.z-deck-mix')).toContainText(/(^|\D)\d{3} words/);
  await g.game.locator('.z-deck-mix').click();
  await g.start();
  const off = g.game.getByRole('list', { name: 'Off-limits words' });
  await expect(off.locator('li')).toHaveCount(4);
  await g.fits();
  await g.hideAndShow(off);
  for (let i = 0; i < 4; i++) {
    await g.button('Slip').click();
    await page.clock.fastForward(400);
  }
  await g.settle();
  await expect(g.game.getByText('Blue team slipped with no skips left.')).toBeVisible();
  expect(g.errors).toEqual([]);
});
