// The `test` every browser test uses. Players arrive knowing every game's rules,
// so the rules a newcomer sees don't stand in the way. Tests of that behavior
// opt out with `test.use({ newcomer: true })`.
import { type BrowserContext, test as base } from '@playwright/test';

export * from '@playwright/test';

let returning = true;

async function prepare(context: BrowserContext) {
  if (returning)
    await context.addInitScript(() => {
      try {
        // The list in apps/web/src/play/known.ts.
        if (window === window.top) localStorage.setItem('zolvery.known', '"all"');
      } catch {}
    });
  return context;
}

export const test = base.extend<{ newcomer: boolean; arriving: undefined }>({
  newcomer: [false, { option: true }],
  browser: [
    async ({ browser }, use) => {
      // Covers the default context and every one a test opens itself.
      const open = browser.newContext.bind(browser);
      browser.newContext = async (o) => prepare(await open(o));
      const page = browser.newPage.bind(browser);
      browser.newPage = async (o) => {
        const p = await page(o);
        await prepare(p.context());
        return p;
      };
      await use(browser);
    },
    { scope: 'worker' },
  ],
  arriving: [
    async ({ newcomer }, use) => {
      returning = !newcomer;
      await use(undefined);
      returning = true;
    },
    { auto: true },
  ],
});
