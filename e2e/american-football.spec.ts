import { expect, type Page, test } from '@playwright/test';
import { choose, startGame } from './people';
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

const stage = (page: Page) => frameOf(page).locator('.fb-stage');
const man = (page: Page, i: number) => frameOf(page).locator(`[data-man="${i}"]`);
const num = async (page: Page, i: number, axis: 'x' | 'y') =>
  Number(await man(page, i).getAttribute(`data-${axis}`));
const plays = (page: Page) =>
  frameOf(page).getByRole('group', { name: 'Plays' }).getByRole('button');
const defense = (page: Page) =>
  frameOf(page).getByRole('group', { name: 'Defense' }).getByRole('button');
const phase = (page: Page, p: string) =>
  expect(stage(page)).toHaveAttribute('data-phase', p, { timeout: 15_000 });

/** Waits for the next call, or reports that the drive is over. */
async function nextCall(page: Page) {
  await expect
    .poll(async () => (await plays(page).count()) > 0 || (await defense(page).count()) > 0, {
      timeout: 25_000,
    })
    .toBe(true);
  return (await plays(page).count()) > 0;
}

test('runs and passes in American Football @phone', async ({ page, isMobile }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  await page.goto('/play/american-football?mode=local');
  await begin(page);
  const box = (await field(page).boundingBox())!;
  expect(box.height > box.width).toBe(isMobile);
  await expect(plays(page)).toHaveCount(4);
  const last = (await plays(page).nth(3).boundingBox())!;
  expect(last.x + last.width).toBeLessThanOrEqual(box.x + box.width);
  expect(last.y + last.height).toBeLessThanOrEqual(box.y + box.height);

  // A run, with a juke.
  await plays(page).first().click();
  await phase(page, 'live');
  await expect(stage(page)).toHaveAttribute('data-ball', '2');
  const from = await num(page, 1, 'x');
  await frameOf(page).getByRole('button', { name: 'Juke' }).click();
  await expect(frameOf(page).getByRole('button', { name: 'Juke used' })).toBeVisible();
  await expect.poll(() => num(page, 1, 'x')).toBeGreaterThan(from);
  await expect(frameOf(page).locator('.z-arena-call')).toBeVisible({ timeout: 20_000 });

  // A pass to a receiver pressed on the field.
  if (await nextCall(page)) {
    await plays(page).nth(1).click();
    await expect(frameOf(page).locator('[data-target]').first()).toBeVisible();
    const at = await middle(man(page, 2));
    if (isMobile) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
    await expect(frameOf(page).locator('[data-target]')).toHaveCount(0);
    await expect(stage(page)).not.toHaveAttribute('data-ball', '0');
  }
  expect(errors).toEqual([]);
});

test('calls plays by key and answers the computer drive', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await page.goto('/play/american-football');
  await choose(page, 'Drives each', '1');
  await startGame(page);
  await begin(page);
  await expect(plays(page)).toHaveCount(4);
  await page.keyboard.press('3');
  await expect(frameOf(page).locator('[data-target]').first()).toBeVisible();
  await page.keyboard.press('2');
  await expect(stage(page)).not.toHaveAttribute('data-ball', '0');

  // Holding the ball gives up sacks until the drive ends.
  while (await nextCall(page)) {
    await plays(page).nth(1).click();
    await expect(plays(page)).toHaveCount(0);
  }
  await defense(page).nth(1).click();
  await expect(frameOf(page).locator('[data-brief]')).toContainText('Blitz');
  await expect(frameOf(page).locator('[data-brief] strong[data-on]')).toBeVisible({
    timeout: 15_000,
  });
  expect(errors).toEqual([]);
});

test('plays American Football online', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  const t = await seatLive(page, browser, baseURL!, 'american-football', {
    settings: { drives: '1' },
    lag: 60,
  });
  await expect(plays(page).or(defense(page)).first()).toBeVisible();
  const [off, def] = (await plays(page).count()) ? [page, t.guest] : [t.guest, page];
  await defense(def).nth(2).click();
  await expect(defense(def).nth(2)).toHaveAttribute('aria-pressed', 'true');
  await expect(frameOf(off).getByText('Deep defense')).toBeVisible();
  await plays(off).nth(1).click();
  await phase(def, 'live');
  // The defender steers the safety toward the sideline.
  const safety = await num(def, 13, 'y');
  const hand = await press(def, await spot(def, 0.6, 0.2));
  await hand.to(await spot(def, 0.6, 0.1));
  await expect.poll(() => num(off, 13, 'y')).toBeLessThan(safety - 3);
  await hand.up();
  await expect(frameOf(def).locator('.z-arena-call')).toBeVisible({ timeout: 20_000 });
  await forfeit(t.guest);
  await expect(page.getByText('You won by forfeit')).toBeVisible();
  expect(errors).toEqual([]);
  await t.close();
});
