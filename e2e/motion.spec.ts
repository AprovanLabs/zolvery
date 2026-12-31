import { expect, type Page, test } from '@playwright/test';

async function open(page: Page, slug: string) {
  await page.goto(`/play/${slug}?mode=local`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  expect(
    await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  return game;
}

/** Counts the animations the kit starts from now on. */
async function count(page: Page) {
  await page.frames()[1].evaluate(() => {
    const w = window as any;
    w.moved = 0;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      if ((this as Element).closest('.z-cells')) w.moved++;
      return animate.apply(this, args);
    };
  });
  return () => page.frames()[1].evaluate(() => (window as any).moved as number);
}

test('remembers one choice between automatic and manual rolls @phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let game = await open(page, 'royal-game-of-ur');
  const toggle = () => game.getByRole('switch', { name: 'Auto-roll' });
  const roll = () => game.getByRole('button', { name: 'Roll', exact: true });
  const movable = () => game.locator('[data-tone="hold"]');

  // The frame tells the page a moment after the click, so wait until it is saved.
  const choose = async (auto: boolean) => {
    await toggle().click();
    await expect(toggle()).toBeChecked({ checked: auto });
    await expect
      .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('zolvery.prefer') ?? '{}')))
      .toMatchObject({ auto });
  };

  await expect(toggle()).toBeChecked();
  // The bot may start. A throw already showing stays when the switch goes off.
  await expect(movable().first()).toBeVisible({ timeout: 10_000 });
  await choose(false);
  await expect(movable().first()).toBeVisible();
  const next = async () => {
    await movable().first().click();
    await expect(roll()).toBeVisible({ timeout: 10_000 });
    await expect(game.getByRole('status')).toContainText('Roll the dice.');
    await expect(movable()).toHaveCount(0);
  };
  await next();
  const settled = () => expect(roll().or(movable().first())).toBeVisible({ timeout: 10_000 });
  for (let i = 0; i < 10 && !(await movable().count()); i++) {
    await roll().click();
    await settled();
  }
  await expect(movable().first()).toBeVisible();

  await next();
  await roll().focus();
  await page.keyboard.press('Enter');
  await settled();
  await expect(game.locator(':focus')).toHaveCount(1);
  await choose(true);
  await expect(movable().first()).toBeVisible({ timeout: 10_000 });

  // The same choice rolls in a game that waits by default.
  game = await open(page, 'yacht-dice');
  await expect(toggle()).toBeChecked();
  await expect(game.getByRole('button', { name: /Roll/ })).toContainText('2 left');
  await choose(false);
  game = await open(page, 'backgammon');
  await expect(toggle()).not.toBeChecked();
  expect(errors).toEqual([]);
});

for (const reduced of [false, true])
  test(`pieces ${reduced ? 'stay still under reduced motion' : 'move across the board'}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const game = await open(page, 'chess');
    const moved = await count(page);
    await game.getByRole('button', { name: /^e2/ }).click();
    await game.getByRole('button', { name: /^e4/ }).click();
    await expect(game.getByRole('button', { name: /^e4, white pawn/ })).toBeVisible();
    if (reduced) expect(await moved()).toBe(0);
    else expect(await moved()).toBeGreaterThan(0);
    await expect(game.locator('[data-flying]')).toHaveCount(0);
  });
