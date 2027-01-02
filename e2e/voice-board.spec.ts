import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { start as opening, piecesOf, rulesOf } from '../games/chinese-checkers/board';
import { billingServer } from './billing-server';
import { signIn, unique } from './people';

test.describe('voice on large boards and ciphers', () => {
  let s: Awaited<ReturnType<typeof billingServer>>;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];
  let asked: number;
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
      reducedMotion: 'reduce',
    });
    page = await context.newPage();
    errors = [];
    asked = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (r.url().endsWith('/api/voice/decide')) asked++;
    });
    await signIn(page.request, unique('vb'));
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
    // Every command here is understood on the device.
    expect(asked).toBe(0);
    await context.close();
  });

  const game = () => page.frameLocator('iframe');
  const pill = () => page.locator('.voice-pill');
  const status = () => game().getByRole('status');
  const coords = () => page.locator('.voice-coord');
  const marks = () => page.locator('.voice-mark');
  const say = async (text: string) => {
    await page.waitForFunction(() => (window as any).__mic);
    await page.evaluate((t) => (window as any).__say(t), text);
  };
  const start = async (slug: string) => {
    await page.goto(`/play/${slug}?mode=local`);
    await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
    await page.locator('.topbar').getByRole('button', { name: 'Voice control' }).click();
    await page
      .getByRole('dialog', { name: 'Play by voice' })
      .getByRole('button', { name: 'Turn on' })
      .click();
    await expect(pill()).toBeVisible();
  };
  /** Says a move, waits for it to show on the board, and plays it. */
  const play = async (text: string, label: string | RegExp) => {
    await say(text);
    await expect(pill()).toHaveAttribute('data-kind', 'go');
    await expect(pill()).toContainText(label);
    await expect(marks().first()).toBeVisible();
    await say('yes');
  };
  const labels = (l: Locator) =>
    l.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  const at = (name: string) => game().getByRole('button', { name: new RegExp(`^${name}(,|$)`) });

  test('Gomoku', async () => {
    await start('gomoku');
    await expect(status()).toContainText(/Choose a color|Your turn/, { timeout: 15_000 });
    if ((await status().textContent())?.includes('Choose')) {
      await say('play white');
      await expect(pill()).toHaveAttribute('data-kind', 'go');
      await say('yes');
    }
    await expect(status()).toContainText('Your turn');
    await expect(coords()).toHaveCount(26);
    await play('b2', 'Place a stone on b2');
    await expect(at('b2')).toHaveAccessibleName(/white stone|black stone/);
  });

  test('Viking Chess', async () => {
    await start('viking-chess');
    await expect(coords()).toHaveCount(22);
    await say('d11');
    await expect(pill()).toContainText('Where should the attacker go?');
    await expect(marks().first()).toBeVisible();
    await play('down three', 'Move the attacker from d11 to d8');
    await expect(at('d8')).toHaveAccessibleName(/attacker/);
  });

  test('Chinese Checkers @phone', async () => {
    await start('chinese-checkers');
    await expect(coords().first()).toBeVisible();
    const o = opening(2);
    const j = rulesOf(o, 0);
    const moves = piecesOf(o.board, 0).flatMap((i) => j.moves(o.board, i));
    // Holes in play are numbered in reading order, which is the board's own order here.
    const order = [...new Set(moves.flatMap((m) => [m.from, m.to]))].sort((x, y) => x - y);
    await expect(coords()).toHaveCount(order.length);
    const { from, to } = moves[0];
    const [f, t] = [order.indexOf(from) + 1, order.indexOf(to) + 1];
    await play(`${f} to ${t}`, `Move from ${f} to ${t}`);
    await expect(game().locator(`[data-cell="${to}"]`)).toHaveAccessibleName(/Your marble/);
  });

  test('Late Orders', async () => {
    await start('late-orders');
    await expect(coords()).toHaveCount(14);
    await play('send the commander to the middle flag', /Send the commander from d[17] to d4/);
    await expect(game().getByText('Round 2 of 12')).toBeVisible({ timeout: 15_000 });
  });

  test('Nonogram', async () => {
    await start('nonogram');
    await expect(coords()).toHaveCount(20);
    await play('shade row 3, columns 2 to 6', 'Fill row 3, columns 2 to 6');
    await expect(at('Row 3, column 4')).toHaveAccessibleName(/shaded/);
    await say('undo');
    await expect(pill()).toHaveAttribute('data-kind', 'go');
    await say('yes');
    await expect(at('Row 3, column 4')).not.toHaveAccessibleName(/shaded/);
  });

  test('Scoop and Spill', async () => {
    await start('scoop-and-spill');
    await expect(coords()).toHaveCount(12);
    const all = (await labels(game().locator('[data-cell]'))).map((l) => {
      const [r, c, kind, h] = l.split(', ');
      return { at: `${r}, ${c}`.toLowerCase(), kind, h: Number(h.split(' ')[1]) };
    });
    const ground = all.filter((x) => x.kind === 'ground');
    const from = ground.find((x) => x.h > 1)!;
    const to = ground.find((x) => x.h < 5 && x !== from)!;
    await say(`dig ${from.at}`);
    await expect(pill()).toContainText('Where should the earth go?');
    await play(to.at, `Move earth from ${from.at} to ${to.at}`);
    await expect(game().locator('[data-cell][aria-label*="lowered 1"]')).toHaveCount(1);
  });

  test('Codeword', async () => {
    await start('codeword');
    const all = await labels(game().locator('[data-cell]'));
    const used = all.map((l) => l.split(', ')[1]);
    const n = all.find((l) => l.endsWith('empty'))!.split(',')[0];
    const x = [...'QZJXKV'].find((l) => !used.includes(l))!;
    await play(`${n} is ${x}`, `Set ${n} to ${x}`);
    await expect(at(n).first()).toHaveAccessibleName(`${n}, ${x}`);
  });

  test('Cryptogram', async () => {
    await start('cryptogram');
    const cells = game().getByRole('group', { name: 'Coded sentence' }).getByRole('button');
    await expect(cells.first()).toBeVisible();
    await expect(coords().first()).toBeVisible();
    const all = await labels(cells);
    const used = all.map((l) => l.split(', ')[1]);
    const k = all.find((l) => l.endsWith('empty'))![5];
    const x = [...'QZJXV'].find((l) => !used.includes(l) && l !== k)!;
    await say(k);
    await expect(pill()).toContainText(`Which letter is ${k}?`);
    await play(x, `Set ${k} to ${x}`);
    await expect(at(`Code ${k}`).first()).toHaveAccessibleName(`Code ${k}, ${x}`);
  });
});
