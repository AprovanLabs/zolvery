import {
  type BrowserContext,
  expect,
  type FrameLocator,
  type Locator,
  type Page,
  test,
} from '@playwright/test';
import { billingServer } from './billing-server';
import { signIn, unique } from './people';

test.describe('voice control in The Missing Marrow and Hide the Thorns', () => {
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
    await signIn(page.request, unique('vg'));
    // Stands in for the browser's speech recognition. Moves wait for a yes.
    await page.addInitScript(() => {
      const w = window as any;
      if (window === top) localStorage.setItem('zolvery.voice', '{"wait":0}');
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
  const open = async (slug: string): Promise<FrameLocator> => {
    await page.goto(`/play/${slug}?mode=local`);
    await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
    await page.locator('.topbar').getByRole('button', { name: 'Voice control' }).click();
    await page
      .getByRole('dialog', { name: 'Play by voice' })
      .getByRole('button', { name: 'Turn on' })
      .click();
    await expect(pill()).toHaveAttribute('data-kind', 'idle', { timeout: 15_000 });
    await expect(pill()).not.toHaveText(/Getting ready|Waiting/, { timeout: 15_000 });
    return page.frameLocator('iframe');
  };
  /** Says a move, checks what was understood, and confirms it. */
  const play = async (text: string, meant?: RegExp) => {
    await say(text);
    await expect(pill()).toHaveAttribute('data-kind', 'go');
    if (meant) await expect(pill()).toContainText(meant);
    await pill().getByRole('button', { name: 'Play' }).click();
    await expect(pill()).toHaveAttribute('data-kind', 'done');
  };

  /** Waits for a highlight over each of `things`. */
  const marked = async (...things: Locator[]) => {
    const marks = page.locator('.voice-mark');
    await expect(marks).toHaveCount(things.length);
    for (const thing of things)
      await expect
        .poll(async () => {
          const q = (await thing.boundingBox())!;
          for (const m of await marks.all()) {
            const b = await m.boundingBox();
            if (!b) continue;
            const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
            if (x > q.x && x < q.x + q.width && y > q.y && y < q.y + q.height) return true;
          }
          return false;
        })
        .toBe(true);
  };

  test('points out each step of a move in The Missing Marrow', async () => {
    const game = await open('the-missing-marrow');
    const card = async (group: string) => {
      const name = (await game
        .getByRole('group', { name: group })
        .locator('[data-can][data-state="open"]')
        .first()
        .getAttribute('data-card'))!;
      return { name, at: game.locator(`[data-card="${name}"]`) };
    };
    const stall = await card('Stalls around the green');
    const who = await card('Villagers');
    const rival = game.getByRole('group', { name: 'Ask a player' }).getByRole('button').last();
    const ask = (await rival.getAttribute('aria-label'))!;
    const pair = `${who.name} at ${stall.name}`;

    await say(`guess ${pair}`);
    await expect(pill()).toContainText(`Guess ${pair}`);
    await marked(game.getByRole('button', { name: 'Solve', exact: true }), stall.at, who.at);
    await say('cancel');
    await expect(page.locator('.voice-mark')).toHaveCount(0);

    await say(`${ask} about ${pair}`);
    await expect(pill()).toHaveAttribute('data-kind', 'go');
    await expect(pill()).toContainText(`${ask} about ${pair}`);
    await marked(stall.at, who.at, rival);
    await pill().getByRole('button', { name: 'Play' }).click();
    await expect(game.locator('.mm-mid')).toHaveAttribute('aria-label', /You ask/);
  });

  test('folds the paper in Hide the Thorns', async () => {
    const game = await open('hide-the-thorns');
    const cells = game.getByRole('group', { name: 'Paper' }).locator('[data-cell]');
    await expect(cells.first()).toBeVisible();
    const before = await cells.count();
    await play('fold the left column over', /Fold the left column over/);
    await expect.poll(() => cells.count()).toBeLessThan(before);
  });
});
