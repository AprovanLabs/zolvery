import { expect, type Page, test } from '@playwright/test';
import { openParty } from './party';

async function open(page: Page) {
  const party = await openParty(page, 'where-it-lands');
  const { game, button } = party;
  const heading = game.getByRole('heading');
  const track = game.locator('.w-track');
  const band = game.locator('.w-band[data-strong]');
  // Buttons ignore a second tap right after the screen changes.
  const press = async (name: string | RegExp) => {
    await expect(button(name)).toBeVisible();
    await page.clock.fastForward(400);
    await button(name).click();
  };
  const peek = async () => {
    await expect(button('Show the spot')).toBeVisible();
    await expect(band).toHaveCount(0);
    await party.peek('Show the spot');
    return Number(await track.getAttribute('aria-valuenow'));
  };
  const upright = async () => (await track.getAttribute('aria-orientation')) === 'vertical';
  const place = async (at: number) => {
    await expect(track).toHaveAttribute('data-live', 'true');
    const r = (await game.locator('.w-rail').boundingBox())!;
    const f = at / 100;
    if (await upright()) await page.mouse.click(r.x + r.width / 2, r.y + r.height * f);
    else await page.mouse.click(r.x + r.width * f, r.y + r.height / 2);
    await expect
      .poll(async () => Math.abs(Number(await track.getAttribute('aria-valuenow')) - at))
      .toBeLessThanOrEqual(2);
  };
  return { ...party, heading, track, band, press, peek, place, upright };
}

const away = (spot: number) => (spot > 50 ? 10 : 90);

test('plays a whole game of Where It Lands @phone', async ({ page, isMobile }) => {
  test.setTimeout(90_000);
  const g = await open(page);
  await g.fits();
  await g.button('Add names').click();
  await g.game.getByLabel('Name of Player 1').fill('Ana');
  await g.press('Start game');
  await expect(g.heading).toHaveText('Pass to Ana');
  await g.fits();
  const actions = g.game.locator('.z-party-actions');
  const top = (await actions.boundingBox())!.y;

  let spot = await g.peek();
  expect(await g.upright()).toBe(isMobile);
  await g.fits();
  const pair = await g.track.getAttribute('aria-label');
  await g.press('Swap pair');
  await expect(g.track).not.toHaveAttribute('aria-label', pair!);
  await expect(g.button('Swap pair')).toBeDisabled();
  await g.hideAndShow(g.band);
  await g.press('Hide spot');
  await expect(g.band).toHaveCount(0);
  await g.place(spot);
  expect(Math.abs((await actions.boundingBox())!.y - top)).toBeLessThan(2);
  await g.press('Lock in');
  await expect(g.heading).toHaveText('Dead on!');
  await expect(g.game.locator('.z-party-shared')).toHaveText('Score3');
  await g.press('Next turn');

  await expect(g.heading).toHaveText('Pass to Player 2');
  spot = await g.peek();
  await g.press('Hide spot');
  await g.place(away(spot));
  await g.press('Lock in');
  await expect(g.heading).toHaveText('Missed');
  await expect(g.band).toHaveCount(0);
  await g.press('Second clue');
  await expect(g.game.getByText('First try')).toBeVisible();
  await g.press('Look again');
  expect(await g.peek()).toBe(spot);
  await g.press('Hide spot');
  await expect(g.band).toHaveCount(0);
  await g.place(spot);
  await g.press('Lock in');
  await expect(g.game.getByText('+2 points')).toBeVisible();
  await g.press('Next turn');

  for (let i = 2; i < 8; i++) {
    spot = await g.peek();
    await g.press('Hide spot');
    await g.place(away(spot));
    await g.press('Lock in');
    await g.press('Reveal spot');
    await expect(g.band).toBeVisible();
    await g.press(i < 7 ? 'Next turn' : 'See final score');
  }
  await expect(page.getByText('5 of 24 points')).toBeVisible();
  await expect(g.game.locator('.z-score')).toHaveCount(9);
  expect(g.errors).toEqual([]);
});

test('moves the marker by dragging and by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.press('Start game');
  await g.peek();
  await g.press('Hide spot');
  await g.place(50);
  const r = (await g.game.locator('.w-rail').boundingBox())!;
  const y = r.y + r.height / 2;
  await page.mouse.move(r.x + r.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width * 0.6, y, { steps: 4 });
  await page.mouse.move(r.x + r.width * 0.7, y, { steps: 4 });
  await page.mouse.up();
  await expect(g.track).toHaveAttribute('aria-valuenow', '70');
  await page.keyboard.press('ArrowRight');
  await expect(g.track).toHaveAttribute('aria-valuenow', '72');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(g.track).toHaveAttribute('aria-valuenow', '62');
  await page.keyboard.press('End');
  await expect(g.track).toHaveAttribute('aria-valuenow', '100');
  await page.clock.fastForward(400);
  await page.keyboard.press('Enter');
  await expect(g.track).toHaveAttribute('aria-readonly', 'true');
  expect(g.errors).toEqual([]);
});

test('plays Where It Lands with the keyboard alone', async ({ page }) => {
  const g = await open(page);
  await g.button('Start game').focus();
  await page.keyboard.press('Enter');
  await expect(g.button('Show the spot')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(g.button('Hide spot')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(g.track).toHaveAttribute('data-live', 'true');
  await page.clock.fastForward(400);
  await page.keyboard.press('ArrowRight');
  await expect(g.track).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(g.track).toHaveAttribute('aria-readonly', 'true');
  expect(g.errors).toEqual([]);
});
