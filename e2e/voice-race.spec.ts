import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { billingServer } from './billing-server';
import { signIn, unique } from './people';

test.describe('voice control in races', () => {
  let s: Awaited<ReturnType<typeof billingServer>>;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];
  test.beforeAll(async () => {
    s = await billingServer({ ZOLVERY_FLAGS: 'zolvery-voice', ZOLVERY_AI_FAKE: '1' });
  });
  test.afterAll(() => s?.close());
  test.beforeEach(async ({ browser }) => {
    context = await browser.newContext({ baseURL: s.url, serviceWorkers: 'block' });
    page = await context.newPage();
    errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signIn(page.request, unique('vr'));
    // Stands in for the browser's speech recognition.
    await page.addInitScript(() => {
      const w = window as any;
      w.SpeechRecognition = class {
        onresult: ((e: unknown) => void) | null = null;
        start() {
          const done: unknown[] = [];
          w.__say = (transcript: string) => {
            done.push(Object.assign([{ transcript }], { isFinal: true }));
            this.onresult?.({ results: done });
          };
          w.__mic = true;
        }
        abort() {
          w.__mic = false;
        }
      };
    });
  });
  test.afterEach(async () => {
    expect(errors).toEqual([]);
    await context.close();
  });

  const say = async (text: string) => {
    await page.waitForFunction(() => (window as any).__mic);
    await page.evaluate((t) => (window as any).__say(t), text);
  };
  const pill = () => page.locator('.voice-pill');
  const open = async (slug: string): Promise<void> => {
    await page.goto(`/play/${slug}?mode=local`);
    await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
    await page.locator('.topbar').getByRole('button', { name: 'Voice control' }).click();
    await page
      .getByRole('dialog', { name: 'Play by voice' })
      .getByRole('button', { name: 'Turn on' })
      .click();
    await expect(pill()).toHaveAttribute('data-kind', 'idle', { timeout: 15_000 });
    await expect(pill()).not.toHaveText(/Getting ready|Waiting/, { timeout: 15_000 });
  };

  /** Says something and returns what the model was asked. */
  const asked = async (text: string) => {
    const sent = page.waitForRequest('**/api/voice/decide');
    await say(text);
    return (await sent).postDataJSON() as { choices: string[]; situation: string };
  };
  const ready = async () => {
    await expect(pill()).toHaveAttribute('data-kind', 'idle', { timeout: 20_000 });
    await expect(pill()).not.toHaveText(/Getting ready|Waiting/, { timeout: 20_000 });
  };

  test('describes and points out Uckers moves', async () => {
    await open('uckers');
    const first = await asked('new piece into play');
    expect(first.choices).toHaveLength(1);
    expect(first.choices[0]).toMatch(/^Launch piece.*brings a new piece into play/);
    expect(first.situation).toContain('Board:');
    await expect(page.locator('.voice-mark').first()).toBeVisible();
    await expect(pill()).toHaveAttribute('data-kind', 'done', { timeout: 15_000 });

    // A six earns another roll, so a move along the track follows.
    await ready();
    const next = await asked('move forward');
    expect(next.situation).toContain('your piece');
    const steps = next.choices.flatMap((c) => {
      const m = /^Move .*square (\d+) to square (\d+)/.exec(c);
      return m ? [{ c, by: +m[2] - +m[1] }] : [];
    });
    expect(steps.length).toBeGreaterThan(0);
    if (new Set(steps.map((x) => x.by)).size > 1)
      for (const { c, by } of steps) expect(c).toContain(`moves ${by} forward`);
  });
});
