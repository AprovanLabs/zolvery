import { expect, type Page, test } from '@playwright/test';
import { tablePath } from 'zolvery/platform';
import { signIn, unique } from './people';
import {
  begin,
  field,
  forfeit,
  frameOf,
  middle,
  playing,
  press,
  seatLive,
  spot,
  watchErrors,
} from './realtime';

const puck = (page: Page) => frameOf(page).locator('[data-puck]');
const mine = (page: Page, seat = 0) => frameOf(page).locator(`[data-on="${seat}"]`);
const has = async (page: Page) => Number(await puck(page).getAttribute('data-has'));
const button = (page: Page, name: string | RegExp) => frameOf(page).getByRole('button', { name });

/** Remembers every kind of flight the puck makes, since each is brief. */
const watchFlights = (page: Page) =>
  puck(page).evaluate((el) => {
    const seen: string[] = [];
    (window as any).flights = seen;
    new MutationObserver(() => {
      const f = el.getAttribute('data-flight');
      if (f && seen.at(-1) !== f) seen.push(f);
    }).observe(el, { attributes: true, attributeFilter: ['data-flight'] });
  });
const flights = (page: Page) => puck(page).evaluate(() => (window as any).flights as string[]);

async function tap(page: Page, name: string) {
  const hand = await press(page, await middle(button(page, name)));
  await hand.up();
}

test('passes and shoots in Hockey @phone', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await page.goto('/play/hockey?mode=local');
  await begin(page);
  const rink = (await field(page).boundingBox())!;
  expect(rink.height > rink.width).toBe(isMobile);
  const pads = (await button(page, 'Shoot').boundingBox())!;
  expect(pads.y + pads.height).toBeLessThanOrEqual(page.viewportSize()!.height);

  await expect(puck(page)).toHaveAttribute('data-phase', 'play');
  await watchFlights(page);
  const before = await middle(mine(page));
  if (isMobile) {
    const from = await spot(page, 0.3, 0.8);
    const hand = await press(page, from);
    await hand.to({ x: from.x + 40, y: from.y });
    await expect.poll(async () => (await middle(mine(page))).x).toBeGreaterThan(before.x + 15);
    await hand.up();
    await tap(page, 'Pass');
  } else {
    await page.keyboard.down('ArrowDown');
    await expect.poll(async () => (await middle(mine(page))).y).toBeGreaterThan(before.y + 15);
    await page.keyboard.up('ArrowDown');
    await page.keyboard.press('e');
  }
  await expect.poll(() => flights(page)).toContain('pass');
  await expect(mine(page)).not.toHaveAttribute('data-skater', '0');
  await expect.poll(() => has(page)).toBeGreaterThan(0);
  if (isMobile) await tap(page, 'Shoot');
  else await page.keyboard.press('Space');
  await expect.poll(async () => (await flights(page)).join()).toMatch(/quick|shot/);
  await expect(button(page, 'Check')).toBeVisible();
  expect(errors).toEqual([]);
});

test('switches skaters in Hockey @phone', async ({ page, isMobile }) => {
  await page.goto('/play/hockey?mode=local');
  await begin(page);
  await expect(puck(page)).toHaveAttribute('data-phase', 'play');
  // Tapping a teammate picks them.
  const on = Number(await mine(page).getAttribute('data-skater'));
  const other = String((on + 1) % 3);
  const mate = frameOf(page).locator(`[data-skater="${other}"]`);
  const hand = await press(page, await middle(mate));
  await hand.up();
  await expect(mine(page)).toHaveAttribute('data-skater', other);
  await expect.poll(() => has(page)).toBe(Number(other));

  if (isMobile) await tap(page, 'Shoot');
  else await page.keyboard.press('Space');
  await expect(frameOf(page).locator('[data-next]')).toBeAttached();
  const was = await mine(page).getAttribute('data-skater');
  if (isMobile) await tap(page, 'Switch');
  else await page.keyboard.press('q');
  await expect(mine(page)).not.toHaveAttribute('data-skater', was!);
  const then = await mine(page).getAttribute('data-skater');
  await tap(page, 'Switch');
  await expect(mine(page)).not.toHaveAttribute('data-skater', then!);
});

test('keeps one skater beside permanent teammates in Hockey @phone', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/play/hockey');
  await expect(page.getByText('You and 2 computer teammates')).toBeVisible();
  await expect(page.getByText('3 computer opponents')).toBeVisible();
  const mates = page.getByRole('group', { name: 'Computer teammates' });
  await expect(mates.getByRole('button', { name: /Switch into them/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await mates.getByRole('button', { name: /Keep permanent/ }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await begin(page);
  await expect(puck(page)).toHaveAttribute('data-phase', 'play');
  await page.keyboard.press('e');
  await expect.poll(() => has(page)).not.toBe(0);
  await expect(button(page, /Call|Dash/)).toBeVisible();
  await page.keyboard.press('q');
  await expect(mine(page)).toHaveAttribute('data-skater', '0');
  expect(errors).toEqual([]);
});

test('plays Hockey with the mouse', async ({ page }) => {
  await page.goto('/play/hockey?mode=local');
  await begin(page);
  await expect(puck(page)).toHaveAttribute('data-phase', 'play');
  await watchFlights(page);
  const before = await middle(mine(page));
  await page.mouse.move(before.x, before.y - 80, { steps: 3 });
  await expect.poll(async () => (await middle(mine(page))).y).toBeLessThan(before.y - 20);
  const mate = await middle(frameOf(page).locator('[data-skater="2"]'));
  await page.mouse.click(mate.x, mate.y, { button: 'right' });
  await expect(mine(page)).toHaveAttribute('data-skater', '2');
  await expect.poll(() => has(page)).toBe(2);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await flights(page)).join()).toMatch(/quick|shot/);
});

test('plays Hockey online', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'hockey', {
    settings: { goal: '3' },
    start: true,
  });
  // Each player defends the left end.
  for (const [p, seat] of [
    [page, 0],
    [t.guest, 1],
  ] as const) {
    const own = await middle(frameOf(p).locator(`[data-goalie="${seat}"]`));
    const other = await middle(frameOf(p).locator(`[data-goalie="${1 - seat}"]`));
    expect(own.x).toBeLessThan(other.x);
  }
  await expect(puck(page)).toHaveAttribute('data-phase', 'play');
  await page.keyboard.press('e');
  await expect.poll(() => has(t.guest)).toBeGreaterThan(0);
  const was = await mine(t.guest, 1).getAttribute('data-skater');
  await t.guest.keyboard.press('q');
  await expect(mine(t.guest, 1)).not.toHaveAttribute('data-skater', was!);
  await forfeit(t.guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  expect(errors).toEqual([]);
  await t.close();
});

test('teams up with a friend in Hockey', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  const bo = unique('bo');
  await signIn(page.request, unique('ada'));
  await signIn(guest.request, bo);
  const r = await page.request.post('/api/tables', { data: { game: 'hockey' } });
  const { id } = await r.json();
  await page.goto(tablePath(id));
  await guest.goto(tablePath(id));
  await guest.getByRole('button', { name: 'Join table' }).click();
  const team = (p: Page, name: string) => p.getByRole('list', { name });
  await expect(team(page, 'Orange')).toContainText(bo);
  await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible();

  await guest.getByRole('button', { name: 'Switch to Blue' }).click();
  await expect(team(page, 'Blue')).toContainText(bo);
  await page.getByRole('button', { name: `Move ${bo} to Orange` }).click();
  await expect(team(guest, 'Orange')).toContainText('You');
  await page.getByRole('button', { name: `Move ${bo} to Blue` }).click();
  await expect(team(page, 'Blue')).toContainText('1 computer teammate');
  await expect(team(page, 'Orange')).toContainText('3 computer players');
  await page.getByRole('button', { name: /Keep permanent/ }).click();
  await expect(team(guest, 'Blue')).toContainText('Permanent teammate');
  await page.getByRole('button', { name: /Switch into them/ }).click();
  await expect(team(guest, 'Blue')).toContainText('You can switch into them');
  await page.getByRole('button', { name: 'Start game' }).click();

  await Promise.all([playing(page), playing(guest)]);
  await expect(mine(guest, 0)).toBeAttached();
  await expect(frameOf(page).locator('.z-seats')).toContainText(`You, ${bo}`);
  await expect(button(guest, 'Call')).toBeVisible();
  await guest.keyboard.press('e');
  await forfeit(page);
  await expect(guest.getByText('forfeited')).toBeVisible();
  expect(errors).toEqual([]);
  await other.close();
});
