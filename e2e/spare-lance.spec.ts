import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { seatTwo } from './people';

const plan = (game: FrameLocator) => game.locator('.l-plan button');
const planned = (game: FrameLocator) =>
  plan(game).evaluateAll((all) =>
    all.map((b) => Number.parseInt(b.getAttribute('aria-label')!, 10)),
  );
const start = (game: FrameLocator) =>
  game.getByRole('button', { name: 'Start with this lineup' }).click();
const hand = (game: FrameLocator) => game.getByRole('group', { name: 'Your hand' });
const card = (game: FrameLocator, n: number) =>
  hand(game).getByRole('button', { name: new RegExp(`^${n}(,|$)`) });

/** Swaps cards until the lineup reads `want`, three per round and then the spare. */
async function arrange(game: FrameLocator, want: number[]) {
  for (let i = 0; i < want.length; i++) {
    const now = await planned(game);
    if (now[i] === want[i]) continue;
    await plan(game).nth(i).click();
    await plan(game).nth(now.indexOf(want[i])).click();
    await expect(plan(game).nth(i)).toHaveAccessibleName(new RegExp(`^${want[i]}(,|$)`));
  }
}

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/spare-lance?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  await expect(status).toHaveText('Swap any two cards, or start as you are.');
  return { game, errors, status };
}

const fits = async (game: FrameLocator) =>
  expect(
    await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);

/** Where the hand's cards rest, untouched by cards still being dealt in. */
const handRow = (game: FrameLocator) =>
  game.locator('.l-dock').evaluate((dock: HTMLElement) => {
    const leftOf = (el: HTMLElement) => {
      let x = 0;
      for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null)
        x += e.offsetLeft;
      return x;
    };
    const cards = [...dock.querySelectorAll<HTMLElement>('.z-hand .z-card')];
    const [first, last] = [cards[0], cards[cards.length - 1]];
    const left = leftOf(first) - leftOf(dock);
    const right = leftOf(dock) + dock.offsetWidth - (leftOf(last) + last.offsetWidth);
    return {
      count: cards.length,
      inside: left >= 0 && right >= 0,
      offCenter: Math.abs(left - right) > 4,
      width: first.offsetWidth,
      even: cards.every((c) => c.offsetWidth === first.offsetWidth),
    };
  });

/** Notes when `selector` first appears in `body`. Answers a reader of that time. */
async function watchFor(body: Locator, selector: string) {
  await body.evaluate((el, sel) => {
    const watch = new MutationObserver(() => {
      if (!el.querySelector(sel)) return;
      watch.disconnect();
      el.dataset.appeared = String(performance.timeOrigin + performance.now());
    });
    watch.observe(el, { childList: true, subtree: true });
  }, selector);
  return async () => Number(await body.getAttribute('data-appeared'));
}

test('plays a full game of Spare Lance against the bot @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors, status } = await open(page);
  await fits(game);

  const before = await planned(game);
  await plan(game).nth(0).click();
  await expect(status).toHaveText(`Now tap a card to swap with the ${before[0]}.`);
  await plan(game).nth(9).click();
  const after = await planned(game);
  expect([after[0], after[9]]).toEqual([before[9], before[0]]);

  await game.getByRole('button', { name: 'Shuffle' }).click();
  const lineup = await planned(game);
  expect(lineup.slice().sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  await start(game);
  await expect(status).toHaveText('Play a card.');
  await fits(game);

  const keep = game.getByRole('button', { name: /^(Keep it for later|Let it go)$/ });
  const ready = hand(game).locator('button:enabled');
  const again = page.getByRole('button', { name: 'Play again' });
  const record = game.locator('.l-record');
  const revealed = await watchFor(game.locator('body'), '.l-record');
  const announced = await watchFor(page.locator('body'), '.play-result');
  await expect(async () => {
    if (await keep.isVisible()) await keep.click({ timeout: 2000 });
    else if (await ready.count()) await ready.first().click({ timeout: 2000 });
    await expect(record).toBeVisible({ timeout: 300 });
  }).toPass({ timeout: 45_000, intervals: [200] });
  await expect(game.getByLabel(/^Round 3: You played/)).toBeVisible();
  await expect(again).toBeVisible();
  // The result waits for the last reveal.
  const at = await revealed();
  expect(at).toBeGreaterThan(0);
  expect((await announced()) - at).toBeGreaterThan(-50);
  await fits(game);
  expect(errors).toEqual([]);
});

test('centers the Spare Lance hand and grows its cards to fill the screen @phone', async ({
  page,
  isMobile,
}) => {
  await page.setViewportSize(isMobile ? { width: 411, height: 838 } : { width: 1280, height: 900 });
  const { game, errors, status } = await open(page);
  await start(game);
  await expect(status).toHaveText('Play a card.');
  await expect(page.locator('.game-frame[data-ready][data-fill]')).toBeVisible();

  const placed = { count: 4, inside: true, offCenter: false, even: true };
  // Ungrown, hand cards are 64px wide on a phone and 72px elsewhere.
  await expect.poll(async () => (await handRow(game)).width).toBeGreaterThan(isMobile ? 72 : 80);
  expect(await handRow(game)).toMatchObject(placed);
  const spot = game.locator('.l-spot').first();
  const sizes = await spot.evaluate((el: HTMLElement) => [
    el.offsetWidth,
    el.querySelector<HTMLElement>('.z-card')!.offsetWidth,
  ]);
  expect(sizes[0]).toBeGreaterThan(isMobile ? 92 : 96);
  expect(sizes[1]).toBe(sizes[0]);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight))
    .toBe(0);

  // The row also fits a narrow phone, where it has little room to grow.
  await page.setViewportSize({ width: 360, height: 740 });
  await expect.poll(() => game.locator('html').evaluate((el) => el.clientWidth)).toBeLessThan(361);
  await expect.poll(() => handRow(game)).toMatchObject(placed);
  expect(errors).toEqual([]);
});

test('swaps by dragging and plays Spare Lance by keyboard', async ({ page }) => {
  const { game, errors, status } = await open(page);
  const before = await planned(game);
  const a = (await plan(game).nth(0).boundingBox())!;
  const b = (await plan(game).nth(4).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await planned(game))[4]).toBe(before[0]);

  await plan(game).nth(1).focus();
  await page.keyboard.press('Enter');
  await expect(plan(game).nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(plan(game).nth(1)).toHaveAttribute('aria-pressed', 'false');
  await game.getByRole('button', { name: 'Start with this lineup' }).focus();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('Play a card.');

  const first = Number.parseInt(
    (await hand(game).getByRole('button').first().getAttribute('aria-label'))!,
    10,
  );
  await page.keyboard.press(String(first % 10));
  const use = game.getByRole('button', { name: /^Use spare/ });
  const next = game.getByRole('region', { name: 'Round 1, clash 1 result' });
  await expect(use.or(next)).toBeVisible({ timeout: 10_000 });
  if (await use.isVisible()) await page.keyboard.press('s');
  await expect(next).toBeVisible({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('hides choices and offers the spare at an online Spare Lance table', async ({
  page,
  browser,
  baseURL,
}) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'spare-lance');
  await arrange(host, [2, 3, 4, 5, 6, 7, 1, 8, 10, 9]);
  await arrange(away, [5, 6, 7, 2, 3, 4, 1, 8, 9, 10]);
  await start(host);
  await expect(host.getByRole('status')).toHaveText('Lineup locked. Waiting…');
  await start(away);

  await card(host, 2).click();
  await expect(host.getByRole('status')).toHaveText('You played the 2. Waiting…');
  const hidden = away.getByRole('group', { name: 'Their card' });
  await expect(hidden.getByLabel('Hidden card')).toBeVisible();
  await expect(hidden.getByLabel('2', { exact: true })).toHaveCount(0);

  await card(away, 5).click();
  await expect(host.getByRole('status')).toContainText('Their 5 beats your 2.');
  await expect(away.getByRole('status')).toHaveText("They're deciding whether to use their spare…");
  await host.getByRole('button', { name: 'Use spare 9' }).click();
  await expect(away.getByRole('status')).toContainText('They sent in their spare 9.');
  await away.getByRole('button', { name: 'Keep it for later' }).click();
  await expect(host.getByRole('status')).toContainText(
    /You win \d points?\. Play your next card\./,
  );
  await expect(away.getByRole('status')).toContainText(/They win \d points?\./);
  await close();
});
