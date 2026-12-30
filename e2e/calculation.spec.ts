import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/calculation?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const turned = game.getByRole('button', { name: /^Turned card/ });
  await expect(turned).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return {
    game,
    turned,
    errors,
    pile: (n: number) => game.getByRole('button', { name: new RegExp(`^Pile ${n}`) }),
    home: game.getByRole('button', { name: /^Foundation/ }),
    deck: (n: number) => game.getByText(`${n} left`, { exact: true }),
    status: game.getByRole('status'),
  };
}

/** Puts every card on the waste piles in turn until the deck runs out. */
async function dump(game: FrameLocator) {
  await game.locator('body').evaluate(async () => {
    const tick = () => new Promise((r) => setTimeout(r, 15));
    const find = (q: string) => document.querySelector<HTMLElement>(q);
    for (let i = 0; i < 400; i++) {
      const turned = find('button.k-turned');
      if (!turned) return;
      const before = turned.getAttribute('aria-label');
      turned.click();
      await tick();
      const piles = document.querySelectorAll<HTMLElement>('.k-waste .z-pile[data-spread]');
      piles[i % piles.length].click();
      for (
        let k = 0;
        k < 100 && find('button.k-turned')?.getAttribute('aria-label') === before;
        k++
      )
        await tick();
    }
  });
}

test('plays, undoes, and finishes Calculation @phone', async ({ page }) => {
  const { game, pile, home, deck, errors, status } = await open(page);
  const undo = game.getByRole('button', { name: 'Undo' });
  await expect(home).toHaveCount(4);
  await expect(deck(47)).toBeVisible();
  await expect(undo).toBeDisabled();

  await home.and(game.locator(':not([data-target])')).first().click();
  await expect(status).toContainText('That foundation needs');

  await pile(1).click();
  await expect(deck(46)).toBeVisible();
  await expect(pile(1).locator('.z-card[data-card]')).toHaveCount(1);
  await undo.click();
  await expect(deck(47)).toBeVisible();

  await game.getByRole('button', { name: 'Hint' }).click();
  await expect(status).toContainText('Try the');
  await expect(game.locator('.k-hint')).toHaveCount(2);

  await dump(game);
  // Whatever can still be built plays itself.
  const finish = game.getByRole('button', { name: /^Finish with \d+$/ });
  await expect(async () => {
    if (await finish.isVisible()) return;
    const ready = game.locator('.k-ready').first();
    if (await ready.isVisible()) {
      await ready.click();
      await home.and(game.locator('[data-target]')).first().click();
    }
    await expect(finish).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 20_000 });
  const n = (await finish.textContent())!.match(/\d+/)![0];
  await finish.click();
  await expect(page.getByText(`Built ${n} of 52 cards`)).toBeVisible();
  expect(errors).toEqual([]);
});

test('drags cards and plays Calculation by keyboard', async ({ page }) => {
  const { game, turned, pile, deck, errors } = await open(page);
  await turned.dragTo(pile(2));
  await expect(pile(2).locator('.z-card[data-card]')).toHaveCount(1);
  await expect(deck(46)).toBeVisible();

  await turned.focus();
  await page.keyboard.press('u');
  await expect(deck(47)).toBeVisible();
  await page.keyboard.press('3');
  await expect(pile(3).locator('.z-card[data-card]')).toHaveCount(1);

  await reconfigure(page, 'Waste piles', '3');
  await expect(game.getByRole('button', { name: /^Pile/ })).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('ranks a daily deal of Calculation', async ({ page }) => {
  await signIn(page.request, unique('calc'));
  const { game, pile, deck } = await open(page, 'daily');
  await expect(game.getByRole('button', { name: 'Hint' })).toHaveCount(0);
  await pile(1).click();
  await expect(deck(46)).toBeVisible();
  await expect(game.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await dump(game);
  const finish = game.getByRole('button', { name: /^Finish with/ });
  await expect(async () => {
    if (await finish.isVisible()) return;
    const ready = game.locator('.k-ready').first();
    if (await ready.isVisible()) {
      await ready.click();
      await game.locator('.k-home[data-target]').first().click();
    }
    await expect(finish).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 20_000 });
  await finish.click();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's deal/ })).toBeVisible();
});
