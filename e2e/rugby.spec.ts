import { expect, type Page, test } from '@playwright/test';
import {
  begin,
  field,
  forfeit,
  frameOf,
  middle,
  press,
  seatLive,
  spot,
  watchErrors,
} from './realtime';

const ball = (page: Page) => frameOf(page).locator('[data-ball]');
const mine = (page: Page, seat = 0) => frameOf(page).locator(`[data-on="${seat}"]`);
const tackles = (page: Page) => frameOf(page).locator('[data-tackles]');
const has = async (page: Page) => Number(await ball(page).getAttribute('data-has'));
const button = (page: Page, name: string) => frameOf(page).getByRole('button', { name });

/** Remembers brief moments: flights of the ball, dashes, and tackles used. */
const watch = (page: Page) =>
  frameOf(page)
    .locator('body')
    .evaluate((el) => {
      const seen: string[] = [];
      (window as any).seen = seen;
      new MutationObserver((all) => {
        for (const m of all) {
          const v = (m.target as Element).getAttribute(m.attributeName!);
          if (!v) continue;
          const what =
            m.attributeName === 'data-flight'
              ? v
              : m.attributeName === 'data-tackles'
                ? `left ${v}`
                : 'dash';
          if (!seen.includes(what)) seen.push(what);
        }
      }).observe(el, {
        subtree: true,
        attributes: true,
        attributeFilter: ['data-flight', 'data-dash', 'data-tackles'],
      });
    });
const seen = (page: Page) => ball(page).evaluate(() => (window as any).seen as string[]);

async function tap(page: Page, name: string) {
  const hand = await press(page, await middle(button(page, name)));
  await hand.up();
}

test('passes and dodges in Rugby @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.goto('/play/rugby?mode=local');
  await expect(tackles(page)).toHaveAttribute('data-tackles', '4');
  await expect(frameOf(page).locator('[data-player]')).toHaveCount(6);
  await expect(frameOf(page).locator('[data-drive]')).toHaveText('25s');
  const bar = (await frameOf(page).locator('[data-drive] .z-track').boundingBox())!;
  expect(bar.width).toBeGreaterThan(40);
  await watch(page);
  await begin(page);
  const pitch = (await field(page).boundingBox())!;
  expect(pitch.height > pitch.width).toBe(isMobile);
  const pads = (await button(page, 'Dodge').boundingBox())!;
  expect(pads.y + pads.height).toBeLessThanOrEqual(page.viewportSize()!.height);

  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  if (isMobile) await tap(page, 'Pass');
  else await page.keyboard.press('e');
  await expect.poll(() => seen(page)).toContain('pass');
  await expect(mine(page)).not.toHaveAttribute('data-player', '0');
  await expect.poll(() => has(page)).toBeGreaterThan(0);
  if (isMobile) await tap(page, 'Dodge');
  else await page.keyboard.press('Space');
  await expect.poll(() => seen(page)).toContain('dash');
  await expect(frameOf(page).locator('[data-timer="rest"]')).toBeAttached();
  await expect(frameOf(page).locator('[data-drive]')).not.toHaveText('25s');
  await expect.poll(() => seen(page), { timeout: 10_000 }).toContain('left 3');
  expect(errors).toEqual([]);
});

test('runs and picks a teammate in Rugby @phone', async ({ page, isMobile }) => {
  await page.goto('/play/rugby?mode=local');
  await begin(page);
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  const before = await middle(mine(page));
  if (isMobile) {
    const from = await spot(page, 0.5, 0.9);
    const hand = await press(page, from);
    await hand.to({ x: from.x, y: from.y + 30 });
    await expect.poll(async () => (await middle(mine(page))).y).toBeGreaterThan(before.y + 8);
    await hand.up();
  } else {
    await page.keyboard.down('ArrowLeft');
    await expect.poll(async () => (await middle(mine(page))).x).toBeLessThan(before.x - 15);
    await page.keyboard.up('ArrowLeft');
  }
  const other = (await frameOf(page).locator('[data-to]').getAttribute('data-to'))!;
  const hand = await press(page, await middle(frameOf(page).locator(`[data-player="${other}"]`)));
  await hand.up();
  await expect(mine(page)).toHaveAttribute('data-player', other);
});

test('keeps one player beside permanent teammates in Rugby', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/play/rugby');
  await expect(page.getByText('You and 2 computer teammates')).toBeVisible();
  const mates = page.getByRole('group', { name: 'Computer teammates' });
  await mates.getByRole('button', { name: /Keep permanent/ }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await begin(page);
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  await page.keyboard.press('e');
  await expect.poll(() => has(page)).not.toBe(0);
  await expect(frameOf(page).locator('.z-arena-pad:not([data-main])')).toHaveText(/Call|Dash/);
  await page.keyboard.press('q');
  await expect(mine(page)).toHaveAttribute('data-player', '0');
  expect(errors).toEqual([]);
});

test('plays Rugby with the mouse', async ({ page }) => {
  const kickoff = async () => {
    await page.goto('/play/rugby?mode=local');
    await expect(ball(page)).toBeAttached();
    await watch(page);
    await begin(page);
    await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  };
  await kickoff();
  const before = await middle(mine(page));
  await page.mouse.move(before.x - 160, before.y, { steps: 3 });
  await expect
    .poll(async () => (await middle(mine(page))).x, { intervals: [50] })
    .toBeLessThan(before.x - 15);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => seen(page)).toContain('dash');
  // A fresh start, with both teammates behind the ball and time to pass.
  await kickoff();
  const mate = await middle(frameOf(page).locator('[data-player="2"]'));
  await page.mouse.click(mate.x, mate.y, { button: 'right' });
  await expect.poll(() => seen(page)).toContain('pass');
});

test('plays Rugby online', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'rugby', {
    settings: { goal: '2' },
    start: true,
  });
  // Each player defends the left end.
  for (const [p, seat] of [
    [page, 0],
    [t.guest, 1],
  ] as const) {
    const own = await middle(frameOf(p).locator(`[data-posts="${seat}"]`));
    const other = await middle(frameOf(p).locator(`[data-posts="${1 - seat}"]`));
    expect(own.x).toBeLessThan(other.x);
  }
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  await page.keyboard.press('e');
  await expect.poll(() => has(t.guest)).toBeGreaterThan(0);
  await expect(button(t.guest, 'Tackle')).toBeVisible();
  const was = await mine(t.guest, 1).getAttribute('data-player');
  await t.guest.keyboard.press('q');
  await expect(mine(t.guest, 1)).not.toHaveAttribute('data-player', was!);
  await forfeit(t.guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  expect(errors).toEqual([]);
  await t.close();
});
