import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { layout, nameOf } from '../games/crossword/crossword';
import { locate } from '../games/word-search/search';
import { billingServer } from './billing-server';
import { CALLS, nativeApp } from './native-app';
import { choose, closePanel, fits, idOf, openPanel, signIn, unique } from './people';
import { openSheet } from './sheet';

test('offers no voice control while the flag is off', async ({ page }) => {
  await signIn(page.request, unique('vo'));
  await page.goto('/play/chess?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Voice control' })).toHaveCount(0);
  const panel = await openPanel(page);
  await expect(panel.getByText('Made by')).toBeVisible();
  await expect(panel.getByRole('group', { name: 'Voice control' })).toHaveCount(0);
  await page.goto('/play/chess');
  await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Voice control' })).toHaveCount(0);
});

test.describe('voice control', () => {
  let s: Awaited<ReturnType<typeof billingServer>>;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];
  let who: string;
  test.beforeAll(async () => {
    s = await billingServer({ ZOLVERY_FLAGS: 'zolvery-voice', ZOLVERY_AI_FAKE: '1' });
  });
  test.afterAll(() => s?.close());
  test.beforeEach(async ({ browser }, info) => {
    const { viewport, isMobile, hasTouch, userAgent } = info.project.use;
    context = await browser.newContext({
      baseURL: s.url,
      viewport,
      isMobile,
      hasTouch,
      userAgent,
      serviceWorkers: 'block',
    });
    page = await context.newPage();
    errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    who = unique('vo');
    await signIn(page.request, who);
  });
  test.afterEach(async () => {
    expect(errors).toEqual([]);
    await context.close();
  });

  /** Stands in for the browser's speech recognition. */
  const microphone = () =>
    page.addInitScript(() => {
      const w = window as any;
      w.SpeechRecognition = class {
        onresult: ((e: unknown) => void) | null = null;
        start() {
          const done: unknown[] = [];
          w.__say = (transcript: string, isFinal = true) => {
            const r = Object.assign([{ transcript }], { isFinal });
            if (isFinal) done.push(r);
            this.onresult?.({ results: isFinal ? done : [...done, r] });
          };
          w.__mic = true;
          w.__mics = (w.__mics ?? 0) + 1;
        }
        abort() {
          w.__mic = false;
        }
      };
    });
  const say = async (text: string, final = true) => {
    await page.waitForFunction(() => (window as any).__mic);
    await page.evaluate(([t, f]) => (window as any).__say(t, f), [text, final] as const);
  };
  const pill = () => page.locator('.voice-pill');
  const toggle = () => page.locator('.topbar').getByRole('button', { name: 'Voice control' });
  const open = async (path: string) => {
    await page.goto(path);
    await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  };
  const turnOn = async () => {
    await toggle().click();
    await page
      .getByRole('dialog', { name: 'Play by voice' })
      .getByRole('button', { name: 'Turn on' })
      .click();
    await expect(pill()).toBeVisible();
  };
  /** Whether the pill stays out of the space the game has. */
  const apart = () =>
    expect.poll(async () => {
      const f = (await page.locator('.play-stage').boundingBox())!;
      const p = (await pill().boundingBox())!;
      return f.y + f.height <= p.y + 1 || f.x + f.width <= p.x + 1;
    });
  const sq = (name: string) =>
    page.frameLocator('iframe').getByRole('button', { name: new RegExp(`^${name}(,|$)`) });

  test('plays chess by voice @phone', async () => {
    await microphone();
    await open('/play/chess?mode=local');
    await toggle().click();
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(pill()).toHaveCount(0);
    await turnOn();
    await expect(pill()).toHaveText('Listening');
    const frame = page.locator('.game-frame');
    // The board settles clear of the controls.
    await expect
      .poll(async () => {
        const f = (await frame.boundingBox())!;
        const d = (await page.locator('.voice-dock').boundingBox())!;
        return f.y + f.height <= d.y + 1 || f.x + f.width <= d.x + 1;
      })
      .toBe(true);
    const before = await frame.boundingBox();
    expect(await fits(page)).toBe(true);

    await say('move the', false);
    await expect(pill()).toHaveText(/move the/);
    expect(await frame.boundingBox()).toEqual(before);
    await say('jump smoothie');
    await expect(pill()).toContainText("That move isn't available");
    expect(await frame.boundingBox()).toEqual(before);

    await say('move my pawn to e4');
    await expect(pill()).toHaveAttribute('data-kind', 'go');
    expect(await frame.boundingBox()).toEqual(before);
    await say('cancel');
    await expect(pill()).toContainText('Cancelled');
    await expect(sq('e2')).toHaveAccessibleName('e2, white pawn');

    await say('knight');
    await expect(pill()).toContainText('Which one?');
    await apart().toBe(true);
    expect(await frame.boundingBox()).toEqual(before);
    expect(await fits(page)).toBe(true);
    await say('the first one');
    await expect(pill()).toHaveAttribute('data-kind', 'done');
    await expect.poll(() => frame.boundingBox()).toEqual(before);
    await expect(sq('e2')).toHaveAccessibleName('e2, white pawn');
    await expect(page.frameLocator('iframe').getByRole('status')).toHaveText(/Your turn/, {
      timeout: 15_000,
    });

    await openPanel(page);
    await choose(page, 'Before a move', '0');
    await closePanel(page);
    await say('move my pawn to e4');
    await pill().getByRole('button', { name: 'Play' }).click();
    await expect(sq('e4')).toHaveAccessibleName('e4, white pawn');

    await say('stop listening');
    await expect(pill()).toHaveText('Tap to talk');
    expect(await page.evaluate(() => (window as any).__mic)).toBe(false);
    await pill().getByRole('button').click();
    await expect(pill()).toHaveAttribute('data-kind', 'idle');

    // Consent is remembered.
    await toggle().click();
    await expect(pill()).toHaveCount(0);
    await toggle().click();
    await expect(pill()).toBeVisible();
  });

  test('plays a single guess after a longer countdown @phone', async () => {
    await microphone();
    let want = /e4/i;
    await page.route('**/api/voice/decide', (r) => {
      const { choices } = r.request().postDataJSON() as { choices: string[] };
      const i = choices.findIndex((c) => want.test(c));
      return r.fulfill({ json: { kind: 'ask', options: [i] } });
    });
    await open('/play/chess?mode=local');
    await turnOn();
    await expect(pill()).toHaveText('Listening');
    const arc = pill().locator('.voice-arc [data-run]');

    await say('something else entirely');
    await expect(pill()).toContainText('e4?');
    await expect(arc).toHaveAttribute('style', /3000ms/);
    await expect(page.locator('.voice-mark').first()).toBeVisible();
    await apart().toBe(true);
    expect(await fits(page)).toBe(true);
    await pill().getByRole('button', { name: 'Cancel' }).click();
    await expect(pill()).toContainText('Cancelled');
    await expect(sq('e2')).toHaveAccessibleName('e2, white pawn');

    await say('something else entirely');
    await expect(pill()).toContainText('e4?');
    await expect(sq('e4')).toHaveAccessibleName('e4, white pawn', { timeout: 8000 });
    await expect(page.frameLocator('iframe').getByRole('status')).toHaveText(/Your turn/, {
      timeout: 15_000,
    });

    want = /a3/i;
    await say('something else entirely');
    await expect(pill()).toContainText('a3?');
    await pill().getByRole('button', { name: 'Play' }).click();
    await expect(sq('a3')).toHaveAccessibleName('a3, white pawn', { timeout: 2000 });
  });

  test('lets background talk pass @phone', async () => {
    await microphone();
    let asked = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/api/voice/decide')) asked++;
    });
    const talk = async (text: string) => {
      const answered = page.waitForResponse('**/api/voice/decide');
      await say(text);
      await answered;
      await expect(pill()).not.toHaveAttribute('data-kind', 'hear');
    };
    await open('/play/chess?mode=local');
    await turnOn();
    await expect(pill()).toHaveText('Listening');

    await say('did you feed', false);
    await expect(pill()).toHaveAttribute('data-kind', 'hear');
    await talk('did you feed the dog yet');
    await expect(pill()).toHaveText('Listening');

    // A question and a waiting move outlast it.
    await say('knight');
    await expect(pill()).toContainText('Which one?');
    await talk('tell me the truth');
    await expect(pill()).toContainText('Which one?');
    await say('move my pawn to e4');
    await expect(pill()).toHaveAttribute('data-kind', 'go');
    await talk('is dinner ready');
    await expect(sq('e4')).toHaveAccessibleName('e4, white pawn');
    await expect(page.frameLocator('iframe').getByRole('status')).toHaveText(/Your turn/, {
      timeout: 15_000,
    });

    for (const line of ['did you feed the dog yet', 'tell me the truth', 'is dinner ready'])
      await talk(line);
    await talk('I never thought I would see you again');
    await expect(pill()).toContainText('Lots of background talk');
    await expect(pill()).toContainText('Tap to talk helps in a noisy room');
    expect(await fits(page)).toBe(true);
    await apart().toBe(true);
    await expect(pill()).toHaveText('Listening for moves', { timeout: 8000 });

    const before = asked;
    await say('did you feed', false);
    await say('did you feed the dog yet');
    await expect(pill()).toHaveText('Listening for moves');
    await say('move my pawn to d4');
    await expect(sq('d4')).toHaveAccessibleName('d4, white pawn');
    expect(asked).toBe(before + 1);
  });

  test('turns off from a hold on the pill @phone', async ({ hasTouch }) => {
    await microphone();
    await page.addInitScript(() => {
      if (window === top) localStorage.setItem('zolvery.voice', '{"wait":0}');
    });
    await open('/play/chess?mode=local');
    await turnOn();
    await expect(pill()).toHaveText('Listening');
    const off = pill().getByRole('button', { name: 'Turn off voice control' });
    const mic = () => page.evaluate(() => (window as any).__mic);
    const hold = async () => {
      await pill().hover();
      const b = (await pill().boundingBox())!;
      const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      const touch = hasTouch ? await context.newCDPSession(page) : null;
      if (touch)
        await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
      else {
        await page.mouse.move(at.x, at.y);
        await page.mouse.down();
      }
      await expect(off).toBeVisible();
      if (touch)
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else await page.mouse.up();
      // Letting go presses nothing in the menu.
      await page.waitForTimeout(300);
      await expect(off).toBeVisible();
    };

    await hold();
    expect(await mic()).toBe(false);
    expect(await fits(page)).toBe(true);
    await apart().toBe(true);
    await pill().getByRole('button', { name: 'Close' }).click();
    await expect(pill()).toHaveText('Listening');

    // A waiting move is dropped, and a tap elsewhere closes the menu.
    await say('move my pawn to e4');
    await expect(pill()).toHaveAttribute('data-kind', 'go');
    await pill().locator('.voice-text').click({ button: 'right' });
    await expect(off).toBeVisible();
    await page.locator('iframe').click({ position: { x: 5, y: 5 } });
    await expect(pill()).toHaveText('Listening');
    await expect(sq('e2')).toHaveAccessibleName('e2, white pawn');

    // A tap still pauses, and closing the menu leaves it paused.
    await pill().getByRole('button').click();
    await expect(pill()).toHaveText('Tap to talk');
    await pill().getByRole('button').focus();
    await page.keyboard.press('Shift+F10');
    await expect(off).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(pill()).toHaveText('Tap to talk');
    await expect(pill().getByRole('button')).toBeFocused();

    await hold();
    await off.click();
    await expect(pill()).toHaveCount(0);
    await expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    await expect
      .poll(async () => (await (await page.request.get('/api/voice')).json()).on)
      .toBe(false);
    await toggle().click();
    await expect(pill()).toBeVisible();
  });

  test('keeps the microphone open through a restart @phone', async () => {
    await microphone();
    await open('/play/chess?mode=local');
    await turnOn();
    await expect(pill()).toHaveText('Listening');
    const mics = () => page.evaluate(() => (window as any).__mics);
    expect(await mics()).toBe(1);
    await say('move my pawn to e4');
    await expect(sq('e4')).toHaveAccessibleName('e4, white pawn');
    await page.locator('.topbar').getByRole('button', { name: 'Restart' }).click();
    await expect(sq('e2')).toHaveAccessibleName('e2, white pawn');
    await expect(pill()).toHaveText('Listening');
    await say('move my pawn to d4');
    await expect(sq('d4')).toHaveAccessibleName('d4, white pawn');

    const panel = await openPanel(page);
    const replies = panel.getByRole('switch', { name: 'Spoken replies' });
    await replies.check();
    await replies.uncheck();
    await closePanel(page);
    expect(await mics()).toBe(1);

    await toggle().click();
    await expect(pill()).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__mic)).toBe(false);
  });

  test('points out moves on the board @phone', async () => {
    await microphone();
    await page.addInitScript(() => {
      if (window === top) localStorage.setItem('zolvery.voice', '{"wait":0}');
    });
    await open('/play/chess?mode=local');
    await turnOn();
    await expect(pill()).toHaveText('Listening');
    const marks = page.locator('.voice-mark');
    const box = async (l: Locator) => (await l.boundingBox())!;
    /** Whether a mark sits over a square. */
    const over = (mark: Locator, name: string) =>
      expect.poll(async () => {
        const [m, q] = [await box(mark), await box(sq(name))];
        const [x, y] = [m.x + m.width / 2, m.y + m.height / 2];
        return x > q.x && x < q.x + q.width && y > q.y && y < q.y + q.height;
      });
    const clear = () =>
      expect.poll(async () => {
        const p = await box(pill());
        for (const m of await marks.all()) {
          const b = await box(m);
          if (
            b.x < p.x + p.width &&
            p.x < b.x + b.width &&
            b.y < p.y + p.height &&
            p.y < b.y + b.height
          )
            return false;
        }
        return true;
      });

    await say('move my pawn to e4');
    await expect(marks).toHaveCount(2);
    await over(marks.first(), 'e2').toBe(true);
    await over(page.locator('.voice-mark[data-to]'), 'e4').toBe(true);
    await expect(page.locator('.voice-arrow')).toBeAttached();
    await say('cancel');
    await expect(page.locator('.voice-marks')).toHaveCount(0);

    await say('knight');
    await expect(pill()).toContainText('Which one?');
    const options = await pill().locator('.voice-opt').count();
    await expect(page.locator('.voice-num')).toHaveCount(options);
    await clear().toBe(true);
    await say('the first one');
    await expect(pill()).toHaveAttribute('data-kind', 'done');
    await expect(marks).toHaveCount(0);
    await expect(page.frameLocator('iframe').getByRole('status')).toHaveText(/Your turn/, {
      timeout: 15_000,
    });

    // A small phone fits the board above the pill.
    await page.setViewportSize({ width: 375, height: 667 });
    await page.waitForTimeout(600);
    await say('knight');
    await expect(page.locator('.voice-num').first()).toBeVisible();
    await apart().toBe(true);
    await clear().toBe(true);
    await say('cancel');
    await expect(marks).toHaveCount(0);

    // A window too short for the board scrolls the target into view.
    await page.setViewportSize({ width: 375, height: 400 });
    await page.waitForTimeout(600);
    await say('move my pawn to e4');
    await expect(marks).toHaveCount(2);
    await over(marks.first(), 'e2').toBe(true);
    await clear().toBe(true);
    await apart().toBe(true);
    await expect(page.locator('.voice-mark[data-to]')).toBeInViewport();
    await say('yes');
    await expect(sq('e4')).toHaveAccessibleName('e4, white pawn');
  });

  test('labels the board while voice is on @phone', async () => {
    await microphone();
    await page.addInitScript(() => {
      if (window === top) localStorage.setItem('zolvery.voice', '{"wait":0}');
    });
    await page.route('**/api/voice/decide', (r) => {
      const { choices } = r.request().postDataJSON() as { choices: string[] };
      // One move for each of three pieces.
      const from = choices.map((c) => /[a-h]\d/i.exec(c)?.[0]);
      const options = choices.flatMap((_, i) => (from.indexOf(from[i]) === i ? [i] : []));
      return r.fulfill({ json: { kind: 'ask', options: options.slice(0, 3) } });
    });
    await open('/play/checkers?mode=local');
    const labels = page.locator('.voice-coord');
    await expect(labels).toHaveCount(0);
    await turnOn();
    await expect(pill()).toHaveText('Listening');
    await expect(labels).toHaveCount(16);
    const box = async (l: Locator) => (await l.boundingBox())!;
    const cell = page.frameLocator('iframe').locator('[aria-label^="c3"]');
    const label = (t: string) => labels.filter({ hasText: new RegExp(`^${t}$`) });
    /** Whether the labels line up with their squares and stay on screen. */
    const aligned = () =>
      expect.poll(async () => {
        const [c, n, q] = [await box(label('c')), await box(label('3')), await box(cell)];
        return (
          Math.abs(c.x + c.width / 2 - (q.x + q.width / 2)) < 3 &&
          Math.abs(n.y + n.height / 2 - (q.y + q.height / 2)) < 3 &&
          n.x >= 0
        );
      });
    await aligned().toBe(true);
    await page.waitForTimeout(600);
    const before = await box(page.locator('iframe'));

    // Numbers alone can't show where each piece goes, so the words stay.
    await say('something else entirely');
    await expect(pill()).toContainText('Which one?');
    await expect(page.locator('.voice-num')).toHaveCount(3);
    await expect(pill().locator('.voice-opt').first()).toContainText(/[a-h]\d/i);
    await aligned().toBe(true);
    await say('cancel');
    await expect(page.locator('.voice-marks')).toHaveCount(0);
    await expect.poll(() => box(page.locator('iframe'))).toEqual(before);

    await say('something else entirely');
    await expect(pill()).toContainText('Which one?');
    await say('the first one');
    await expect(pill()).toHaveAttribute('data-kind', 'done');
    await expect(page.frameLocator('iframe').getByRole('status')).toHaveText(
      /Your turn|must jump/,
      {
        timeout: 15_000,
      },
    );
    await expect(labels).toHaveCount(16);
    await aligned().toBe(true);

    await page.setViewportSize({ width: 375, height: 667 });
    await page.waitForTimeout(600);
    await aligned().toBe(true);
    await say('stop listening');
    await expect(pill()).toHaveText('Tap to talk');
    await expect(labels).toHaveCount(16);
    await toggle().click();
    await expect(labels).toHaveCount(0);
    await expect(page.locator('.game-frame[data-coords]')).toHaveCount(0);
  });

  test('keeps the pill below the game on a small phone @phone', async () => {
    await microphone();
    await page.setViewportSize({ width: 375, height: 667 });
    await open('/play/tic-tac-toe?mode=local');
    await turnOn();
    await expect(pill()).toHaveText('Listening');
    await apart().toBe(true);
    await page.waitForTimeout(600);
    const before = await page.locator('iframe').boundingBox();
    await say('what can I say');
    await expect(pill().locator('.voice-list')).toBeVisible();
    await apart().toBe(true);
    expect(await page.locator('iframe').boundingBox()).toEqual(before);
    await expect
      .poll(async () => {
        const f = (await page.locator('iframe').boundingBox())!;
        const p = (await pill().boundingBox())!;
        return f.y + f.height <= p.y + 1;
      })
      .toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
      true,
    );
  });

  test('shows picks as small cards below the game @phone', async () => {
    await microphone();
    await page.route('**/api/voice/decide', (r) => {
      const { choices } = r.request().postDataJSON() as { choices: string[] };
      return r.fulfill({
        json: { kind: 'go', pick: choices.findIndex((c) => c.startsWith('Play cards as')) },
      });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await open('/play/i-doubt-it?mode=local');
    await turnOn();
    await expect(pill()).toHaveText('Listening', { timeout: 15_000 });
    await page.waitForTimeout(600);
    const before = await page.locator('iframe').boundingBox();
    await say('something else entirely');
    const list = pill().locator('.voice-list');
    await expect(list).toBeVisible();
    expect(await list.locator('[data-look="card"]').count()).toBeGreaterThan(5);
    expect(await page.locator('iframe').boundingBox()).toEqual(before);
    for (const [width, height] of [
      [390, 844],
      [375, 667],
    ]) {
      await page.setViewportSize({ width, height });
      await apart().toBe(true);
      await expect
        .poll(async () => {
          const f = (await page.locator('iframe').boundingBox())!;
          const p = (await pill().boundingBox())!;
          return f.y + f.height <= p.y + 1;
        })
        .toBe(true);
      await expect
        .poll(() =>
          list.evaluate((l) => {
            const box = l.closest('.voice-pill')!.getBoundingClientRect();
            const cards = [...l.children].map((c) => c.getBoundingClientRect());
            return (
              Math.max(...cards.map((c) => c.top)) - Math.min(...cards.map((c) => c.top)) < 8 &&
              cards.every((c) => c.right <= box.right + 1 && c.bottom <= box.bottom + 1)
            );
          }),
        )
        .toBe(true);
      expect(await fits(page)).toBe(true);
    }
  });

  test('points out picks too long for the pill on the board @phone', async () => {
    await microphone();
    await page.route('**/api/voice/decide', (r) => {
      const { choices } = r.request().postDataJSON() as { choices: string[] };
      return r.fulfill({
        json: { kind: 'go', pick: choices.findIndex((c) => c.startsWith('Pick the two')) },
      });
    });
    await page.setViewportSize({ width: 375, height: 667 });
    await open('/play/either-side?mode=daily');
    await turnOn();
    await expect(pill()).toHaveText('Listening', { timeout: 15_000 });
    await page.waitForTimeout(600);
    const before = await page.locator('iframe').boundingBox();
    await say('something else entirely');
    await expect(pill()).toContainText('Choose 2');
    // A day with very short answers fits them on one row.
    await expect(
      page.locator('.voice-mark[data-soft], .voice-list[data-form="row"]').first(),
    ).toBeVisible();
    expect(await page.locator('iframe').boundingBox()).toEqual(before);
    await apart().toBe(true);
    await say('cancel');
    await expect(page.locator('.voice-mark')).toHaveCount(0);
  });

  test('takes typed commands in a match the server runs', async () => {
    await page.addInitScript(() => {
      Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined });
    });
    await open('/play/bulls-and-cows?mode=daily');
    await turnOn();
    await expect(pill()).toHaveText('Say 4 digits');
    const sent = page.waitForResponse((r) => /\/api\/matches\/.+\/moves/.test(r.url()));
    await page.getByLabel('Command').fill('guess 0 1 2 3');
    await page.getByRole('button', { name: 'Send' }).click();
    await page.getByLabel('Command').fill('yes');
    await page.getByLabel('Command').press('Enter');
    expect((await sent).ok()).toBe(true);
    await expect(
      page.frameLocator('iframe').getByRole('list', { name: 'Guesses' }).getByRole('listitem'),
    ).toHaveCount(1);
  });

  test('asks before a hint in a daily puzzle @phone', async () => {
    await microphone();
    await open('/play/wider-tower?mode=daily');
    await turnOn();
    await expect(pill()).toHaveText('Listening');
    await page.setViewportSize({ width: 375, height: 667 });
    await page.waitForTimeout(600);
    const before = await page.locator('iframe').boundingBox();
    await say('play a hint move');
    await expect(pill()).toContainText("A hint takes this solve off today's leaderboard");
    expect(await page.locator('iframe').boundingBox()).toEqual(before);
    // The whole reason shows.
    expect(
      await pill()
        .locator('.voice-text')
        .evaluate((t) =>
          [t, ...t.children].every(
            (e) => e.scrollHeight <= e.clientHeight + 2 || getComputedStyle(e).display === 'inline',
          ),
        ),
    ).toBe(true);
    expect(await fits(page)).toBe(true);
    await apart().toBe(true);
    await say('cancel');
    await expect(pill()).toContainText('Cancelled');
    // A guess at it waits for a yes too.
    await page.route('**/api/voice/decide', (r) => {
      const { choices } = r.request().postDataJSON() as { choices: string[] };
      return r.fulfill({
        json: { kind: 'ask', options: [choices.findIndex((c) => /hint/i.test(c))] },
      });
    });
    await say('something else entirely');
    await expect(pill()).toContainText("A hint takes this solve off today's leaderboard");
    await expect(pill().locator('.voice-arc [data-run]')).toHaveCount(0);
    const sent = page.waitForResponse((r) => /\/api\/matches\/.+\/moves/.test(r.url()));
    await pill().getByRole('button', { name: 'Play' }).click();
    expect((await sent).ok()).toBe(true);
  });

  test('undoes and checks a daily puzzle', async () => {
    await microphone();
    const { cells, button } = await openSheet(page, 'star-battle', 'Star Battle grid', 'daily');
    await turnOn();
    await expect(pill()).toHaveText('Listening');
    await say('cross out row 1, column 1');
    await expect(cells.nth(0)).toHaveAccessibleName(/crossed out/);
    await say('cross out row 1, column 2');
    await expect(cells.nth(1)).toHaveAccessibleName(/crossed out/);
    await say('undo');
    await expect(cells.nth(1)).toHaveAccessibleName(/empty/);
    await expect(cells.nth(0)).toHaveAccessibleName(/crossed out/);
    await say('cross out row 1, column 2');
    await expect(cells.nth(1)).toHaveAccessibleName(/crossed out/);
    await say('clear');
    await expect(pill()).toContainText('Clears everything you entered');
    await say('cancel');
    await expect(pill()).toContainText('Cancelled');
    await say('check');
    await expect(pill()).toContainText("A check takes this solve off today's leaderboard");
    await pill().getByRole('button', { name: 'Play' }).click();
    await expect(pill()).toContainText(/No mistakes so far|marks? (is|are) wrong/);
    await expect(button('Check')).toBeEnabled();
  });

  test('shares a lineup with the board @phone', async () => {
    await microphone();
    await open('/play/spare-lance?mode=local');
    const game = page.frameLocator('iframe');
    const cards = game.locator('.l-plan button');
    const planned = () =>
      cards.evaluateAll((all) =>
        all.map((b) => Number.parseInt(b.getAttribute('aria-label')!, 10)),
      );
    const swapped = (l: number[], i: number, j: number) => {
      const out = l.slice();
      [out[i], out[j]] = [out[j], out[i]];
      return out;
    };
    await expect(cards).toHaveCount(10);
    const first = await planned();
    // A change made by hand before voice is on carries over.
    await cards.nth(0).click();
    await cards.nth(9).click();
    const byHand = swapped(first, 0, 9);
    await expect.poll(planned).toEqual(byHand);
    await turnOn();
    await expect(pill()).toHaveText('Listening');

    await say(`swap ${byHand[1]} and ${byHand[9]}`);
    const spoken = swapped(byHand, 1, 9);
    await expect.poll(planned).toEqual(spoken);

    await cards.nth(2).click();
    await cards.nth(9).click();
    const mixed = swapped(spoken, 2, 9);
    await expect.poll(planned).toEqual(mixed);
    await page.waitForTimeout(300);
    await say(`swap ${mixed[0]} and ${mixed[9]}`);
    const last = swapped(mixed, 0, 9);
    await expect.poll(planned).toEqual(last);

    await say('start with this lineup');
    await expect(game.getByRole('status')).toHaveText('Play a card.', { timeout: 15_000 });
    const hand = game.getByRole('group', { name: 'Your hand' });
    for (const n of last.slice(0, 3))
      await expect(hand.getByRole('button', { name: new RegExp(`^${n}(,|$)`) })).toBeVisible();
  });

  test('shares the chosen crossword clue with the board', async () => {
    await microphone();
    await open('/play/crossword?mode=local');
    const game = page.frameLocator('iframe');
    const clue = game.locator('.c-clue');
    const cells = game.getByRole('group', { name: 'Crossword grid' }).locator('[data-cell]');
    await expect(cells).toHaveCount(25);
    const shape = await cells.evaluateAll((all) =>
      all.map((c) => (c.getAttribute('aria-label') === 'Block' ? '#' : '.')).join(''),
    );
    const { entries } = layout(shape, 5, 5);
    const on = (k: number) => expect(clue).toContainText(nameOf(entries[k]));
    const filled = (k: number) =>
      Promise.all(entries[k].cells.map((i) => cells.nth(i).textContent())).then((l) =>
        l.join('').replace(/[^A-Z]/g, ''),
      );
    const word = (k: number, c: string) => c.repeat(entries[k].cells.length);
    await on(0);
    await turnOn();

    await say('previous clue');
    await on(entries.length - 1);
    await say('next clue');
    await on(0);
    await say('next clue');
    await on(1);
    await expect(pill()).toContainText(nameOf(entries[1]));
    await say(`answer ${word(1, 'q')}`);
    await expect.poll(() => filled(1)).toBe(word(1, 'Q'));
    await on(2);

    // A clue chosen by hand is the one voice answers.
    await game.locator('.c-lists button').last().click();
    const last = entries.length - 1;
    await on(last);
    await page.waitForTimeout(300);
    await say(`answer ${word(last, 'x')}`);
    await expect.poll(() => filled(last)).toBe(word(last, 'X'));
    await on(0);

    // Typing a whole word by hand leaves the cursor where typing put it.
    await game.getByRole('button', { name: 'Next clue', exact: true }).click();
    await on(1);
    await game.getByRole('button', { name: 'Next clue', exact: true }).click();
    await on(2);
    const row = entries[2].cells;
    const end = row[row.length - 1];
    const gaps = row.length - (await filled(2)).length;
    const stays = /[A-Z]/.test((await cells.nth(end).textContent())!);
    await cells.nth(row[0]).focus();
    await page.keyboard.type('z'.repeat(gaps));
    await expect.poll(async () => (await filled(2)).length).toBe(row.length);
    const then = stays ? 2 : 3;
    await on(then);
    await page.waitForTimeout(300);
    await on(then);
    await say(`answer ${word(then, 'j')}`);
    await expect.poll(() => filled(then)).toBe(word(then, 'J'));
  });

  test('tells a hint and marks it on the board', async () => {
    await microphone();
    await open('/play/three-peaks?mode=local');
    const game = page.frameLocator('iframe');
    await turnOn();
    await expect(pill()).toHaveText('Listening');
    await say('hint');
    await expect(pill()).toContainText(/Try (the|drawing)/);
    await expect(game.locator('[data-hint]')).toHaveCount(1);
    await say('draw from the stock');
    await expect(game.locator('[data-hint]')).toHaveCount(0);
  });

  test('names the word found in Word Search', async () => {
    await microphone();
    await open('/play/word-search?mode=local');
    const game = page.frameLocator('iframe');
    const cells = game.getByRole('group', { name: 'Word search grid' }).locator('[data-cell]');
    await expect(cells).toHaveCount(100);
    const letters = (await cells.allTextContents()).join('').toLowerCase();
    const word = (await game
      .getByRole('list', { name: 'Words' })
      .locator('li')
      .first()
      .textContent())!;
    const [a, b] = locate(letters, 10, word.toLowerCase())[0];
    const cell = (c: number) =>
      `choose ${letters[c]}, row ${Math.floor(c / 10) + 1}, column ${(c % 10) + 1}`;
    await turnOn();
    await expect(pill()).toHaveText('Listening');
    await say('pick both ends of a word');
    await expect(pill()).toContainText('Choose 2');
    await say(cell(b));
    await expect(pill()).toContainText('Chose');
    await say(cell(a));
    await expect(game.getByRole('status')).toHaveText('1 of 8 found');
    await expect(pill()).toContainText(`Found ${word}`);
  });

  test('listens through a native app that can', async () => {
    const app = await nativeApp(page, s.url, 'app', [...CALLS, 'listen']);
    await open('/play/chess?mode=local');
    await turnOn();
    await app.find('listen', (a) => a.on);
    await app.tell('heard', { text: 'move my pawn to e4', final: true });
    await expect(sq('e4')).toHaveAccessibleName('e4, white pawn');
    await toggle().click();
    await app.find('listen', (a) => !a.on);
  });

  test('falls back to typing in a native app that cannot listen', async () => {
    await nativeApp(page, s.url, 'app');
    await open('/play/chess?mode=local');
    await toggle().click();
    await expect(page.getByText("This version of the app can't listen yet.")).toBeVisible();
    await page.getByRole('button', { name: 'Turn on' }).click();
    await expect(page.getByLabel('Command')).toBeVisible();
  });

  const row = (on: Page | Locator = page) => on.getByRole('group', { name: 'Voice control' });
  const mode = (name: 'Touch' | 'Voice', on?: Page | Locator) =>
    row(on).getByRole('button', { name });
  /** Expects the bar to show voice or touch. */
  const shows = async (on: boolean, where?: Page | Locator) => {
    await expect(mode('Voice', where)).toHaveAttribute('aria-pressed', String(on));
    await expect(mode('Touch', where)).toHaveAttribute('aria-pressed', String(!on));
  };
  const agree = (on: Page = page) =>
    on.getByRole('dialog', { name: 'Play by voice' }).getByRole('button', { name: 'Turn on' });
  const kept = async () => (await (await page.request.get('/api/voice')).json()).on;

  test('turns on before a game and off during it @phone', async () => {
    await microphone();
    await page.addInitScript(() => {
      if (window === top) localStorage.setItem('zolvery.voice', '{"wait":0}');
    });
    await page.goto('/play/chess');
    await shows(false);
    expect(await fits(page)).toBe(true);
    await mode('Voice').click();
    await page.getByRole('button', { name: 'Not now' }).click();
    await shows(false);
    await mode('Voice').click();
    await agree().click();
    await shows(true);
    await expect.poll(kept).toBe(true);

    await page.getByRole('button', { name: 'Start game' }).click();
    await expect(pill()).toHaveText('Listening');
    await expect(toggle()).toHaveAttribute('aria-pressed', 'true');

    // Turning it off drops the move that was waiting.
    await say('move my pawn to e4');
    await expect(pill()).toHaveAttribute('data-kind', 'go');
    let panel = await openPanel(page);
    await shows(true, panel);
    await mode('Touch', panel).click();
    await shows(false, panel);
    await expect(panel.getByLabel('Before a move')).toHaveCount(0);
    await expect(pill()).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__mic)).toBe(false);
    await expect.poll(kept).toBe(false);
    await closePanel(page);
    await expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    await expect(sq('e2')).toHaveAccessibleName('e2, white pawn');

    // It comes back on mid-game, and stays on after a reload and in other games.
    panel = await openPanel(page);
    await mode('Voice', panel).click();
    await shows(true, panel);
    await expect(panel.getByLabel('Before a move')).toBeVisible();
    expect(await fits(page)).toBe(true);
    await closePanel(page);
    await expect(pill()).toHaveText('Listening');
    await expect.poll(kept).toBe(true);
    await page.reload();
    await expect(pill()).toHaveText('Listening');
    await page.goto('/play/checkers');
    await shows(true);

    // The marker can be dragged across.
    const from = (await mode('Voice').boundingBox())!;
    const to = (await mode('Touch').boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
    await page.mouse.up();
    await shows(false);
    await expect.poll(kept).toBe(false);
  });

  test('asks for consent from the menu of a game', async () => {
    await microphone();
    await open('/play/word-search?mode=local');
    const panel = await openPanel(page);
    await mode('Voice', panel).click();
    await page.keyboard.press('Escape');
    await expect(agree()).toHaveCount(0);
    await shows(false, panel);
    await mode('Voice', panel).click();
    await agree().click();
    await shows(true, panel);
    await closePanel(page);
    await expect(pill()).toHaveText('Listening');
  });

  test('asks again when another provider reads commands', async () => {
    await microphone();
    const account = await idOf(page.request);
    await page.request.post('/api/voice', { data: { account, on: true } });
    const keep = (agreed: unknown) =>
      page.evaluate((a) => localStorage.setItem('zolvery.voice.agreed', JSON.stringify(a)), agreed);
    const off = async () => {
      await expect(toggle()).toHaveAttribute('aria-pressed', 'false');
      await expect(pill()).toHaveCount(0);
    };

    // Consent from before it named a provider, and consent to another one.
    await open('/play/chess?mode=local');
    await keep(account);
    await open('/play/chess?mode=local');
    await off();
    await keep({ account, reader: 'own' });
    await open('/play/chess?mode=local');
    await off();

    await toggle().click();
    await expect(page.getByRole('dialog')).toContainText('a TypeSafe AI model');
    await agree().click();
    await expect(pill()).toHaveText('Listening');
    await page.goto('/play/chess');
    await shows(true);

    // The provider changes while a match is open.
    await open('/play/chess?mode=local');
    await expect(pill()).toHaveText('Listening');
    await page.route('**/api/voice', async (r) =>
      r.fulfill({ json: { ...(await (await r.fetch()).json()), reader: 'own' } }),
    );
    await page.route('**/api/voice/decide', (r) =>
      r.fulfill({ status: 409, json: { error: 'Voice control changed.' } }),
    );
    await say('move my pawn to e4');
    await off();
    expect(await page.evaluate(() => (window as any).__mic)).toBe(false);
    await toggle().click();
    await expect(page.getByRole('dialog')).toContainText('an AI model we run ourselves');
  });

  test('follows the account across tabs and devices', async ({ browser }) => {
    await microphone();
    await open('/play/chess?mode=local');
    await expect(toggle()).toBeVisible();

    // Another tab hears at once, and its microphone waits for a tap.
    const tab = await context.newPage();
    await tab.goto('/play/chess');
    await mode('Voice', tab).click();
    await agree(tab).click();
    await shows(true, tab);
    await expect.poll(kept).toBe(true);
    await page.reload();
    await expect(pill()).toHaveText('Listening');
    await mode('Touch', tab).click();
    await expect(pill()).toHaveCount(0);
    await mode('Voice', tab).click();
    await expect(pill()).toHaveText('Tap to talk');
    await expect.poll(kept).toBe(true);
    await tab.close();

    // Another device asks once, then shares the choice.
    const other = await browser.newContext({ baseURL: s.url, serviceWorkers: 'block' });
    await signIn(other.request, who);
    const there = await other.newPage();
    await there.goto('/play/chess');
    await shows(false, there);
    await mode('Voice', there).click();
    await agree(there).click();
    await shows(true, there);
    await mode('Touch', there).click();
    await expect.poll(kept).toBe(false);
    await page.evaluate(() => dispatchEvent(new Event('focus')));
    await expect(pill()).toHaveCount(0);
    await toggle().click();
    await expect.poll(kept).toBe(true);
    await there.evaluate(() => dispatchEvent(new Event('focus')));
    await shows(true, there);
    await other.close();
  });

  test('goes back when the choice cannot be saved', async () => {
    await microphone();
    await page.goto('/play/chess');
    await page.route('**/api/voice', (r) =>
      r.request().method() === 'POST'
        ? r.fulfill({ status: 429, json: { error: 'Slow down' } })
        : r.fallback(),
    );
    await mode('Voice').click();
    await agree().click();
    await expect(page.getByRole('alert')).toHaveText(/Slow down/);
    await shows(false);

    await page.request.post('/api/voice', {
      data: { account: await idOf(page.request), on: true },
    });
    await open('/play/chess?mode=local');
    await expect(pill()).toHaveText('Listening');
    const panel = await openPanel(page);
    await mode('Touch', panel).click();
    await expect(panel.getByRole('alert')).toHaveText(/Slow down/);
    await shows(true, panel);
    await closePanel(page);
    await expect(pill()).toHaveText('Tap to talk');
  });

  test('offers no mode bar where voice is unavailable', async () => {
    await page.goto('/play/air-hockey');
    await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible();
    await expect(row()).toHaveCount(0);
    await page.goto('/play/chess');
    await expect(row()).toBeVisible();
    await page.getByRole('group', { name: 'How to play' }).getByRole('button').nth(1).click();
    await expect(page.getByRole('button', { name: 'Start game' })).toHaveCount(0);
    await expect(row()).toBeVisible();
    await page.getByRole('switch', { name: 'Ranked' }).check();
    await expect(row()).toHaveCount(0);
  });

  test('explains voice control on the privacy page', async () => {
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { name: 'Voice control' })).toBeVisible();
  });
});
