// Helpers for game frames that load before their match.
import { expect, type Page } from '@playwright/test';

/** Notes when a frame greets the page. Call before opening one. */
export const hearGreetings = (page: Page) =>
  page.addInitScript(() => {
    if (window !== window.top) return;
    addEventListener('message', (e) => {
      if (e.data?.type === 'widget-ready') (window as any).greeted = true;
    });
  });

export const aheadOf = (page: Page) => page.locator('.game-frame[data-ahead]');

/** Waits until the frame loaded ahead is waiting, and marks it to know it again. */
export async function waiting(page: Page) {
  await page.waitForFunction(() => (window as any).greeted === true);
  const box = aheadOf(page);
  await expect(box).toHaveAttribute('aria-hidden', 'true');
  await expect(box).toBeHidden();
  await box.locator('iframe').evaluate((f) => {
    (f as any).early = true;
  });
}

/** Whether the frame shown is the one `waiting` marked. */
export const reused = (page: Page) =>
  page.locator('.game-frame iframe').evaluate((f) => (f as any).early === true);
