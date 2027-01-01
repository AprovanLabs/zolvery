import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const open = (game: FrameLocator) => game.locator('.pp-group:enabled');
const bowl = (game: FrameLocator, i: number) =>
  game.getByRole('region', { name: new RegExp(`^Bowl ${i}`) });
const pile = (game: FrameLocator) => game.getByRole('region', { name: 'Shared pile' });
const rack = (game: FrameLocator) => game.getByRole('group', { name: /rack$/ });
const rival = (game: FrameLocator) => game.getByRole('img', { name: /rack:/ });
const col = (game: FrameLocator, i: number) =>
  rack(game).getByRole('button', { name: new RegExp(`^Column ${i},`) });

async function start(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/pebble-pantry?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(open(game).first()).toBeVisible();
  return { game, errors, status: game.getByRole('status') };
}

const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);

/** Takes the first pebbles on offer and drops them in the shortest column. */
async function turn(game: FrameLocator, touch: boolean) {
  const press = (l: ReturnType<typeof col>) => (touch ? l.tap() : l.click());
  await press(open(game).first());
  const heights = await rack(game)
    .getByRole('button')
    .evaluateAll((els) => els.map((e) => e.querySelectorAll('svg').length));
  const at = col(game, heights.indexOf(Math.min(...heights)) + 1);
  await press(at);
  if (touch) await at.tap();
  await expect(rack(game)).not.toHaveAttribute('data-ready');
}

test('fills rows against the bot to the end @phone', async ({ page, isMobile }) => {
  test.setTimeout(60_000);
  const { game, errors, status } = await start(page);
  await expect(status).toContainText('Pick pebbles to take.');
  const key = game.getByRole('list', { name: 'Points for a full row' });
  await expect(key).toContainText('6');
  await expect(key).toContainText('+2');
  const place = () => rack(game).evaluate((el) => el.getBoundingClientRect().top + scrollY);
  await page.waitForTimeout(500);
  const top = await place();

  const first = bowl(game, 1).getByRole('button').first();
  if (isMobile) {
    await first.tap();
    await col(game, 2).tap();
    await expect(status).toContainText('Tap again.');
    await expect(col(game, 2)).toHaveAccessibleName('Column 2, empty, tap again to drop');
    await col(game, 2).tap();
  } else {
    await first.click();
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect(status).toContainText('in a column.');
    await col(game, 2).hover();
    await expect(status).toHaveText('Drops here.');
    await col(game, 2).click();
  }
  await expect(col(game, 2)).toHaveAccessibleName(/circle|triangle|diamond/);
  await expect(bowl(game, 1)).toHaveAccessibleName('Bowl 1, empty');

  for (let i = 2; i <= 12; i++) {
    await expect(open(game).first()).toBeVisible({ timeout: 15_000 });
    if (i === 6) expect(Math.abs((await place()) - top)).toBeLessThan(4);
    if (i === 12) await expect(status).toContainText('Last turn.');
    await turn(game, isMobile);
  }
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible({ timeout: 15_000 });
  await expect(status).toHaveText('The pantry is closed.');
  await expect.poll(() => overflow(game)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('seats four, each with a rack @phone', async ({ page, isMobile }) => {
  const { game, errors } = await start(page);
  await reconfigure(page, 'Players', '4');
  await expect(game.locator('.z-seat')).toHaveCount(4);
  await expect(game.getByRole('img', { name: /rack:/ })).toHaveCount(3);
  await expect.poll(() => overflow(game)).toBeLessThanOrEqual(0);
  await turn(game, isMobile);
  await expect(game.getByRole('img', { name: /rack: empty/ })).toHaveCount(0, { timeout: 15_000 });
  await expect(game.locator('.pp-clock')).toContainText('2/12');
  expect(errors).toEqual([]);
});

test('two people share a device by keyboard and dragging', async ({ page }) => {
  const { game, errors, status } = await start(page);
  await reconfigure(page, 'Opponent', 'person');
  await page.mouse.move(0, 0);
  await expect(status).toContainText("Player 1's turn.");
  const shapeIn = async (l: ReturnType<typeof col>) =>
    (await l.getAttribute('aria-label'))!.split(' ')[1].replace(/s$/, '');
  const three = pile(game).getByRole('button', { name: /^3 / });
  const one = await shapeIn(three);
  await three.focus();
  await page.keyboard.press('Enter');
  await expect(col(game, 1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(three).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(col(game, 1)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(col(game, 2)).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(status).toContainText("Player 2's turn.");
  await expect(rack(game)).toHaveAccessibleName("Player 2's rack");
  await expect(rival(game)).toHaveAccessibleName(new RegExp(`Player 1's rack:.*column 2 ${one}`));
  const two = pile(game).getByRole('button', { name: /^2 / });
  const other = await shapeIn(two);
  await two.dragTo(col(game, 4));
  await expect(status).toContainText("Player 1's turn.");
  await expect(col(game, 2)).toHaveAccessibleName(`Column 2, ${one}, ${one}, ${one}`);
  await expect(rival(game)).toHaveAccessibleName(new RegExp(`Player 2's rack:.*column 4 ${other}`));
  const next = bowl(game, 1).getByRole('button').first();
  const third = await shapeIn(next);
  await next.click();
  await page.keyboard.press('3');
  await expect(rival(game)).toHaveAccessibleName(new RegExp(`Player 1's rack:.*column 3 ${third}`));

  // Emptying the other bowls refills them all and leaves the pile.
  for (const i of [2, 3, 4]) {
    await bowl(game, i).getByRole('button').first().click();
    await page.keyboard.press(String(i - 1));
    await expect(status).toContainText(`Player ${i % 2 ? 2 : 1}'s turn.`);
  }
  await expect(status).toContainText('Bowls refilled.');
  await expect(game.locator('.pp-bowl[data-empty]')).toHaveCount(0);
  await expect(pile(game).getByRole('button').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('takes turns at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(
    page,
    browser,
    baseURL!,
    'pebble-pantry',
    false,
    true,
  );
  await expect(rack(away)).toBeVisible();
  const first = (await open(host).count()) ? host : away;
  const second = first === host ? away : host;
  await expect(open(second)).toHaveCount(0);
  await bowl(first, 1).getByRole('button').first().click();
  await col(first, 1).click();
  await expect(bowl(second, 1)).toHaveAccessibleName('Bowl 1, empty');
  await expect(col(second, 1)).toHaveAccessibleName('Column 1, empty');
  await pile(second).getByRole('button').first().click();
  await col(second, 3).click();
  await expect(rival(first)).toHaveAccessibleName(/column 3 (circle|triangle|diamond)/);
  await close();
});
