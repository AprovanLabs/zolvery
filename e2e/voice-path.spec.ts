import { readFileSync } from 'node:fs';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { patch } from '../games/cloverknot/patch';
import { endAt, search } from '../games/join-the-pairs/paths';
import { dictionary, endOf, parse, spell, trace, valley } from '../games/spellfoot/valley';
import { miniCrossPlays, miniPlace, miniRouteName } from '../packages/kit/src/mini/areas/path';
import { findPlays, tieredWords } from '../packages/kit/src/play/crossword';
import { grid } from '../packages/kit/src/play/grid';
import { billingServer } from './billing-server';
import { signIn, unique } from './people';
import { openSheet } from './sheet';

const file = (f: string) => readFileSync(`games/${f}`, 'utf8');
const lines = (f: string) => file(f).trim().split(/\n+/);

test.describe('voice control for paths', () => {
  let s: Awaited<ReturnType<typeof billingServer>>;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];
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
    page.on('pageerror', (e) => errors.push(e.message));
    await signIn(page.request, unique('vp'));
    // Every command here is understood on the device.
    await page.route('**/api/voice/decide', (r) => {
      errors.push(`Asked the model: ${r.request().postDataJSON().heard}`);
      return r.abort();
    });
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
  const marks = () => page.locator('.voice-mark');
  const turnOn = async () => {
    await page.locator('.topbar').getByRole('button', { name: 'Voice control' }).click();
    await page
      .getByRole('dialog', { name: 'Play by voice' })
      .getByRole('button', { name: 'Turn on' })
      .click();
    await expect(pill()).toHaveAttribute('data-kind', 'idle');
  };
  test('collects gems in Gemcount', async () => {
    const { game, labels } = await openSheet(page, 'gemcount', 'Letters');
    const letters = labels.map((l) => l[0].toLowerCase()).join('');
    const CODE = '0123456789abcdefghijklmnopqrstuvwxyz';
    const [first, second] = lines('gemcount/puzzles.txt')
      .find((l) => l.startsWith(`${letters} `))!
      .split(' ')
      .slice(2)
      .map((p) => [...p].map((c) => letters[CODE.indexOf(c)]).join(''));
    const played = game.getByRole('list', { name: 'Words played' }).locator('[aria-label]');
    await turnOn();
    await say('spell qqqq');
    await expect(pill()).toContainText('No touching letters spell QQQQ');
    await say(`spell ${first}`);
    await expect(pill()).toContainText(first.toUpperCase());
    await expect(marks().first()).toBeVisible();
    await expect(played).toHaveCount(1);
    await say([...second].join(' '));
    await expect(played).toHaveCount(2);
    await say('undo');
    await expect(played).toHaveCount(1);
  });

  test('walks across Spellfoot', async () => {
    const { game, cells, labels } = await openSheet(page, 'spellfoot', 'Valley');
    const letters = labels.map((l) => (l.startsWith('Pond') ? '~' : l[0].toLowerCase())).join('');
    const words = dictionary(file('spellfoot/words.txt'));
    const { valley: v, route } = parse(
      words,
      lines('spellfoot/puzzles.txt').find((l) => l.startsWith(`${letters} `))!,
    );
    const used = (n: number) => expect(game.locator('.z-stat b').first()).toHaveText(String(n));
    await turnOn();
    await expect(page.locator('.voice-coord').first()).toBeVisible();
    const steps: number[][] = [];
    for (const p of route) {
      const w = spell(letters, p);
      const many = trace({ ...v, steps }, w).length > 1;
      await say(many ? `walk ${w} to ${miniPlace(endOf(p), valley.cols)}` : `walk ${w}`);
      if (!steps.length) await expect(marks().first()).toBeVisible();
      steps.push(p);
      await used(steps.length);
      await expect(cells.nth(endOf(p))).toHaveAttribute('aria-label', /your walker/);
    }
    await expect(page.getByText(/Crossed in/).first()).toBeVisible();
  });

  test('draws paths in Join the Pairs', async () => {
    const { cells, labels } = await openSheet(page, 'join-the-pairs', 'Pairs board');
    const map = labels.map((l) => /number (\d)/.exec(l)?.[1] ?? '.').join('');
    const g = grid(Math.sqrt(map.length));
    const way = search(map, 1).list[0];
    const long = way.find((p) => p.length > 3)!;
    const k = endAt(map, long[0]);
    const from = (p: number[]) => `from ${miniPlace(p[0], g.cols)}`;
    await turnOn();
    await expect(page.locator('.voice-coord')).toHaveCount(g.rows + g.cols);
    await say(`${from(long)} ${miniRouteName(g, long.slice(0, 2))}`);
    await expect(marks().first()).toBeVisible();
    await expect(cells.nth(long[1])).toHaveAccessibleName(new RegExp(`path ${k}$`));
    await say(miniRouteName(g, long.slice(1)));
    await expect(cells.nth(long[0])).toHaveAccessibleName(/joined/);
    await say(`erase ${k}`);
    await expect(cells.nth(long[1])).toHaveAccessibleName(/empty/);
    for (const p of way.slice(0, 3)) {
      await say(`${from(p)} ${miniRouteName(g, p)}`);
      await expect(cells.nth(p[0])).toHaveAccessibleName(/joined/);
    }
  });

  test('lays and swaps letters in Cloverknot', async () => {
    const words = tieredWords(file('cloverknot/words.txt'), 3, 5);
    await page.goto('/play/cloverknot?mode=local');
    await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
    const game = page.frameLocator('iframe');
    const status = game.getByRole('status');
    await expect(status).toContainText('Tap a square to start a word.');
    const read = async () => {
      const cells = await game
        .locator('[data-cell]')
        .evaluateAll((els) =>
          els.map(
            (e) => [Number(e.getAttribute('data-cell')), e.getAttribute('aria-label')!] as const,
          ),
        );
      const board = patch.blank.split('');
      for (const [i, label] of cells) {
        const l = label.split(', ')[1];
        if (l?.length === 1) board[i] = l.toLowerCase();
      }
      const rack = (
        await game.getByRole('group', { name: 'Letters' }).getByRole('button').allInnerTexts()
      )
        .join('')
        .toLowerCase();
      return { board: board.join(''), rack };
    };
    await turnOn();
    const { board, rack } = await read();
    const found = findPlays(patch, board, rack, words.common, { accept: words, nodes: 100_000 })
      .concat(findPlays(patch, board, rack, words, { nodes: 50_000 }))
      .map((p) => p.words[0].word)
      .find((w) => miniCrossPlays(patch, board, rack, w, words).length === 1)!;
    const [p] = miniCrossPlays(patch, board, rack, found, words);
    await say(`play ${found}`);
    await expect(pill()).toContainText(found.toUpperCase());
    await expect(marks().first()).toBeVisible();
    const [i, l] = p.tiles[0];
    await expect(game.locator(`[data-cell="${i}"]`)).toHaveAccessibleName(
      new RegExp(`, ${l.toUpperCase()}(,|$)`),
    );
    await expect(status).toContainText('Tap a square to start a word.', { timeout: 20_000 });
    const next = (await read()).rack;
    await say(`swap ${next[0]} and ${next[1]}`);
    await expect(pill()).toContainText('Swapping uses your turn');
    await say('yes');
    await expect(pill()).toContainText(/Swapped/);
  });
});
