import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { VOICE_READERS, type VoiceReader } from 'zolvery/platform';
import { billingServer } from './billing-server';
import { fits, rulesOf, signIn, unique } from './people';
import { newcomers } from './returning';

test('offers no voice navigation without its flag', async ({ page }) => {
  await signIn(page.request, unique('vn'));
  await page.goto('/account');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Voice navigation' })).toHaveCount(0);
});

test.describe('voice navigation', () => {
  let s: Awaited<ReturnType<typeof billingServer>>;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];
  let asked: { game: string | null; heard: string; choices: string[] }[];
  let who: string;
  let voice: { account: string; reader: VoiceReader };

  test.beforeAll(async () => {
    s = await billingServer({
      ZOLVERY_FLAGS: 'zolvery-voice,zolvery-voice-navigation',
      ZOLVERY_AI_FAKE: '1',
    });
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
    asked = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (r.url().endsWith('/api/voice/decide')) asked.push(r.postDataJSON());
    });
    who = unique('vn');
    await signIn(page.request, who);
    voice = await (await page.request.get('/api/voice')).json();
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
  const keep = (key: string, value: unknown) =>
    page.addInitScript(
      ([k, v]) => {
        if (window === top && !sessionStorage.getItem(k)) {
          sessionStorage.setItem(k, '1');
          localStorage.setItem(`zolvery.${k}`, v);
        }
      },
      [key, JSON.stringify(value)] as const,
    );
  const consent = () => ({ account: voice.account, reader: voice.reader });
  /** Opens a page with voice navigation already on. */
  const open = async (path: string) => {
    await microphone();
    await keep('voice.navigate', consent());
    await page.goto(path);
    await expect(pill()).toBeVisible();
  };
  const say = async (text: string) => {
    await page.waitForFunction(() => (window as any).__mic);
    await page.evaluate((t) => (window as any).__say(t), text);
  };
  /** Says a command and skips its countdown. */
  const run = async (text: string) => {
    await say(text);
    await expect(pill()).toHaveAttribute('data-kind', 'go');
    await say('yes');
    await expect(page.locator('.voice-pill[data-kind="go"]')).toHaveCount(0);
  };
  const pill = () => page.locator('.voice-pill');
  const toggle = () => page.getByRole('switch', { name: 'Voice navigation' });
  const frame = () => page.locator('.game-frame[data-ready]');

  test('turns on in settings, apart from voice control in games @phone', async () => {
    await microphone();
    await page.goto('/account');
    await toggle().click();
    const dialog = page.getByRole('dialog', { name: 'Navigate by voice' });
    await expect(dialog).toContainText(VOICE_READERS[voice.reader]);
    await dialog.getByRole('button', { name: 'Not now' }).click();
    await expect(pill()).toHaveCount(0);
    await toggle().click();
    await dialog.getByRole('button', { name: 'Turn on' }).click();
    await expect(pill()).toHaveText('Listening');
    expect(await fits(page)).toBe(true);
    expect((await (await page.request.get('/api/voice')).json()).on).toBe(false);

    await run('turn on spoken replies');
    await expect(page.getByRole('switch', { name: 'Spoken replies' })).toBeChecked();
    await page.getByRole('switch', { name: 'Spoken replies' }).click();
    await run('3 s');
    await expect(page.getByRole('button', { name: '3 s' })).toHaveAttribute('aria-pressed', 'true');

    // The end of the page scrolls clear of the pill.
    await say('scroll to the bottom');
    await expect
      .poll(async () => {
        const b = (await page.getByRole('button', { name: 'Sign out' }).boundingBox())!;
        const p = (await pill().boundingBox())!;
        return b.y + b.height <= p.y;
      })
      .toBe(true);

    await say('delete account');
    await expect(pill()).toContainText('by hand');
    await say('sign out');
    await expect(pill()).toContainText('Say yes to go ahead');
    await say('cancel');
    await expect(pill()).toContainText('Cancelled');

    await page.reload();
    await expect(pill()).toHaveText('Listening');
    await run('turn off voice navigation');
    await expect(pill()).toHaveCount(0);
    await expect(toggle()).not.toBeChecked();
    expect(await page.evaluate(() => (window as any).__mic)).toBe(false);
  });

  test('browses, searches, and starts a game hands-free @phone', async () => {
    await newcomers(context);
    await open('/');
    await expect(page.locator('.featured')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
      page.viewportSize()!.width,
    );

    await say('what can I say');
    await expect(pill()).toContainText('You can say');
    await say('scroll down');
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);

    await run('show me card games');
    await expect(page).toHaveURL(/\/browse\/cards$/);
    await run('go back');
    await expect(page).toHaveURL(/\/$/);

    await say('search for my secret diary');
    await expect(pill()).toContainText('No games match that');
    await say('search');
    await expect(pill()).toContainText('What should I look for?');
    await run('chess');
    await expect(page.getByRole('searchbox')).toHaveValue('Chess');

    await say('open chess');
    await expect(pill()).toContainText('Open Chess');
    await expect(page.locator('.voice-mark')).toHaveCount(1);
    await say('yes');
    await expect(page).toHaveURL(/\/play\/chess$/);

    const level = page.getByRole('combobox', { name: 'Difficulty' });
    await expect(level).toBeVisible();
    await say('difficulty');
    await expect(page.getByRole('listbox')).toBeVisible();
    await run('hard');
    await expect(level).toHaveAttribute('data-value', 'hard');
    await run('set difficulty to easy');
    await expect(level).toHaveAttribute('data-value', 'easy');

    await run('start game');
    await expect(rulesOf(page)).toBeVisible();
    await expect(rulesOf(page).locator('.voice-pill')).toBeVisible();
    await run('start playing');
    await expect(frame()).toBeVisible();
    await expect
      .poll(async () => {
        const f = (await frame().boundingBox())!;
        const p = (await pill().boundingBox())!;
        return f.y + f.height <= p.y + 1;
      })
      .toBe(true);

    await run('go home');
    await expect(page.locator('.featured')).toBeVisible();
    // One open microphone served the whole way, and nothing needed the model.
    expect(await page.evaluate(() => (window as any).__mics)).toBe(1);
    expect(asked).toEqual([]);
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    expect(stored).not.toMatch(/secret diary/);
  });

  test('numbers controls and filters games', async () => {
    await open('/?all=1');
    await expect(page.locator('.row').first()).toBeVisible();
    await say('show numbers');
    await expect(page.locator('.voice-num').nth(5)).toBeVisible();
    await say('hide numbers');
    await expect(page.locator('.voice-num')).toHaveCount(0);

    await run('filter');
    const dialog = page.getByRole('dialog', { name: 'Filter games' });
    await expect(dialog).toBeVisible();
    await run('solo');
    await expect(page).toHaveURL(/players=solo/);
    await say('close');
    await expect(dialog).toHaveCount(0);
    await expect(pill()).toBeVisible();
  });

  test('asks the model only about other commands, without private labels', async () => {
    await open('/play/chess');
    await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible();
    await say('dinner was lovely yesterday');
    await expect(pill()).toHaveText('Listening');
    await run('could we look over the rules together');
    await expect(rulesOf(page)).toBeVisible();
    expect(asked).toHaveLength(1);
    expect(asked[0].game).toBeNull();
    expect(asked[0].choices.length).toBeLessThanOrEqual(30);
    expect(JSON.stringify(asked)).not.toContain(who);
  });

  test('goes ahead with a single guess after a longer countdown @phone', async () => {
    await open('/account');
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await say('chess');
    await expect(pill()).toContainText('Open Chess?');
    await expect(pill().locator('.voice-arc [data-run]')).toHaveAttribute('style', /3000ms/);
    await expect(pill().getByRole('button', { name: 'Go', exact: true })).toBeVisible();
    expect(await fits(page)).toBe(true);
    await say('cancel');
    await expect(pill()).toContainText('Cancelled');
    await expect(page).toHaveURL(/\/account$/);
    await say('chess');
    await expect(page).toHaveURL(/\/play\/chess$/, { timeout: 8000 });
  });

  test('shares the microphone with voice control in a match', async () => {
    await page.request.post('/api/voice', { data: { account: voice.account, on: true } });
    await keep('voice.agreed', consent());
    await open('/play/chess');
    await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible();
    await run('start game');
    await expect(page.getByRole('region', { name: 'Voice control' })).toBeVisible();
    await expect(pill()).toHaveCount(1);
    await expect(pill()).toHaveText('Listening');

    await run('pawn to e4');
    await expect(
      page.frameLocator('iframe').getByRole('button', { name: /^e4,/ }),
    ).toHaveAccessibleName('e4, white pawn');
    // The computer's reply would drop a waiting command.
    await expect(page.frameLocator('iframe').getByRole('status')).toHaveText(/Your turn/, {
      timeout: 15_000,
    });
    await run('show rules');
    await expect(rulesOf(page).locator('.voice-pill')).toBeVisible();
    await say('close');
    await expect(rulesOf(page)).toHaveCount(0);
    await expect(
      page.getByRole('region', { name: 'Voice control' }).locator('.voice-pill'),
    ).toBeVisible();

    await run('leave the game');
    await expect(page.getByRole('region', { name: 'Voice navigation' })).toBeVisible();
    await expect(page.locator('.entry')).toBeVisible();
    expect(await page.evaluate(() => (window as any).__mics)).toBe(1);
  });

  test('takes typed commands and reports failures', async () => {
    await page.addInitScript(() => {
      (window as any).SpeechRecognition = undefined;
      (window as any).webkitSpeechRecognition = undefined;
    });
    await keep('voice.navigate', consent());
    await page.route('**/api/voice/decide', (r) =>
      r.fulfill({ status: 503, json: { error: "Voice control couldn't answer. Try again." } }),
    );
    await page.goto('/play/chess');
    await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible();
    const box = page.getByRole('textbox', { name: 'Command' });
    const type = async (t: string) => {
      await box.fill(t);
      await box.press('Enter');
    };
    await type('banana bread');
    await expect(pill()).toContainText("I didn't catch a command");
    await type('could we look over the rules together');
    await expect(pill()).toContainText("couldn't answer");
    await pill().click({ button: 'right' });
    await expect(pill()).toContainText('Turn off voice navigation');
    await type('open settings');
    await expect(page).toHaveURL(/\/account$/);
  });

  test('stays off when another provider reads commands', async () => {
    await microphone();
    await keep('voice.navigate', { account: voice.account, reader: 'own' });
    await page.goto('/account');
    await expect(toggle()).not.toBeChecked();
    await expect(pill()).toHaveCount(0);
  });

  test('turns off from a hold on the pill @phone', async () => {
    await open('/account');
    await expect(pill()).toHaveText('Listening');
    const off = (name: string) => pill().getByRole('button', { name: `Turn off ${name}` });
    const hold = async (on = pill()) => {
      await on.hover();
      await page.mouse.down();
      await expect(on).toHaveAttribute('data-kind', 'menu');
      await page.mouse.up();
    };
    await hold();
    await expect(off('voice navigation')).toBeVisible();
    expect(await fits(page)).toBe(true);
    await off('voice navigation').click();
    await expect(pill()).toHaveCount(0);
    await expect(toggle()).not.toBeChecked();
    expect(await page.evaluate(() => (window as any).__mic)).toBe(false);

    // In a match with both on, either or both can go.
    await page.request.post('/api/voice', { data: { account: voice.account, on: true } });
    await keep('voice.agreed', consent());
    await page.evaluate(
      (v) => localStorage.setItem('zolvery.voice.navigate', v),
      JSON.stringify(consent()),
    );
    await page.goto('/play/chess?mode=local');
    const games = page.getByRole('region', { name: 'Voice control' });
    await expect(frame()).toBeVisible();
    await expect(games.locator('.voice-pill')).toHaveText('Listening');
    await page.locator('.topbar').getByRole('button', { name: 'Rules' }).click();
    const lent = rulesOf(page).locator('.voice-pill');
    await expect(lent).toHaveText('Listening');
    await hold(lent);
    await page.keyboard.press('Escape');
    await expect(lent).toHaveText('Listening');
    await say('close');
    await expect(games.locator('.voice-pill')).toHaveText('Listening');

    await hold();
    expect(await fits(page)).toBe(true);
    await off('voice control').click();
    const pages = page.getByRole('region', { name: 'Voice navigation' });
    await expect(pages.locator('.voice-pill')).toHaveText('Listening');
    await page.locator('.topbar').getByRole('button', { name: 'Voice control' }).click();
    await expect(games.locator('.voice-pill')).toBeVisible();
    await hold();
    await off('both').click();
    await expect(pill()).toHaveCount(0);
    await expect
      .poll(async () => (await (await page.request.get('/api/voice')).json()).on)
      .toBe(false);
    expect(await page.evaluate(() => localStorage.getItem('zolvery.voice.navigate'))).toBeNull();
  });
});
