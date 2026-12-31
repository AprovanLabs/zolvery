import { expect, type Page, test } from '@playwright/test';
import { CAST, nameOf, solve } from '../games/hoist-me-up/towers';
import { signIn, unique } from './people';
import { drag, ranked } from './sheet';

const id = (name: string) => CAST.findIndex(([n]) => n === name);
const labels = (els: Element[]) => els.map((e) => e.getAttribute('aria-label') ?? '');

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/hoist-me-up?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const picks = game.locator('.h-pick');
  const gaps = game.locator('.h-gap');
  const blocks = game.locator('.h-block');
  await expect(picks.first()).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const cast = (await picks.evaluateAll(labels)).map((l) => id(l.split(',')[0]));
  const snacks = (await gaps.evaluateAll(labels)).map((l) => {
    const [, owner, height] = l.match(/^(?:Snack for (\w+)|\w+) at height (\d+)/)!;
    return { height: Number(height), owner: owner ? id(owner) : -1 };
  });
  const [plan] = solve({ cast, snacks }, 1);
  const build = async () => {
    for (const [i, tower] of plan.entries()) {
      await gaps.nth(i).click({ position: { x: 20, y: 10 } });
      for (const a of tower)
        await game.getByRole('button', { name: new RegExp(`^${nameOf(a)},`) }).click();
    }
  };
  return {
    game,
    picks,
    gaps,
    blocks,
    build,
    errors,
    status: game.getByRole('status'),
    button: (name: string) => game.getByRole('button', { name, exact: true }),
  };
}

test('stacks animals in Hoist Me Up @phone', async ({ page }) => {
  const g = await open(page);
  await expect(g.status).toContainText('start a tower');
  await g.picks.first().click();
  await expect(g.blocks).toHaveCount(1);
  await g.button('Undo').click();
  await expect(g.blocks).toHaveCount(0);
  await drag(page, [g.picks.first(), g.gaps.nth(1)]);
  await expect(g.game.locator('.h-col').nth(1).locator('.h-block')).toHaveCount(1);
  await g.blocks.first().click();
  await expect(g.blocks).toHaveCount(0);
  await g.build();
  await expect(page.getByText('Every snack reached')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('finishes Hoist Me Up with hints', async ({ page }) => {
  const g = await open(page);
  const n = await g.gaps.count();
  for (let i = 0; i < n; i++) {
    await g.button('Hint').click();
    await expect(g.game.locator('.h-col[data-done]')).toHaveCount(i + 1);
  }
  await expect(page.getByText(`Every snack reached with ${n} hints`)).toBeVisible();
});

test('ranks a daily Hoist Me Up', async ({ page }) => {
  await signIn(page.request, unique('hoist'));
  const g = await open(page, 'daily');
  await g.build();
  await ranked(page);
});
