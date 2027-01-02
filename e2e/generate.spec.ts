import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, type Page, request, test } from '@playwright/test';
import { addDays, platformDay } from 'zolvery/runtime';
import { fits, signIn, unique } from './people';

test('stays hidden while generation is off', async ({ page }) => {
  await signIn(page.request, 'e2e-mod');
  const asked = page.waitForResponse('**/api/generate');
  await page.goto('/moderation/puzzles');
  expect((await (await asked).json()).enabled).toBe(false);
  await expect(page.getByRole('heading', { name: 'Puzzle supply' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Generated dailies' })).toHaveCount(0);
});

test.describe('with generation on', () => {
  let server: ChildProcess;
  let dir: string;
  let url: string;

  test.beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'generate-'));
    const probe = createServer();
    await new Promise<void>((ok) => probe.listen(0, '127.0.0.1', ok));
    const { port } = probe.address() as AddressInfo;
    await new Promise((ok) => probe.close(ok));
    url = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, ['dist/server.mjs'], {
      stdio: ['ignore', 'ignore', 'inherit'],
      env: {
        PATH: process.env.PATH,
        PORT: String(port),
        HOST: '127.0.0.1',
        ORIGIN: url,
        DATA_DIR: dir,
        ZOLVERY_DEV: '1',
        ZOLVERY_MODERATOR: 'e2e-mod@example.test',
        ZOLVERY_AI_FAKE: '1',
        ZOLVERY_GENERATE_BUDGET: '2',
        ZOLVERY_GENERATE_APPROVAL: '1',
        ZOLVERY_GENERATE_GAMES: 'crossword',
      },
    });
    await expect
      .poll(() =>
        fetch(`${url}/health`).then(
          (r) => r.ok,
          () => false,
        ),
      )
      .toBe(true);
  });
  test.afterAll(async () => {
    if (server && server.exitCode === null) {
      const gone = new Promise((ok) => server.once('exit', ok));
      server.kill();
      await gone;
    }
    rmSync(dir, { recursive: true, force: true });
  });

  const enter = async (page: Page, code: string) => {
    const api = await request.newContext({ baseURL: url });
    await signIn(api, code);
    await page.context().clearCookies();
    await page.context().addCookies((await api.storageState()).cookies);
    await api.dispose();
  };

  test('a moderator reviews generated crosswords and a player gets one @phone', async ({
    page,
  }) => {
    await enter(page, 'e2e-mod');
    await page.goto(`${url}/moderation/puzzles`);
    const section = page.locator('section', {
      has: page.getByRole('heading', { name: 'Generated dailies' }),
    });
    const days = section.getByRole('listitem');
    // Nothing is made until a moderator asks.
    await expect(section.getByText(/Nothing scheduled/)).toBeVisible();
    await expect(days).toHaveCount(0);
    const asks = page.locator('section', {
      has: page.getByRole('heading', { name: 'Make more puzzles' }),
    });
    await asks
      .getByRole('button', { name: /^Make more for/ })
      .first()
      .waitFor();
    const find = asks.getByLabel('Find a game');
    if (await find.count()) await find.fill('Crossword');
    await asks.getByRole('button', { name: 'Make more for Crossword' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Make 3 puzzles' }).click();
    await expect(days).toHaveCount(3, { timeout: 20_000 });
    await expect(section.getByText('Needs approval')).toHaveCount(3, { timeout: 15_000 });
    await expect(days.first()).toContainText('1 Across');
    expect(await fits(page)).toBe(true);

    await days.nth(0).getByRole('button', { name: 'Approve' }).click();
    await expect(days.nth(0)).toContainText('Scheduled');
    await days.nth(0).getByText('Show puzzle').click();
    await expect(days.nth(0).locator('pre')).toBeVisible();

    await days.nth(1).getByRole('button', { name: 'Withdraw' }).click();
    await expect(days.nth(1)).toContainText('Withdrawn');
    await days.nth(1).getByRole('button', { name: 'Generate again' }).click();
    await expect(days.nth(1)).toContainText('Needs approval', { timeout: 15_000 });

    await section.getByText(/^Budget:/).click();
    const cap = section.getByLabel('Generation cap in dollars');
    await cap.fill('5');
    await section.getByRole('button', { name: 'Set generation cap' }).click();
    await expect(section.getByRole('alert')).toContainText('from $0 to $2');
    await cap.fill('1');
    await section.getByRole('button', { name: 'Set generation cap' }).click();
    await expect(section.getByText('Cap updated')).toBeVisible();

    await section.getByRole('link', { name: 'Upload your own content' }).click();
    await expect(page.getByRole('heading', { name: 'Daily content' })).toBeVisible();

    // Bring tomorrow's puzzle forward to today.
    const db = new DatabaseSync(join(dir, 'zolvery.db'));
    const { content } = db
      .prepare("SELECT content FROM generate_days WHERE status = 'stored'")
      .get() as { content: string };
    const moveTo = (day: string) =>
      db.prepare("UPDATE generate_days SET key = ? WHERE status = 'stored'").run(day);
    moveTo(platformDay());
    const puzzle = JSON.parse(content) as { grid: string[]; across: string[] };
    const rules = await (await page.request.get(`${url}/api/games/crossword`)).json();
    const program = await (await page.request.get(url + rules.rules)).text();
    expect(program).not.toContain(puzzle.across[0]);

    await enter(page, unique('gen'));
    await page.goto(`${url}/play/crossword?mode=daily`);
    const game = page.frameLocator('iframe');
    await expect(game.locator('.c-lists span').first()).toHaveText(puzzle.across[0]);
    await game.locator('.c-lists button').first().click();
    await page.keyboard.type(puzzle.grid.join('').replaceAll('#', ''));
    await expect(page.getByText('Solved', { exact: true }).first()).toBeVisible();

    // Once the day is over, a replay has the same puzzle until a moderator withdraws it.
    const past = addDays(platformDay(), -2);
    moveTo(past);
    db.close();
    const replay = async () => {
      await page.goto(`${url}/archive/crossword`);
      await page.locator(`a[href$="day=${past}"]`).click();
      await expect(page.getByText(/^Replay of /)).toBeVisible();
      return game.locator('.c-lists span').first();
    };
    await expect(await replay()).toHaveText(puzzle.across[0]);

    await enter(page, 'e2e-mod');
    await page.goto(`${url}/moderation/puzzles`);
    await section.getByText('Past days').click();
    const old = days.filter({ hasText: 'In the archive' });
    await old.getByRole('button', { name: 'Withdraw' }).click();
    await expect(section.getByText('Withdrawn')).toHaveCount(1);
    const fallback = await replay();
    await expect(fallback).toBeVisible();
    await expect(fallback).not.toHaveText(puzzle.across[0]);
  });
});
