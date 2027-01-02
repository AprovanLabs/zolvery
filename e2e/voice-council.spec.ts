import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { billingServer } from './billing-server';
import { reconfigure, signIn, unique } from './people';

/** Each game, the moves to prefer in order, and how many turns to play. */
const GAMES: [slug: string, prefer: RegExp[], turns: number][] = [
  ['four-sluices', [/^(Next round|Go to)/, /^Help at/, /^Go to/], 3],
  ['on-balance', [/^Next crossing/, /^Back /, /^Vote for/], 3],
  ['raft-astray', [/^Choose .* to pilot/, /^Say the other/, /^Steer with/], 2],
  ['shared-gauge', [/^Claim /, /^Ask /, /^Give /], 2],
  ['branch-line', [/^Mark station/, /^Suspect /, /^Lay track/], 3],
  ['crooked-front', [/^Attack field/, /^Attack with/, /^Fight in/], 2],
  ['crossed-beacons', [/^Report the true/, /^Search /], 2],
  ['mafia', [/^Say it/, /^Report .* as Mafia/, /^Claim to be the Detective/, /^Vote out/], 5],
  ['sourcomb', [/^Propose a crew/, /^Back the crew/, /^Approve the crew/, /^Fill the comb/], 2],
];
const ASIDE = /^(Hide my role|Choose another|Clear my|Go back|Say several|Lift track)/;

test.describe('hidden roles by voice', () => {
  let s: Awaited<ReturnType<typeof billingServer>>;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];
  /** The choices of the latest question, and which one the stand-in model takes. */
  let offered: string[] | null;
  let situation: string;
  let prefer: RegExp[];
  let took: string;

  test.beforeAll(async () => {
    s = await billingServer({ ZOLVERY_FLAGS: 'zolvery-voice', ZOLVERY_AI_FAKE: '1' });
  });
  test.afterAll(() => s?.close());
  test.beforeEach(async ({ browser }, info) => {
    const { viewport } = info.project.use;
    context = await browser.newContext({ baseURL: s.url, viewport, serviceWorkers: 'block' });
    page = await context.newPage();
    errors = [];
    offered = null;
    prefer = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await signIn(page.request, unique('vc'));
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
    await page.route('**/api/voice/decide', (r) => {
      const ask = r.request().postDataJSON() as { choices: string[]; situation: string };
      offered = ask.choices;
      situation = ask.situation;
      let pick = -1;
      for (const p of prefer) if (pick < 0) pick = ask.choices.findIndex((c) => p.test(c));
      if (pick < 0) pick = ask.choices.findIndex((c) => !ASIDE.test(c));
      took = ask.choices[pick] ?? '';
      return r.fulfill({ json: pick < 0 ? { kind: 'miss' } : { kind: 'go', pick } });
    });
  });
  test.afterEach(async () => {
    expect(errors).toEqual([]);
    await context.close();
  });

  const pill = () => page.locator('.voice-pill');
  const kind = () => pill().getAttribute('data-kind');
  const say = async (text: string) => {
    await page.waitForFunction(() => (window as any).__mic);
    await page.evaluate((t) => (window as any).__say(t), text);
  };
  const start = async (slug: string, setup?: [string, string]) => {
    await page.goto(`/play/${slug}?mode=local`);
    await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
    if (setup) await reconfigure(page, ...setup);
    await page.locator('.topbar').getByRole('button', { name: 'Voice control' }).click();
    await page
      .getByRole('dialog', { name: 'Play by voice' })
      .getByRole('button', { name: 'Turn on' })
      .click();
    await expect(pill()).toBeVisible();
  };
  /** Confirms the waiting move. False when another player's move called it off. */
  const confirm = async () => {
    await expect.poll(kind).not.toBe('hear');
    if ((await kind()) !== 'go') return false;
    await say('yes');
    await expect.poll(kind).not.toBe('go');
    return (await kind()) === 'done';
  };

  /** Waits for a turn and plays the preferred move. False once the match is over. */
  const play = async (): Promise<boolean> => {
    offered = null;
    await expect
      .poll(
        async () => {
          if (offered) return true;
          if (/play again|game is over/.test((await pill().textContent()) ?? '')) return true;
          await say('something else entirely');
          await page.waitForTimeout(400);
          return !!offered;
        },
        { timeout: 40_000, intervals: [300] },
      )
      .toBe(true);
    if (!offered) return false;
    expect(took, (offered as unknown as string[]).join(' | ')).not.toBe('');
    if (took.startsWith('Propose a crew')) {
      await expect(pill()).toContainText('Choose');
      await say('me and bot 2');
    }
    return (await confirm()) || play();
  };

  for (const [slug, wants, turns] of GAMES)
    test(`plays ${slug}`, async () => {
      test.setTimeout(120_000);
      prefer = wants;
      await start(slug, slug === 'mafia' ? ['First night', 'quiet'] : undefined);
      const played: string[] = [];
      for (let i = 0; i < turns && (await play()); i++) {
        played.push(took);
        if (i === 0) expect(situation).toMatch(/you are /i);
        await page.waitForTimeout(500);
      }
      expect(played.length).toBeGreaterThan(0);
      expect(
        wants.some((w) => played.some((p) => w.test(p))),
        played.join(' | '),
      ).toBe(true);
      if (slug === 'four-sluices')
        expect(played[2]).toMatch(/^(Next round|Go to (discussion|the vote))/);
      if (slug === 'on-balance') expect(played[2]).toMatch(/^Next crossing/);
      if (slug === 'mafia') expect(played.some((p) => p.startsWith('Say it'))).toBe(true);
      if (slug === 'branch-line') expect(played[2]).toMatch(/^Lay track/);
    });

  test('shares the cover of a role with the board', async () => {
    await start('branch-line');
    const game = page.frameLocator('iframe');
    await expect(game.getByRole('button', { name: /^Mark station/ })).toBeVisible();
    await say('hide my role');
    expect(await confirm()).toBe(true);
    await expect(game.getByRole('button', { name: 'Show my role' })).toBeVisible();
    await game.getByRole('button', { name: 'Show my role' }).click();
    await expect(game.getByRole('button', { name: /^Mark station/ })).toBeVisible();
    await page.waitForTimeout(300);
    await say('mark my station');
    expect(await confirm()).toBe(true);
    expect(offered).toBeNull();
  });
});
