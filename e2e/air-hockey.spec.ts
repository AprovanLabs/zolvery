import { expect, type Locator, type Page, test } from '@playwright/test';
import { choose, startGame } from './people';
import { begin, field, frameOf, middle, press, seatLive, watchErrors } from './realtime';

const mallet = (page: Page, seat: number) => frameOf(page).locator(`[data-mallet="${seat}"]`);
const puck = (page: Page) => frameOf(page).locator('[data-puck]');
const read = async (l: Locator, axis: 'x' | 'y') => Number(await l.getAttribute(`data-${axis}`));

/** Where a place on the table lies on screen. */
async function onScreen(page: Page, x: number, y: number) {
  const frame = (await page.locator('iframe').boundingBox())!;
  const p = await field(page).evaluate(
    (svg, [x, y]) => {
      const g = svg.querySelector('g') as SVGGElement;
      const q = new DOMPoint(x, y).matrixTransform(g.getScreenCTM()!);
      return { x: q.x, y: q.y };
    },
    [x, y],
  );
  return { x: frame.x + p.x, y: frame.y + p.y };
}

/**
 * Plays by itself: knocks every puck in `seat`'s half into its own goal, or
 * with `away` into the other one.
 */
const autoplay = (page: Page, seat: number, away = false) =>
  field(page).evaluate(
    (svg, [seat, away]) => {
      const g = svg.querySelector('g') as SVGGElement;
      const num = (el: Element, k: string) => Number(el.getAttribute(`data-${k}`));
      const flip = (x: number) => (seat ? 1000 - x : x);
      let x = 100;
      let y = 280;
      setInterval(() => {
        const p = document.querySelector('[data-puck]');
        const m = document.querySelector(`[data-mallet="${seat}"]`);
        if (!p || !m) return;
        const px = flip(num(p, 'x'));
        const py = num(p, 'y');
        x = flip(num(m, 'x'));
        y = num(m, 'y');
        let tx = 120;
        let ty = 60;
        if (px < 480 && m.getAttribute('data-phase') === 'play') {
          const gx = away ? 1000 : 0;
          const d = Math.hypot(gx - px, 280 - py) || 1;
          const ux = (gx - px) / d;
          const uy = (280 - py) / d;
          const back = -((x - px) * ux + (y - py) * uy);
          const side = Math.abs((x - px) * uy - (y - py) * ux);
          if (back > 30 && side < 14) {
            tx = px + ux * 100;
            ty = py + uy * 100;
          } else if (back < 30) {
            tx = px - ux * 20;
            ty = py + (py > 280 ? -110 : 110);
            if (Math.abs(y - py) > 90) tx = px - ux * 100;
          } else {
            tx = px - ux * 110;
            ty = py - uy * 110;
          }
        }
        const far = Math.hypot(tx - x, ty - y) || 1;
        const k = Math.min(1, 45 / far);
        const q = new DOMPoint(flip(x + (tx - x) * k), y + (ty - y) * k).matrixTransform(
          g.getScreenCTM()!,
        );
        svg.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            pointerType: 'mouse',
            clientX: q.x,
            clientY: q.y,
          }),
        );
      }, 45);
    },
    [seat, away] as const,
  );

test('drags the mallet in Air Hockey @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.goto('/play/air-hockey?mode=local');
  await begin(page);
  const box = (await field(page).boundingBox())!;
  expect(box.height > box.width).toBe(isMobile);
  const mine = await middle(mallet(page, 0));
  const theirs = await middle(mallet(page, 1));
  // Your own mallet is on the left, or below on a phone.
  if (isMobile) expect(mine.y).toBeGreaterThan(theirs.y);
  else expect(mine.x).toBeLessThan(theirs.x);

  const to = await onScreen(page, 220, 120);
  const hand = await press(page, { x: mine.x, y: mine.y });
  await hand.to(to);
  await expect
    .poll(async () => {
      const p = await middle(mallet(page, 0));
      return Math.hypot(p.x - to.x, p.y - to.y);
    })
    .toBeLessThan(8);
  // It stays in its own half.
  await hand.to(await onScreen(page, 800, 120));
  await expect.poll(() => read(mallet(page, 0), 'x')).toBeGreaterThan(450);
  expect(await read(mallet(page, 0), 'x')).toBeLessThan(500);
  await hand.up();

  if (!isMobile) {
    await page.keyboard.down('ArrowDown');
    await expect.poll(() => read(mallet(page, 0), 'y')).toBeGreaterThan(250);
    await page.keyboard.up('ArrowDown');
    await page.keyboard.down('ArrowLeft');
    await expect.poll(() => read(mallet(page, 0), 'x')).toBeLessThan(200);
    await page.keyboard.up('ArrowLeft');
    const before = await read(mallet(page, 0), 'x');
    await page.keyboard.press('Space');
    await expect.poll(() => read(mallet(page, 0), 'x')).toBeGreaterThan(before + 40);
  }
  expect(errors).toEqual([]);
});

test('finishes a short match of Air Hockey', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/play/air-hockey');
  await choose(page, 'First to', '3');
  await startGame(page);
  await begin(page);
  await autoplay(page, 0);
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible({
    timeout: 100_000,
  });
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(frameOf(page).getByRole('button', { name: 'Start' })).toBeVisible();
});

test('plays Air Hockey online', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'air-hockey', { settings: { goal: '3' } });
  const mine = await middle(mallet(t.guest, 1));
  expect(mine.x).toBeLessThan((await middle(mallet(t.guest, 0))).x);

  // Each player sees the other move.
  const a = await onScreen(page, 150, 100);
  await page.mouse.move(a.x, a.y);
  await expect.poll(() => read(mallet(t.guest, 0), 'y')).toBeLessThan(110);
  const b = await onScreen(t.guest, 850, 450);
  await t.guest.mouse.move(b.x, b.y);
  await expect.poll(() => read(mallet(page, 1), 'y')).toBeGreaterThan(440);

  // Nobody plays the puck, so a countdown runs and it changes sides.
  const side = (await read(puck(page), 'x')) < 500;
  await expect(frameOf(page).locator('[data-hold]')).toBeVisible({ timeout: 10_000 });
  await expect.poll(async () => (await read(puck(t.guest), 'x')) < 500).toBe(!side);

  await autoplay(page, 0, true);
  await autoplay(t.guest, 1);
  for (const p of [page, t.guest])
    await expect(p.getByRole('button', { name: 'Rematch' })).toBeVisible({ timeout: 80_000 });
  const end = (await t.table()).match.observation;
  expect(end.result.winners).toEqual([0]);
  expect(errors).toEqual([]);
  await t.close();
});
