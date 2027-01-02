import { readFileSync } from 'node:fs';
import { type BrowserContext, expect, type FrameLocator, type Page, test } from '@playwright/test';
import { billingServer } from './billing-server';
import { signIn, unique } from './people';

test.describe('voice control between rounds and in more games', () => {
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
    await signIn(page.request, unique('vi'));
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

  test('moves on from a finished round in Sidegift', async () => {
    test.setTimeout(90_000);
    const game = await open('sidegift');
    const cards = game.locator('.g-ring[data-live]').getByRole('button', { name: /Gives away/ });
    const next = game.getByRole('button', { name: 'Next round' });
    await expect(async () => {
      if (await cards.count()) await cards.first().click({ timeout: 2000 });
      await expect(next).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 70_000 });
    await expect(game.getByRole('status')).toContainText('start');
    // The computer opens the second round.
    await expect(pill()).toHaveText('Listening', { timeout: 15_000 });
    await page.waitForTimeout(500);
    await say('help');
    await expect(pill()).toContainText('Next round');
    await play('next', /Next round/);
    await expect(next).toHaveCount(0);
    await expect(game.getByText('Round 2 of 2')).toBeVisible();
    await expect(cards.first()).toBeVisible();
  });

  test('fills a Kakuro cell', async () => {
    const game = await open('kakuro');
    const cell = game.locator('[aria-label$="empty"]').first();
    const [, r, c] = /Row (\d+), column (\d+)/.exec((await cell.getAttribute('aria-label'))!)!;
    await play(`5 in row ${r}, column ${c}`, new RegExp(`Put 5 in row ${r}, column ${c}`));
    await expect(game.locator(`[aria-label^="Row ${r}, column ${c},"]`)).toHaveAttribute(
      'aria-label',
      /, 5/,
    );
  });

  test('sends a parcel in Parcel Miles', async () => {
    const game = await open('parcel-miles');
    const cells = game.getByRole('group', { name: 'Town' }).locator('[data-cell]');
    await expect(cells.first()).toBeVisible();
    const labels = await cells.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!));
    const size = Math.round(Math.sqrt(labels.length));
    const houses = labels.flatMap((l, i) => (l.includes('house') ? [i] : []));
    const from = houses[0];
    const row = Math.floor(from / size);
    const way = houses.some((i) => i > from && Math.floor(i / size) === row) ? 'right' : 'down';
    const place = `row ${row + 1}, column ${(from % size) + 1}`;
    await play(`send ${way} from ${place}`, new RegExp(`Send ${way} from ${place}`));
    await expect(cells.nth(from)).toHaveAccessibleName(new RegExp(`sends ${way}`));
  });

  test('stacks an animal in Hoist Me Up', async () => {
    const game = await open('hoist-me-up');
    const pick = game.locator('.h-pick').first();
    const who = (await pick.getAttribute('aria-label'))!.split(',')[0];
    await play(`put ${who} on the left tower`, new RegExp(`Put ${who} on the left tower`));
    await expect(game.locator('.h-col').first().locator('.h-block')).toHaveCount(1);
  });

  test('places a witness in Who Found Biscuit', async () => {
    const game = await open('who-found-biscuit');
    const who = game.locator('[data-who="0"]');
    const name = (await who.getAttribute('aria-label'))!;
    const spot = game.locator('.b-place:not([data-empty]) [data-spot]').first();
    const at = (await spot.getAttribute('aria-label'))!.split(',')[0];
    await play(`${name} at ${at}`, new RegExp(`Put ${name} .*${at}`, 'i'));
    await expect(who).toHaveAccessibleName(`${name}, ${at}`);
  });

  test('guesses a word in Homing In', async () => {
    const game = await open('close-in-meaning');
    const list = game.getByRole('list', { name: 'Guesses, closest first' });
    await expect(list.locator('li')).toHaveCount(1);
    const word = /volcano/i.test(await list.innerText()) ? 'lantern' : 'volcano';
    await play(word, new RegExp(word, 'i'));
    await expect(list.locator('li')).toHaveCount(2);
  });

  test('gives a clue, guesses, and moves on in Twins Out', async () => {
    test.setTimeout(120_000);
    const clues = new Map<string, string[]>();
    for (const line of readFileSync('games/twins-out/prompts.txt', 'utf8').split('\n'))
      if (line && !line.startsWith('==')) {
        const [word, list] = line.split('|');
        clues.set(word, list.split(' '));
      }
    const game = await open('twins-out');
    const clue = game.getByRole('textbox', { name: 'Your clue' });
    const guess = game.getByRole('textbox', { name: 'Your guess' });
    const next = game.getByRole('button', { name: 'Next round' });
    let wrote = false;
    let guessed = false;
    while (!wrote || !guessed) {
      await expect(clue.or(guess).first()).toBeVisible({ timeout: 20_000 });
      const writing = (await clue.count()) > 0;
      await expect(pill()).toHaveText(writing ? 'Say 2 to 16 letters' : 'Listening', {
        timeout: 15_000,
      });
      if (writing) {
        const word = (await game.locator('.g-word b').innerText()).toLowerCase();
        const pick = clues.get(word)!.at(-1)!;
        await play(`enter ${pick}`, new RegExp(pick, 'i'));
        wrote = true;
      } else {
        await play('enter something', /something/i);
        guessed = true;
      }
      await expect(next).toBeVisible({ timeout: 20_000 });
      await expect(pill()).toHaveText('Listening', { timeout: 15_000 });
      await page.waitForTimeout(500);
      await play('next', /Next round/);
      await expect(next).toHaveCount(0);
    }
  });

  test('discards a tile in Mahjong', async () => {
    const game = await open('mahjong');
    const tiles = game.getByRole('group', { name: 'Your tiles' }).getByRole('button');
    await expect(tiles).toHaveCount(14);
    const tile = (await tiles.last().getAttribute('aria-label'))!.split(',')[0];
    await play(`discard ${tile}`, new RegExp(`Discard ${tile}`, 'i'));
    await expect(
      game.getByLabel('Your discards').getByLabel(tile, { exact: false }).first(),
    ).toBeAttached();
  });

  test('plants a field and flips a gate in Slybrook', async () => {
    const game = await open('slybrook');
    await expect(page.locator('.voice-coord').first()).toBeVisible();
    await play('plant on plot 1', /Plant on plot 1/);
    await expect(game.locator('.sb-cell[aria-label^="Your field"]')).toHaveCount(1);
    await expect(game.getByText('Turn 2 of 8')).toBeVisible({ timeout: 10_000 });
    const gate = game.locator('.sb-cell:not([aria-disabled])[aria-label^="Gate"]').first();
    await expect(gate).toBeVisible({ timeout: 10_000 });
    await expect(pill()).toHaveText('Listening', { timeout: 15_000 });
    const n = /Gate (\d+)/.exec((await gate.getAttribute('aria-label'))!)![1];
    await play(`flip gate ${n}`, new RegExp(`Flip gate ${n}`));
    await expect(game.getByText('Turn 3 of 8')).toBeVisible({ timeout: 10_000 });
  });

  test('moves the fox in Thief in Fresh Snow', async () => {
    const game = await open('thief-in-fresh-snow');
    const fox = game.locator('[data-cell][aria-label*="Your fox"]');
    const from = Number(await fox.getAttribute('data-cell'));
    const to = from >= 8 ? from - 8 : from + 8;
    const place = `row ${Math.floor(to / 8) + 1}, column ${(to % 8) + 1}`;
    await play(`move to ${place}`, new RegExp(place));
    await expect(fox).toHaveAttribute('data-cell', String(to));
  });
});
