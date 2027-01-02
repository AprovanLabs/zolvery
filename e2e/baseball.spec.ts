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
const zone = (page: Page) => frameOf(page).locator('[data-zone]');
const count = (page: Page, name: string) => frameOf(page).locator(`[data-count="${name}"]`);
const button = (page: Page, name: string) => frameOf(page).getByRole('button', { name });

/** Remembers every stage, flight, and phase after play in the field, since each is brief. */
const watch = (page: Page) =>
  field(page).evaluate((el) => {
    const seen = new Set<string>();
    (window as any).seen = seen;
    new MutationObserver(() => {
      const b = el.querySelector<SVGElement>('[data-ball]')?.dataset;
      if (!b) return;
      seen.add(b.stage ?? '');
      seen.add(b.flight ?? '');
      if (seen.has('live') && b.phase === 'pause') seen.add('stopped');
    }).observe(el, { subtree: true, attributes: true, childList: true });
  });
const seen = (page: Page) => field(page).evaluate(() => [...(window as any).seen] as string[]);

/** Presses `key` from inside the frame just before a pitch crosses the plate. */
const pressAtPlate = (page: Page, key: string) =>
  field(page).evaluate((el, key) => {
    const o = new MutationObserver(() => {
      const z = el.querySelector<SVGElement>('[data-zone]')?.dataset.zone;
      if (z !== 'near' && z !== 'in') return;
      o.disconnect();
      setTimeout(
        () => {
          window.dispatchEvent(new KeyboardEvent('keydown', { key }));
          setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { key })), 30);
        },
        z === 'near' ? 70 : 0,
      );
    });
    o.observe(el, { subtree: true, attributes: true, childList: true });
  }, key);

async function tap(page: Page, at: { x: number; y: number }) {
  const hand = await press(page, at);
  await hand.up();
}

test('bats in Baseball @phone', async ({ page, isMobile }) => {
  test.setTimeout(45_000);
  const errors = watchErrors(page);
  await page.goto('/play/baseball?mode=local');
  await begin(page);
  const diamond = (await field(page).boundingBox())!;
  expect(diamond.height).toBeGreaterThanOrEqual(diamond.width);
  const pads = (await button(page, 'Swing').boundingBox())!;
  expect(pads.y + pads.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await expect(frameOf(page).locator('[data-timer="Pitch clock"]')).toContainText(/\ds/);

  // Swinging far too early is a strike.
  await expect(ball(page)).toHaveAttribute('data-stage', 'pitch', { timeout: 10_000 });
  if (isMobile) await tap(page, await spot(page, 0.5, 0.3));
  else await page.keyboard.press('Space');
  await expect(count(page, 'strikes')).toHaveAttribute('data-n', '1');

  // A well timed bunt puts the ball in play.
  await watch(page);
  await pressAtPlate(page, 'e');
  await expect.poll(() => seen(page), { timeout: 10_000 }).toContain('live');
  await expect.poll(() => seen(page), { timeout: 20_000 }).toContain('stopped');
  expect(errors).toEqual([]);
});

test('plays Baseball beside permanent teammates', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/play/baseball');
  await expect(page.getByText('You and 4 computer teammates')).toBeVisible();
  await expect(page.getByText('5 computer opponents')).toBeVisible();
  const mates = page.getByRole('group', { name: 'Computer teammates' });
  await mates.getByRole('button', { name: /Keep permanent/ }).click();
  await expect(page.getByText(/You still bat and pitch/)).toBeVisible();
  await page.getByRole('button', { name: 'Start game' }).click();
  await begin(page);
  await expect(button(page, 'Swing')).toBeVisible();
  await watch(page);
  await pressAtPlate(page, 'e');
  await expect.poll(() => seen(page), { timeout: 10_000 }).toContain('live');
  await expect.poll(() => seen(page), { timeout: 20_000 }).toContain('stopped');
  expect(errors).toEqual([]);
});

test('pitches in Baseball online', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'baseball', {
    settings: { innings: '1' },
    start: true,
  });
  await expect(button(page, 'Swing')).toBeVisible();
  await expect(button(t.guest, 'Pitch')).toBeVisible();
  // Home plate is at the bottom for both sides.
  for (const p of [page, t.guest]) {
    const box = (await field(p).boundingBox())!;
    expect((await middle(zone(p).locator('rect').first())).y).toBeGreaterThan(
      box.y + box.height * 0.7,
    );
  }
  await expect(ball(t.guest)).toHaveAttribute('data-phase', 'play');
  const aim = frameOf(t.guest).locator('[data-aim]');
  await t.guest.keyboard.down('ArrowRight');
  await expect.poll(async () => Number(await aim.getAttribute('data-aim'))).toBeGreaterThan(0.3);
  await t.guest.keyboard.up('ArrowRight');
  await watch(page);
  await t.guest.keyboard.down('Space');
  await expect(frameOf(t.guest).locator('[data-meter]')).toBeAttached();
  await t.guest.waitForTimeout(400);
  await t.guest.keyboard.up('Space');
  await expect.poll(() => seen(page)).toContain('pitch');
  await expect(count(t.guest, 'strikes')).toHaveAttribute('data-n', '1');

  await expect(ball(t.guest)).toHaveAttribute('data-phase', 'play');
  await t.guest.keyboard.press('e');
  await expect.poll(() => seen(page), { timeout: 10_000 }).toContain('curve');
  await expect(count(page, 'outs')).toHaveAttribute('data-n', '1');
  await forfeit(t.guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  expect(errors).toEqual([]);
  await t.close();
});
