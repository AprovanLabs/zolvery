// Shared steps for browser tests of games built on the party kit.
import { expect, type Locator, type Page } from '@playwright/test';
import { choose, startGame } from './people';

export interface PartyChoices {
  /** Choices on the setup screen, by label. */
  pick?: Record<string, string>;
  /** Names of the first players. */
  names?: string[];
  /** Anything else to do on the setup screen. */
  more?: () => Promise<void>;
}

/** Makes choices on a party game's setup screen and starts it. */
export async function setUpParty(page: Page, slug: string, { pick, names, more }: PartyChoices) {
  await page.goto(`/play/${slug}`);
  const name = async () => {
    const add = page.getByRole('button', { name: 'Add names' });
    await page.locator('.options').waitFor();
    if (await add.count()) await add.click();
  };
  for (const [label, value] of Object.entries(pick ?? {})) {
    // Teams ask how many play only once they are named.
    if (label === 'Players') await name();
    await choose(page, label, value);
  }
  if (names) {
    await name();
    for (const [i, n] of names.entries()) await page.getByLabel(`Name of Player ${i + 1}`).fill(n);
  }
  await more?.();
  await startGame(page);
}

/**
 * Hides a secret with the shared Hide button and shows it again, checking
 * that nothing moves. `meanwhile` runs while it is hidden.
 */
export async function hideAndShow(game: Locator, secret: Locator, meanwhile?: () => Promise<void>) {
  const toggle = game.locator('.z-hide');
  const places = () =>
    game
      .locator('.z-hide, .z-covered, .z-party-actions, .z-turn-got')
      .evaluateAll((all) =>
        (all as HTMLElement[]).map((el) =>
          [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight].join(),
        ),
      );
  await expect(secret).toBeVisible();
  await toggle.scrollIntoViewIfNeeded();
  const before = await places();
  await toggle.click();
  await expect(secret).toBeHidden();
  await expect(game.locator('.z-cover')).toBeVisible();
  expect(await places()).toEqual(before);
  await meanwhile?.();
  await toggle.click();
  await expect(secret).toBeVisible();
  expect(await places()).toEqual(before);
}

/** Opens a party game with a clock the test controls. */
export async function openParty(page: Page, slug: string, choices?: PartyChoices) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  if (choices) await setUpParty(page, slug, choices);
  else await page.goto(`/play/${slug}?mode=local`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const card = game.locator('.z-turn-card');
  const word = game.locator('.z-turn .z-bigtext b');
  const button = (name: string | RegExp) => game.getByRole('button', { name });
  const fits = async () =>
    expect(
      await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  return {
    game,
    card,
    word,
    button,
    errors,
    fits,
    /** Opens the players or settings of the match under way. */
    async edit(title = 'Players') {
      await page.locator('.topbar').getByRole('button', { name: title, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: title });
      await expect(dialog).toBeVisible();
      return dialog;
    },
    /** Changes players or settings during the match and saves. */
    async regroup(change: (dialog: Locator) => Promise<unknown>, title = 'Players') {
      const dialog = await this.edit(title);
      await change(dialog);
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect(dialog).toHaveCount(0);
    },
    /** Opens a `Handoff`. */
    async peek(label = 'Show me') {
      await expect(button(label)).toBeVisible();
      await page.clock.fastForward(400);
      await button(label).click();
      await expect(game.locator('.z-handoff[data-open]')).toBeVisible();
    },
    hideAndShow: (secret: Locator, meanwhile?: () => Promise<void>) =>
      hideAndShow(game.locator('body'), secret, meanwhile),
    /** Runs out the get-ready count of a `TimedTurn` and holds the clock still. */
    async begin(ready = 3) {
      await expect(card).toHaveAttribute('data-tone', 'count');
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 500));
      await page.clock.fastForward(ready * 1000 + 100);
      await expect(card).toHaveAttribute('data-tone', 'card');
    },
    /** Answers the prompt showing and returns it. */
    async answer(label: string, tone: 'good' | 'pass' | 'foul' = 'good') {
      const was = (await word.textContent())!;
      await button(label).click();
      await expect(card).toHaveAttribute('data-tone', tone);
      await page.clock.fastForward(700);
      await expect(card).toHaveAttribute('data-tone', 'card');
      return was;
    },
    /** Runs out the clock and waits for the recap. */
    async timeUp(seconds = 120) {
      await page.clock.fastForward(seconds * 1000 + 1000);
      await expect(card).toHaveAttribute('data-tone', 'over');
      await page.clock.fastForward(1300);
      await page.clock.resume();
      await expect(game.locator('.z-recap')).toBeVisible();
    },
  };
}
