import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import type { View } from '../games/sealed-routes/rules';
import { choose, seatTwo, startGame } from './people';

const free = (game: FrameLocator, kind = 'road') =>
  game.locator(`.z-edge:not([aria-disabled])[aria-label*="${kind}"]`);
const status = (game: FrameLocator) => game.getByRole('status');
const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);

/** The road at a fixed place, so it can be found again once claimed. */
async function road(game: FrameLocator, kind: string) {
  const i = await free(game, kind).first().getAttribute('data-line');
  return game.locator(`[data-line="${i}"]`);
}

async function press(page: Page, game: FrameLocator, i: string | null, touch: boolean) {
  const box = (await game.locator(`[data-line="${i}"]`).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

test('claims roads and takes on the spare route in Sealed Routes @phone', async ({
  page,
  isMobile,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/sealed-routes?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(status(game)).toHaveText(/Join each pair of towns/);
  await expect(game.getByRole('button', { name: /^Route / })).toHaveCount(3);
  expect(await overflow(game)).toBeLessThanOrEqual(0);

  const map = game.getByRole('group', { name: /^Map with a (river|ridge)/ });
  await expect(map).toHaveCSS('background-image', /svg/);
  await expect(
    map.locator('.z-edge[aria-label*=", bridge"], .z-edge[aria-label*=", pass"]'),
  ).toHaveCount(2);
  await expect(game.locator('.sr-town')).toHaveCount(18);
  const spill = await map.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [...el.querySelectorAll('.sr-town')].filter((t) => {
      const r = t.getBoundingClientRect();
      return r.left < box.left || r.right > box.right;
    }).length;
  });
  expect(spill).toBe(0);

  const route = game.getByRole('button', { name: /^Route / }).first();
  const end = (await route.locator('.sr-end').first().textContent())!;
  await expect(map.getByRole('img', { name: `${end}, end of a route` })).toBeVisible();
  await route.click();
  await expect(route).toHaveAttribute('aria-pressed', 'true');
  await expect(status(game)).toHaveText(/needs \d more road/);
  await expect(status(game)).toContainText(end);
  await route.click();

  const a = await road(game, 'short');
  await press(page, game, await a.getAttribute('data-line'), isMobile);
  await expect(status(game)).toHaveText('Pick a second short road.');
  await game.getByRole('button', { name: 'Cancel' }).click();
  await expect(a).not.toHaveAccessibleName(/chosen/);
  await press(page, game, await a.getAttribute('data-line'), isMobile);
  const b = game.locator(
    `[data-line="${await free(game, 'short').and(game.locator(':not(.sr-held)')).first().getAttribute('data-line')}"]`,
  );
  await press(page, game, await b.getAttribute('data-line'), isMobile);
  if (isMobile) await game.getByRole('button', { name: 'Claim', exact: true }).tap();
  await expect(a).toHaveAccessibleName(/Your/);
  await expect(b).toHaveAccessibleName(/Your/);
  await expect(game.getByText('Turn 2 of 6')).toBeVisible({ timeout: 10_000 });

  await game.getByRole('button', { name: /^Spare route/ }).click();
  await expect(status(game)).toHaveText(/Spend this turn/);
  await game.getByRole('button', { name: 'Take on spare' }).click();
  await expect(game.getByRole('button', { name: /^Route / })).toHaveCount(4);
  await expect(game.locator('.z-seat').first()).toContainText('4 routes');
  expect(errors).toEqual([]);
});

test('plays Sealed Routes to the end with four players @phone', async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/sealed-routes');
  await choose(page, 'Players', '4');
  await startGame(page);
  const game = page.frameLocator('iframe');
  await expect(game.locator('.z-seat')).toHaveCount(4);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  const key = async (kind: string) => {
    const r = await road(game, kind);
    await r.focus();
    await page.keyboard.press('Enter');
    return r;
  };
  for (let t = 1; t <= 6; t++) {
    await expect(game.getByText(`Turn ${t} of 6`)).toBeVisible({ timeout: 15_000 });
    await expect(free(game).first()).toBeAttached({ timeout: 15_000 });
    if (await free(game, 'long').count())
      await expect(await key('long')).toHaveAccessibleName(/Your/);
    else {
      await key('short');
      const r = free(game, 'short').and(game.locator(':not(.sr-held)')).first();
      await r.focus();
      await page.keyboard.press('Enter');
    }
  }
  const whose = game.getByRole('group', { name: 'Whose routes' });
  await expect(whose).toBeVisible({ timeout: 15_000 });
  await expect(status(game)).toHaveText(/You joined \d of \d routes/);
  await whose.getByRole('button').nth(1).click();
  await expect(status(game)).toHaveText(/Bot 1 joined \d of \d routes/);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
});

test('keeps routes secret at an online table of Sealed Routes', async ({
  page,
  browser,
  baseURL,
}) => {
  const t = await seatTwo(page, browser, baseURL!, 'sealed-routes', false, true);
  const id = new URL(page.url()).pathname.split('/').pop();
  const look = async (p: Page) =>
    (await (await p.request.get(`/api/tables/${id}`)).json()).match.observation as {
      state: View;
      me: number;
    };
  const [mine, theirs] = [await look(page), await look(t.guest)];
  expect(mine.state.routes[theirs.me]).toBeNull();
  expect(theirs.state.routes[mine.me]).toBeNull();
  expect(mine.state.routes[mine.me]).toHaveLength(3);

  const [first, second, name] = mine.me === 0 ? [t.host, t.away, t.ada] : [t.away, t.host, t.bo];
  await expect(status(second)).toHaveText('Waiting…');
  for (const p of [page, t.guest])
    await expect(p.locator('.play-top')).toHaveAttribute('data-direct', 'direct', {
      timeout: 20_000,
    });
  const r = await road(first, 'long');
  await r.click();
  const seen = second.locator(`[data-line="${await r.getAttribute('data-line')}"]`);
  await expect(seen).toHaveAccessibleName(new RegExp(`${name}'s`));
  await t.close();
});
