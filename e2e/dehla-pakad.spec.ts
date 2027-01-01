import {
  type Browser,
  expect,
  type FrameLocator,
  type Locator,
  type Page,
  test,
} from '@playwright/test';
import { choose, reconfigure, signIn, unique } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/dehla-pakad?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const hand = game.getByRole('group', { name: 'Your hand' });
  await expect(hand.getByRole('button')).toHaveCount(5);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, hand, errors, status: game.getByRole('status') };
}

// Cards overlap, so press the corner that shows.
const tap = (card: Locator) => card.click({ position: { x: 10, y: 30 } });
const playable = (game: FrameLocator) =>
  game.getByRole('group', { name: 'Your hand' }).locator('button:enabled');

test('plays a hand of Dehla Pakad @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, hand, errors, status } = await open(page);
  await expect(game.getByRole('list', { name: 'Team scores' }).getByRole('listitem')).toHaveCount(
    4,
  );
  await expect(status).toHaveText('Your lead. Your team needs 2 tens.');
  await expect(game.locator('.z-bar')).toContainText('No trump');
  const top = (await status.boundingBox())!.y;

  for (let played = 0; played < 13; played++) {
    await expect(playable(game).first()).toBeVisible({ timeout: 10_000 });
    if (played === 5) {
      await expect(hand.locator('.z-card')).toHaveCount(8);
      await expect(game.locator('.z-bar')).not.toContainText('No trump');
      expect(Math.abs((await status.boundingBox())!.y - top)).toBeLessThan(4);
    }
    await tap(playable(game).first());
    await expect(playable(game)).toHaveCount(0);
  }
  const recap = game.locator('.z-hand-recap');
  await expect(recap.getByRole('row')).toHaveCount(3, { timeout: 10_000 });
  await expect(status).toHaveText('2 hands to go.');
  await game.getByRole('button', { name: 'Deal hand 2' }).click();
  await expect(game.locator('.dp-pot')).toContainText('Hand 2 of 3');
  await expect(hand.locator('.z-card')).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('plays Dehla Pakad by keyboard', async ({ page }) => {
  const { game, hand, errors } = await open(page);
  await reconfigure(page, 'Length', '1');
  await expect(game.locator('.dp-pot')).toContainText('Trick 1 of 13');
  const cards = hand.getByRole('button');
  await cards.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(cards.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(game.locator('.dp-pot')).toContainText('1 trick in the pile', { timeout: 10_000 });
  await expect(game.locator('.dp-claim')).toContainText('Needs one more');
  expect(errors).toEqual([]);
});

/** Seats two people at an online table and fills it with computer players. */
async function online(page: Page, browser: Browser, baseURL: string) {
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, unique('ada'));
  await signIn(guest.request, unique('bo'));
  await page.goto('/play/dehla-pakad?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();
  await expect(page.getByRole('button', { name: /^Move bo-/ })).toBeVisible();
  await choose(page, 'Computer players', 'medium');
  await page.getByRole('button', { name: /^Start with/ }).click();
  for (const p of [page, guest]) await expect(p.locator('.game-frame[data-ready]')).toBeVisible();
  return {
    host: page.frameLocator('iframe'),
    away: guest.frameLocator('iframe'),
    close: () => other.close(),
  };
}

test('two people share an online Dehla Pakad table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await online(page, browser, baseURL!);
  for (const g of [host, away]) {
    await expect(g.getByRole('group', { name: 'Your hand' }).locator('.z-card')).toHaveCount(5);
    await expect(g.getByRole('list', { name: 'Team scores' })).toContainText('Partner');
  }
  for (let i = 0; i < 2; i++) {
    let who = host;
    await expect
      .poll(
        async () => {
          for (const g of [host, away])
            if (await playable(g).count()) {
              who = g;
              return true;
            }
          return false;
        },
        { timeout: 10_000 },
      )
      .toBe(true);
    await tap(playable(who).first());
    await expect(playable(who)).toHaveCount(0);
  }
  for (const g of [host, away])
    await expect(g.locator('.dp-pot')).toContainText('1 trick in the pile', { timeout: 10_000 });
  await close();
});
