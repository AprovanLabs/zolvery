// Sketches plays, throws, runs, and defends in American Football.
import { expect, type Page, test } from '@playwright/test';
import { tablePath } from 'zolvery/platform';
import { choose, signIn, startGame, unique } from './people';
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

const stage = (page: Page) => frameOf(page).locator('.fb-stage');
const man = (page: Page, i: number) => frameOf(page).locator(`[data-man="${i}"]`);
const num = async (page: Page, i: number, axis: 'x' | 'y') =>
  Number(await man(page, i).getAttribute(`data-${axis}`));
const styles = (page: Page, side: 'Offense' | 'Defense') =>
  frameOf(page).getByRole('group', { name: side }).getByRole('button');
const button = (page: Page, name: string | RegExp) => frameOf(page).getByRole('button', { name });
const phase = (page: Page, p: string) =>
  expect(stage(page)).toHaveAttribute('data-phase', p, { timeout: 20_000 });

/** Drags from player `i` through offsets given in yards across and up the field. */
async function sketch(page: Page, i: number, ...moves: [number, number][]) {
  const box = (await field(page).boundingBox())!;
  const u = box.width / 36;
  const { x, y } = await middle(man(page, i));
  const hand = await press(page, { x, y });
  for (const [dx, dy] of moves) await hand.to({ x: x + dx * u, y: y - dy * u });
  await hand.up();
}

async function tap(page: Page, i: number) {
  const { x, y } = await middle(man(page, i));
  const hand = await press(page, { x, y });
  await hand.up();
}

/** Waits for the next plan, and says whether this side has the ball. */
async function nextPlan(page: Page) {
  await expect(button(page, /^(Snap|Ready)/)).toBeVisible({ timeout: 25_000 });
  return (await stage(page).getAttribute('data-side')) === 'offense';
}

test('sketches, runs, and passes in American Football @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  await page.goto('/play/american-football?mode=local');
  await begin(page);
  const box = (await field(page).boundingBox())!;
  expect(box.height).toBeGreaterThan(box.width);
  await expect(styles(page, 'Offense')).toHaveCount(3);
  const dock = (await frameOf(page).locator('.fb-dock').boundingBox())!;
  const go = (await button(page, 'Snap').boundingBox())!;
  expect(go.y + go.height).toBeLessThanOrEqual(dock.y + dock.height);
  expect(go.x + go.width).toBeLessThanOrEqual(dock.x + dock.width);

  // Tapping a player takes control of them, and tapping again lets go.
  await tap(page, 2);
  await expect(frameOf(page).locator('[data-ctrl="2"]')).toBeVisible();
  await tap(page, 0);
  await expect(frameOf(page).locator('[data-ctrl="0"]')).toBeVisible();

  // A line from the passer is a run.
  await sketch(page, 0, [0, 4], [2, 10], [4, 16]);
  await expect(styles(page, 'Offense').first()).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Snap').click();
  await phase(page, 'live');
  await expect(stage(page)).toHaveAttribute('data-ball', '2');
  const from = await num(page, 1, 'x');
  await button(page, 'Juke').click();
  await expect(button(page, 'Juke used')).toBeVisible();
  await expect.poll(() => num(page, 1, 'x')).toBeGreaterThan(from);
  await expect(frameOf(page).locator('.z-arena-call')).toBeVisible({ timeout: 20_000 });

  if (await nextPlan(page)) {
    await button(page, 'Clear').click();
    await expect(button(page, 'Snap')).toBeDisabled();
    await sketch(page, 2, [0, 8], [0, 16], [6, 22]);
    await expect(styles(page, 'Offense').nth(2)).toHaveAttribute('aria-pressed', 'true');
    await button(page, 'Snap').click();
    await expect(frameOf(page).locator('[data-target]').first()).toBeVisible();
    const { x, y } = await middle(man(page, 2));
    const hand = await press(page, { x, y });
    await expect(frameOf(page).locator('[data-aim]')).toBeVisible();
    await page.waitForTimeout(450);
    await hand.up();
    await expect(stage(page)).not.toHaveAttribute('data-ball', '0');
  }
  expect(errors).toEqual([]);
});

test('plays by key and sketches a defense', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await page.goto('/play/american-football');
  await choose(page, 'Drives each', '1');
  await startGame(page);
  await begin(page);
  await expect(styles(page, 'Offense')).toHaveCount(3);
  await page.keyboard.press('2');
  await page.keyboard.press('Enter');
  await expect(frameOf(page).locator('[data-target]').first()).toBeVisible();
  await page.keyboard.down('2');
  await expect(frameOf(page).locator('[data-aim]')).toBeVisible();
  await page.keyboard.up('2');
  await expect(stage(page)).not.toHaveAttribute('data-ball', '0');

  // Holding the ball gives up sacks until the drive ends.
  while (await nextPlan(page)) {
    await page.keyboard.press('Enter');
    await expect(button(page, 'Snap')).toHaveCount(0);
  }
  await styles(page, 'Defense').nth(2).click();
  await expect(styles(page, 'Defense').nth(2)).toHaveAttribute('aria-pressed', 'true');
  // Drag the rover onto the passer for a blitz.
  const a = await middle(man(page, 6));
  const q = await middle(man(page, 0));
  const hand = await press(page, { x: a.x, y: a.y });
  await hand.to({ x: (a.x + q.x) / 2, y: (a.y + q.y) / 2 });
  await hand.to({ x: q.x, y: q.y + 10 });
  await hand.up();
  await expect(styles(page, 'Defense').first()).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Ready').click();
  await expect(frameOf(page).locator('[data-versus]')).toContainText('Blitz');
  await phase(page, 'live');
  await button(page, 'Dive').click();
  await expect(button(page, 'Dive used')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays American Football online', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'american-football', {
    settings: { drives: '1' },
    lag: 60,
    start: true,
  });
  const [off, def] = (await nextPlan(page)) ? [page, t.guest] : [t.guest, page];
  await styles(off, 'Offense').nth(2).click();
  await styles(def, 'Defense').nth(1).click();
  await button(off, /^Snap/).click();
  await expect(frameOf(off).getByText('Locked in')).toBeVisible();
  // Neither side sees the other's plan before the reveal.
  await expect(frameOf(def).locator('[data-route="2"]')).toHaveCount(0);
  await button(def, /^Ready/).click();
  await expect(frameOf(off).locator('[data-versus]')).toContainText('Deep beats Man');
  await expect(frameOf(def).locator('[data-versus]')).toContainText('Deep beats Man');
  await phase(def, 'live');
  const safety = await num(def, 9, 'y');
  const hand = await press(def, await spot(def, 0.2, 0.5));
  await hand.to(await spot(def, 0.05, 0.5));
  await expect.poll(() => num(off, 9, 'y')).toBeLessThan(safety - 3);
  await hand.up();
  await expect(frameOf(def).locator('.z-arena-call')).toBeVisible({ timeout: 20_000 });
  await forfeit(t.guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  expect(errors).toEqual([]);
  await t.close();
});

test('shares a side with a teammate in American Football', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  const theirs = watchErrors(guest);
  const bo = unique('bo');
  await signIn(page.request, unique('ada'));
  await signIn(guest.request, bo);
  const r = await page.request.post('/api/tables', {
    data: { game: 'american-football', settings: { drives: '1' } },
  });
  const { id } = await r.json();
  await page.goto(tablePath(id));
  await guest.goto(tablePath(id));
  await guest.getByRole('button', { name: 'Join table' }).click();
  await guest.getByRole('button', { name: 'Switch to Blue' }).click();
  await page.getByRole('button', { name: 'Start with 2 computer players' }).click();
  await Promise.all([playing(page), playing(guest)]);
  await expect(frameOf(page).locator('.z-seats')).toContainText(`You, ${bo}`);
  await expect(frameOf(page).locator('.z-seats > li')).toHaveCount(2);

  // The host calls the first play, and the teammate sketches for the wings.
  await expect(button(page, /^Snap/)).toBeVisible();
  await expect(button(guest, /^Ready/)).toBeVisible();
  await expect(frameOf(guest).locator('[data-mine]')).toHaveCount(2);
  await expect(frameOf(page).locator('[data-mate="2"]')).toBeVisible();
  await styles(page, 'Offense').nth(2).click();
  await expect(styles(guest, 'Offense').nth(2)).toHaveAttribute('aria-pressed', 'true');
  const route = (p: Page) => frameOf(p).locator('[data-route="2"] path').first().getAttribute('d');
  await expect.poll(async () => (await route(page)) === (await route(guest))).toBe(true);
  const before = await route(guest);
  await sketch(guest, 2, [0, 8], [0, 14], [5, 20]);
  await expect.poll(() => route(guest)).not.toBe(before);
  await expect.poll(() => route(page)).toBe(await route(guest));
  await button(guest, /^Ready/).click();
  await expect(frameOf(guest).getByText('Locked in')).toBeVisible();
  await button(page, /^Snap/).click();

  await phase(guest, 'live');
  await button(guest, /^Call/).click();
  await expect(frameOf(page).locator('[data-asks]')).toBeVisible();
  await page.keyboard.down('2');
  await page.waitForTimeout(450);
  await page.keyboard.up('2');
  await expect(stage(page)).not.toHaveAttribute('data-ball', '0');

  // The call passes to the teammate on the next down.
  await expect(button(guest, /^(Snap|Ready)/)).toBeVisible({ timeout: 25_000 });
  await expect(frameOf(guest).getByText('You call this play')).toBeVisible();
  await forfeit(page);
  await expect(guest.getByText('forfeited')).toBeVisible();
  expect([...errors, ...theirs]).toEqual([]);
  await other.close();
});
