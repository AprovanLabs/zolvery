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
const rod = (page: Page, side: number, rank: number) =>
  frameOf(page).locator(`[data-rod][data-side="${side}"][data-rank="${rank}"]`);
const keeper = (page: Page, side = 0) => middle(rod(page, side, 0).locator('[data-man]'));
const shift = async (page: Page, side = 0, rank = 0) =>
  Number(await rod(page, side, rank).getAttribute('data-shift'));

/** Remembers every kind of kick the ball takes, since each is brief. */
const watchFlights = (page: Page) =>
  ball(page).evaluate((el) => {
    const seen: string[] = [];
    (window as any).flights = seen;
    new MutationObserver(() => {
      const f = el.getAttribute('data-flow');
      if (f && seen.at(-1) !== f) seen.push(f);
    }).observe(el, { attributes: true, attributeFilter: ['data-flow'] });
  });
const flights = (page: Page) => ball(page).evaluate(() => (window as any).flights as string[]);

/** One quick stroke of a thumb, sent at once so a busy machine can't slow it. */
const flick = (page: Page, dx: number, dy: number) =>
  frameOf(page)
    .locator('.foos-grab')
    .evaluate(
      (el, [dx, dy]) => {
        const r = el.getBoundingClientRect();
        const send = (type: string, k: number) =>
          el.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              pointerId: 7,
              pointerType: 'touch',
              isPrimary: true,
              clientX: r.left + r.width / 2 + dx * k,
              clientY: r.top + r.height * 0.7 + dy * k,
            }),
          );
        send('pointerdown', 0);
        for (let i = 1; i <= 4; i++) send('pointermove', i / 4);
        send('pointerup', 1);
      },
      [dx, dy],
    );

async function open(page: Page) {
  await page.goto('/play/foosball?mode=local');
  await begin(page);
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  await expect(rod(page, 0, 1)).toHaveAttribute('data-ready', 'true');
  await watchFlights(page);
}

test('slides and passes in Foosball @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await open(page);
  const table = (await field(page).boundingBox())!;
  expect(table.height).toBeGreaterThan(table.width);
  const before = await keeper(page);
  expect(before.y).toBeGreaterThan((await keeper(page, 1)).y);
  const pads = (await frameOf(page).getByRole('button', { name: 'Kick' }).boundingBox())!;
  expect(pads.y + pads.height).toBeLessThanOrEqual(page.viewportSize()!.height);

  if (isMobile) {
    await flick(page, 0, 80);
    await expect.poll(() => flights(page)).toContain('pass');
    const from = await spot(page, 0.4, 0.8);
    const hand = await press(page, from);
    await hand.to({ x: from.x + 20, y: from.y });
    await hand.to({ x: from.x + 40, y: from.y });
    await expect.poll(async () => (await keeper(page)).x).toBeGreaterThan(before.x + 10);
    await hand.up();
    expect(await shift(page, 0, 3)).toBeGreaterThan(0);
  } else {
    await page.keyboard.press('e');
    await expect.poll(() => flights(page)).toContain('pass');
    await page.keyboard.down('ArrowRight');
    await expect.poll(async () => (await keeper(page)).x).toBeGreaterThan(before.x + 10);
    await page.keyboard.up('ArrowRight');
    expect(await shift(page, 0, 3)).toBeGreaterThan(0);
  }
  expect(errors).toEqual([]);
});

test('kicks in Foosball @phone', async ({ page, isMobile }) => {
  await open(page);
  if (isMobile) await flick(page, 25, -80);
  else await page.keyboard.press('Space');
  await expect.poll(() => flights(page)).toContain('shot');
  await expect(ball(page)).toHaveAttribute('data-kicks', '1');
  if (isMobile) {
    const at = await spot(page, 0.5, 0.7);
    // A tap while the feet come back is ignored, so tap until one counts.
    await expect
      .poll(async () => {
        const hand = await press(page, at);
        await hand.up();
        return Number(await ball(page).getAttribute('data-kicks'));
      })
      .toBeGreaterThan(1);
  }
});

test('plays Foosball with the mouse and the buttons', async ({ page }) => {
  await open(page);
  const before = await keeper(page);
  const mid = await spot(page, 0.5, 0.5);
  await page.mouse.click(mid.x, mid.y, { button: 'right' });
  await expect.poll(() => flights(page)).toContain('pass');
  const to = await spot(page, 0.3, 0.5);
  await page.mouse.move(to.x, to.y, { steps: 3 });
  await expect.poll(async () => (await keeper(page)).x).toBeLessThan(before.x - 10);

  await open(page);
  const at = await spot(page, 0.5, 0.5);
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => flights(page)).toContain('shot');

  await open(page);
  const hand = await press(page, await middle(frameOf(page).getByRole('button', { name: 'Pass' })));
  await hand.up();
  await expect.poll(() => flights(page)).toContain('pass');
});

test('plays Foosball online', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'foosball', { settings: { goal: '3' } });
  // Each player defends the near end.
  for (const [p, seat] of [
    [page, 0],
    [t.guest, 1],
  ] as const)
    expect((await keeper(p, seat)).y).toBeGreaterThan((await keeper(p, 1 - seat)).y);
  await expect(frameOf(t.guest).locator('[data-clock]')).toContainText('First to 3');
  await expect(ball(page)).toHaveAttribute('data-phase', 'play');
  await watchFlights(t.guest);
  await page.keyboard.press('e');
  await expect.poll(() => flights(t.guest)).toContain('pass');

  // Each player's right is the other's left.
  const before = await keeper(t.guest, 1);
  await t.guest.keyboard.down('ArrowRight');
  await expect.poll(async () => (await keeper(t.guest, 1)).x).toBeGreaterThan(before.x + 10);
  await t.guest.keyboard.up('ArrowRight');
  await expect.poll(() => shift(page, 1)).toBeLessThan(0);
  await forfeit(t.guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  expect(errors).toEqual([]);
  await t.close();
});
