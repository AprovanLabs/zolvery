import { expect, type Page, test } from '@playwright/test';

import { setUpParty } from './party';

async function open(page: Page, pick?: Record<string, string>) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  if (pick) await setUpParty(page, 'above-your-eyes', { pick });
  else await page.goto('/play/above-your-eyes?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const card = game.locator('.a-card');
  const word = game.locator('.a-word');
  const button = (name: string | RegExp) => game.getByRole('button', { name });
  const start = async () => {
    await button('Start round').click();
    await expect(card).toHaveAttribute('data-tone', 'count');
    // Held still, so a brief answer stays up until the test moves on.
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 500));
    await page.clock.fastForward(3100);
    await expect(card).toHaveAttribute('data-tone', 'card');
  };
  /** Lets the answer to a card pass and returns the card it answered. */
  const answered = async (was: string, tone: 'good' | 'pass') => {
    await expect(card).toHaveAttribute('data-tone', tone);
    await page.clock.fastForward(700);
    await expect(card).toHaveAttribute('data-tone', 'card');
    await expect(word).not.toHaveText(was);
    return was;
  };
  const timeUp = async () => {
    await page.clock.fastForward(61_000);
    await expect(card).toHaveAttribute('data-tone', 'over');
    await page.clock.fastForward(1300);
    await page.clock.resume();
    await expect(game.locator('.a-recap')).toBeVisible();
  };
  return { game, card, word, button, start, answered, timeUp, errors };
}

test('plays two rounds of Above Your Eyes @phone', async ({ page }) => {
  const g = await open(page, { Scoring: 'players', Players: '2', 'Round length': '30' });
  await g.button(/^Animals/).click();
  await g.start();
  await expect(g.game.getByRole('timer')).toHaveText('0:30');
  await expect(g.game.getByRole('img', { name: 'Seconds left: 30 of 30' })).toBeVisible();
  const overflow = await g.game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const seen: string[] = [];
  for (const [name, tone] of [
    ['Correct', 'good'],
    ['Pass', 'pass'],
  ] as const) {
    const was = (await g.word.textContent())!;
    await g.button(name).click();
    seen.push(await g.answered(was, tone));
  }
  seen.push((await g.word.textContent())!);
  await g.timeUp();
  await expect(g.game.getByRole('heading', { name: '1 correct' })).toBeVisible();
  await g.button(`${seen[1]}: passed`).click();
  await expect(g.game.getByRole('heading', { name: '2 correct' })).toBeVisible();

  await g.button('Next: Player 2').click();
  await g.start();
  expect(seen).not.toContain(await g.word.textContent());
  await g.timeUp();
  await expect(g.game.getByText('No cards were answered.')).toBeVisible();
  await g.button('Other deck').click();
  await expect(g.button(/^Animals.*left/)).toBeVisible();
  await g.button('End game').click();
  await g.button('Tap again to end').click();
  await expect(page.getByText('Player 1 wins with 2 points')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('plays Above Your Eyes by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.button(/^Mix of everything/).click();
  await expect(g.button('Use tilt controls')).toHaveCount(0);
  await g.start();
  let was = (await g.word.textContent())!;
  await page.keyboard.press('ArrowRight');
  await g.answered(was, 'good');
  was = (await g.word.textContent())!;
  await page.keyboard.press('ArrowLeft');
  await g.answered(was, 'pass');
  await g.timeUp();
  await expect(g.game.getByRole('heading', { name: '1 correct' })).toBeVisible();
  expect(g.errors).toEqual([]);
});

async function sensor(page: Page) {
  // A sensor that stays silent until the player allows it, as on iOS.
  await page.addInitScript(() => {
    if (window !== window.top) return;
    let beta: number | null = null;
    let gamma = 0;
    const send = () => {
      if (beta === null) return;
      const e = new Event('fake-tilt');
      Object.assign(e, { beta, gamma });
      dispatchEvent(e);
    };
    const add = window.addEventListener.bind(window);
    const drop = window.removeEventListener.bind(window);
    window.addEventListener = ((type: string, l: any, o: any) => {
      if (type !== 'deviceorientation') return add(type, l, o);
      add('fake-tilt', l, o);
      setTimeout(send, 10);
    }) as typeof addEventListener;
    window.removeEventListener = ((type: string, l: any, o: any) =>
      drop(type === 'deviceorientation' ? 'fake-tilt' : type, l, o)) as typeof removeEventListener;
    const tip = (to: number, side = 0) => {
      beta = to;
      gamma = side;
      send();
    };
    (window as any).tip = tip;
    (window as any).DeviceOrientationEvent = {
      requestPermission: async () => {
        beta = 90;
        return 'granted';
      },
    };
  });
  return (to: number, side = 0) => page.evaluate(([b, c]) => (window as any).tip(b, c), [to, side]);
}

test('asks for tilt and plays Above Your Eyes by tipping @phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Only handheld devices tilt');
  const tip = await sensor(page);
  const g = await open(page);
  await g.button(/^Food/).click();
  await g.button('Use tilt controls').click();
  const dialog = page.getByRole('dialog', { name: 'Tilt controls' });
  await dialog.getByRole('button', { name: 'Allow tilt' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(g.button('Tilt and tap')).toBeVisible();
  await g.start();
  await expect
    .poll(async () => {
      await tip(90);
      await tip(160);
      return g.card.getAttribute('data-tone');
    })
    .toBe('good');
  await g.answered('', 'good');
  const was = (await g.word.textContent())!;
  await tip(90);
  await tip(20);
  await g.answered(was, 'pass');
  // Held sideways with the screen locked upright.
  await tip(0, -90);
  await page.clock.fastForward(800);
  await expect(g.game.locator('.a-play')).toHaveAttribute('data-turned', 'left');
  await g.timeUp();
  await expect(g.game.getByRole('heading', { name: '1 correct' })).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('fills a phone held sideways and plays by tipping @phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Only handheld devices turn');
  const tip = await sensor(page);
  await page.setViewportSize({ width: 844, height: 390 });
  const g = await open(page);
  await expect(g.game.locator('html')).toHaveAttribute('data-landscape');
  const bar = (await page.locator('.topbar').boundingBox())!;
  expect(bar.width).toBeLessThan(60);
  await page.getByRole('button', { name: 'Rules' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await g.button(/^Food/).click();
  await g.button('Use tilt controls').click();
  await page.getByRole('button', { name: 'Allow tilt' }).click();
  await expect(g.button('Tilt and tap')).toBeVisible();
  await expect(g.button('Start round')).toBeInViewport({ ratio: 1 });
  await g.start();
  const card = (await g.card.boundingBox())!;
  expect(card.height).toBeGreaterThan(350);
  expect(card.width).toBeGreaterThan(750);
  expect(card.y + card.height).toBeLessThanOrEqual(390);
  await expect(g.game.locator('.z-countdown .a-hint')).toBeVisible();

  // Held sideways, the screen facing down and then up.
  await expect
    .poll(async () => {
      await tip(0, -89);
      await tip(180, -20);
      return g.card.getAttribute('data-tone');
    })
    .toBe('good');
  await g.answered('', 'good');
  const was = (await g.word.textContent())!;
  await tip(0, -89);
  await tip(0, -20);
  await g.answered(was, 'pass');
  await page.clock.fastForward(800);
  await expect(g.game.locator('.a-play')).not.toHaveAttribute('data-turned');

  // Turning back keeps the round going.
  const now = (await g.word.textContent())!;
  await page.setViewportSize({ width: 390, height: 844 });
  await tip(90);
  await expect(g.game.locator('html')).not.toHaveAttribute('data-landscape');
  await expect(g.game.locator('.a-play')).not.toHaveAttribute('data-wide');
  await expect(g.word).toHaveText(now);
  await tip(160);
  await g.answered(now, 'good');
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(g.game.locator('.a-play')).toHaveAttribute('data-wide');
  await g.timeUp();
  await expect(g.game.getByRole('heading', { name: '2 correct' })).toBeVisible();
  await expect(g.button('Next round')).toBeInViewport();
  expect(g.errors).toEqual([]);
});
