import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, request, test } from '@playwright/test';
import {
  cleanUp,
  draft,
  fits,
  invite,
  list,
  maker,
  openPanel,
  pick,
  signIn,
  source,
  startGame,
  unique,
  write,
} from './people';

test.afterEach(({ page }) => cleanUp(page));

test('asks guests to sign in @phone', async ({ page }) => {
  await page.goto('/make');
  await expect(page.getByRole('heading', { name: 'Sign in to make games' })).toBeVisible();
  await signIn(page.request, unique('pl'));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Making games is by invitation' })).toBeVisible();
});

test('creates a game from a template and steps through moves @phone', async ({
  page,
  baseURL,
  isMobile,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await maker(page, baseURL!);
  await page.goto('/');
  await page.getByRole('link', { name: 'My games', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Start your first game' })).toBeVisible();
  await page.getByRole('button', { name: /Blank/ }).click();

  const game = page.frameLocator('iframe');
  await game.getByRole('button', { name: 'Tap' }).click();
  await game.getByRole('button', { name: 'Tap' }).click();
  await expect(page.getByText('Move 2 of 2')).toBeVisible();
  await page.getByRole('button', { name: 'Step back' }).click();
  await expect(game.getByText('Taps: 1')).toBeVisible();
  await page.getByRole('button', { name: 'Step forward' }).click();
  await expect(game.getByText('Taps: 2')).toBeVisible();
  await page.getByRole('button', { name: 'Restart' }).click();
  await expect(game.getByText('Taps: 0')).toBeVisible();
  expect(await fits(page)).toBe(true);

  if (isMobile) await page.getByRole('button', { name: 'Code' }).click();
  await expect(page.locator('.cm-content')).toContainText('defineGame');
  await write(page, source('Phone Tap', 'Press'));
  if (isMobile) await page.getByRole('button', { name: 'Game', exact: true }).click();
  await expect(game.getByRole('button', { name: 'Press' })).toBeVisible();

  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByRole('complementary').getByText('Builds')).toBeVisible();
  await page.getByRole('button', { name: 'Close panel' }).click();

  await page.getByRole('link', { name: 'My games' }).click();
  await page.getByRole('button', { name: 'Delete Phone Tap' }).click();
  await page.getByRole('button', { name: 'Delete draft' }).click();
  await expect(page.getByRole('heading', { name: 'Start your first game' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('builds an old preview again before reusing it', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const d = await draft(page, { 'game.tsx': source('Aged') });
  await page.clock.install();
  await page.goto(`/make/${d.id}`);
  const game = page.frameLocator('iframe');
  await game.getByRole('button', { name: 'Tap' }).click();
  await expect(game.getByText('Taps: 1')).toBeVisible();

  await page.clock.setSystemTime(Date.now() + 2 * 3600_000);
  const again = page.waitForResponse(`**/api/maker/games/${d.id}/preview`);
  await page.getByRole('button', { name: 'Restart' }).click();
  await again;
  await expect(game.getByText('Taps: 0')).toBeVisible();
});

test('shows problems, logs, and completions', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const d = await draft(page, { 'game.tsx': source('Probe') });
  await page.goto(`/make/${d.id}`);
  const game = page.frameLocator('iframe');
  await game.getByRole('button', { name: 'Tap' }).click();
  await page.getByRole('button', { name: /Console/ }).click();
  await expect(page.getByLabel('Console output')).toContainText('tapped 1');

  await write(page, source('Probe').replace('s.count++;', 's.count++ +;'));
  await expect(page.getByText('Showing the last version that built')).toBeVisible();
  await expect(page.locator('.cm-lintRange-error')).toHaveCount(1);
  await page.getByRole('button', { name: '1 problem' }).click();
  await expect(page.locator('.ed-issues')).toContainText('game.tsx:8');

  // Fixing it keeps the moves already played.
  await write(page, source('Probe', 'Again'));
  await expect(game.getByRole('button', { name: 'Again' })).toBeVisible();
  await expect(game.getByText('Taps: 1')).toBeVisible();

  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('game.');
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('setup', {
    timeout: 15_000,
  });
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Add file' }).click();
  await page.getByLabel('New file name').fill('nope.exe');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText("aren't supported");
  await page.getByLabel('New file name').fill('rules.md');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await write(page, 'Tap **three** times.');
  await expect(page.locator('.ed-guide strong')).toHaveText('three');
});

test('publishes, versions, and remixes', async ({ page, baseURL, browser }) => {
  const author = await maker(page, baseURL!);
  const name = unique('Game');
  const d = await draft(page, {
    'game.tsx': source(name),
    'game.test.ts': `import { expect, it } from 'vitest';\nit('works', () => expect(1).toBe(2));\n`,
  });
  await page.goto(`/make/${d.id}`);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('button', { name: 'Publish game' }).click();
  await expect(page.getByText('Fix these problems')).toBeVisible();
  await page.locator('.ed-panel .ed-issues button').click();
  await write(
    page,
    `import { expect, it } from 'vitest';\nit('works', () => expect(1).toBe(1));\n`,
  );
  await page.getByLabel(/What changed/).fill('First cut');
  await page.getByRole('button', { name: 'Publish game' }).click();
  await expect(page.getByText(`Version 1 of ${name} is live.`)).toBeVisible();

  await page.getByRole('button', { name: 'game.tsx' }).click();
  await write(page, source(name, 'Second'));
  await page.getByRole('button', { name: 'Close panel' }).click();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('button', { name: 'Publish update' }).click();
  await expect(page.getByText(`Version 2 of ${name} is live.`)).toBeVisible();

  await page.getByRole('button', { name: 'Versions' }).click();
  await expect(page.getByText('First cut')).toBeVisible();
  await page.getByRole('button', { name: 'Make live' }).click();
  await expect(page.locator('.ed-versions li').nth(1)).toContainText('Live');
  await page.getByRole('button', { name: 'Copy to draft' }).nth(1).click();
  await expect(page.locator('.cm-content')).not.toContainText('Second');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.cm-content')).toContainText('Second');

  await page.goto(`/play/${name.toLowerCase()}`);
  await openPanel(page);
  await expect(page.getByRole('link', { name: 'Edit' })).toBeVisible();

  await list(page.request, name.toLowerCase());
  const other = await (await browser.newContext({ baseURL })).newPage();
  await maker(other, baseURL!);
  await other.goto(`/play/${name.toLowerCase()}`);
  await openPanel(other);
  await other.getByRole('button', { name: 'Remix' }).click();
  await other.getByRole('button', { name: 'Start remixing' }).click();
  await other.getByRole('button', { name: 'Publish', exact: true }).click();
  await other.getByRole('button', { name: 'Publish game' }).click();
  await other.getByRole('link', { name: `Play ${name}` }).click();
  await openPanel(other);
  await expect(other.getByText('Remixed from')).toBeVisible();
  await expect(other.locator('.kv', { hasText: 'Remixed from' })).toContainText(author);
  const [mine] = await (await other.request.get('/api/maker/games')).json();
  await other.request.post(`/api/maker/games/${mine.id}/delete`, { data: {} });
  await other.context().close();
});

test('keeps open matches and resets leaderboards on publish @phone', async ({
  page,
  baseURL,
  browser,
}) => {
  await maker(page, baseURL!);
  const name = unique('Ranked');
  const slug = name.toLowerCase();
  const scored = (points: number, label: string, more = '') =>
    source(name, label).replace(
      'setup:',
      `${more} boards: { best: { title: 'Best', score: () => ${points} } },\n  setup:`,
    );
  const d = await draft(page, { 'game.tsx': scored(10, 'Old') });
  const at = `/api/maker/games/${d.id}`;
  await page.request.post(`${at}/publish`, { data: { seq: 1 } });

  const other = await (await browser.newContext({ baseURL })).newPage();
  await signIn(other.request, unique('pl'));
  await invite(page, slug, other.request);
  const game = other.frameLocator('iframe');
  const tap = async (label: string, from: number, to: number) => {
    for (let i = from; i <= to; i++) {
      await game.getByRole('button', { name: label }).click();
      if (i < 3) await expect(game.getByText(`Taps: ${i}`)).toBeVisible();
    }
  };
  await other.goto(`/play/${slug}`);
  await startGame(other);
  await tap('Old', 1, 1);

  await page.request.post(at, { data: { seq: 1, files: { 'game.tsx': scored(20, 'New') } } });
  await page.goto(`/make/${d.id}`);
  const open = page.getByRole('button', { name: 'Publish', exact: true });
  const fresh = page.getByRole('switch', { name: 'Start leaderboards fresh' });
  await open.click();
  await expect(fresh).not.toBeChecked();
  await page.getByRole('button', { name: 'Publish update' }).click();
  await expect(page.getByText(`Version 2 of ${name} is live.`)).toBeVisible();

  // The match in progress resumes on the old version and still counts.
  await other.reload();
  await expect(game.getByText('Taps: 1')).toBeVisible();
  await tap('Old', 2, 3);
  await expect(other.getByRole('link', { name: /#1 of 1/ })).toContainText('10');

  // With nothing else changed, a reset alone can be published.
  await page.getByRole('button', { name: 'Close panel' }).click();
  await open.click();
  const update = page.getByRole('button', { name: 'Publish update' });
  await expect(update).toBeDisabled();
  await fresh.check();
  await expect(page.getByText('Every leaderboard of this game empties')).toBeVisible();
  expect(await fits(page)).toBe(true);
  await update.click();
  await expect(page.getByText('Its leaderboards started fresh.')).toBeVisible();
  await page.getByRole('button', { name: 'Versions' }).click();
  await expect(page.locator('.ed-versions li').first()).toContainText('Leaderboards started fresh');

  await other.goto(`/boards/${slug}`);
  await expect(other.getByText('No results yet')).toBeVisible();
  await other.goto(`/play/${slug}`);
  await startGame(other);
  await tap('New', 1, 3);
  await expect(other.getByRole('link', { name: /#1 of 1/ })).toContainText('20');
  await other.context().close();

  // Games fed by their maker lead to the content editor.
  await page.request.post(at, {
    data: {
      seq: 2,
      files: { 'game.tsx': scored(20, 'New', "daily: { content: 'authored' },") },
    },
  });
  await page.reload();
  await open.click();
  await expect(fresh).toBeVisible();
  await update.click();
  await page.getByRole('link', { name: 'Add daily content' }).click();
  await expect(page).toHaveURL(`/boards/${slug}/content`);
  await expect(page.getByRole('heading', { name: 'Daily content' })).toBeVisible();
});

test('resolves conflicting edits and reports missing drafts', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  await page.goto('/make/missing');
  await expect(page.getByText('That game was not found')).toBeVisible();

  const d = await draft(page, { 'game.tsx': 'export const game = 1;' });
  await page.goto(`/make/${d.id}`);
  await expect(page.getByRole('heading', { name: "The game didn't build" })).toBeVisible();
  await page.request.post(`/api/maker/games/${d.id}`, {
    data: { seq: d.seq, files: { 'game.tsx': source('Theirs') } },
  });
  await write(page, source('Mine'));
  await page.getByRole('button', { name: 'Load theirs' }).click();
  await expect(page.locator('.cm-content')).toContainText('Theirs');
});

test('manages CLI tokens @phone', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  await page.goto('/make/tokens');
  await expect(page.getByText('No tokens yet.')).toBeVisible();
  await page.getByLabel('Name').fill('Laptop');
  await pick(page.getByLabel('Allowed to'), 'publish');
  await page.getByRole('button', { name: 'Create token' }).click();
  const token = await page.getByLabel('Token', { exact: true }).inputValue();
  const api = await request.newContext({
    baseURL,
    extraHTTPHeaders: { authorization: `Bearer ${token}` },
  });
  expect((await (await api.get('/api/maker/me')).json()).scope).toBe('publish');
  expect(await fits(page)).toBe(true);
  await page.getByRole('button', { name: 'Revoke Laptop' }).click();
  await expect(page.getByText('No tokens yet.')).toBeVisible();
  expect((await api.get('/api/maker/me')).status()).toBe(401);
  await api.dispose();
});

test('zolvery dev edits a local folder', async ({ page }) => {
  const dir = await mkdtemp(join(tmpdir(), 'zolvery-e2e-'));
  await writeFile(join(dir, 'game.tsx'), source('Local'));
  const cli = spawn(process.execPath, [resolve('dist/cli.mjs'), 'dev', dir, '--port', '0']);
  try {
    const url = await new Promise<string>((ok, no) => {
      cli.stdout.on('data', (b) => {
        const m = /(http:\S+)/.exec(String(b));
        if (m) ok(m[1]);
      });
      cli.once('exit', () => no(new Error('zolvery dev exited')));
    });
    await page.goto(url);
    const game = page.frameLocator('iframe');
    await expect(game.getByRole('button', { name: 'Tap' })).toBeVisible();
    await writeFile(join(dir, 'game.tsx'), source('Local', 'Outside'));
    await expect(game.getByRole('button', { name: 'Outside' })).toBeVisible();
    await write(page, source('Local', 'Inside'));
    await expect.poll(() => readFile(join(dir, 'game.tsx'), 'utf8')).toContain('Inside');
  } finally {
    cli.kill();
    await rm(dir, { recursive: true, force: true });
  }
});

test('warns before a changed board order starts that board fresh', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const name = unique('Order');
  const ranked = (order: string) => ({
    'game.tsx': source(name).replace(
      'setup:',
      `boards: { best: { title: 'Best', order: '${order}', score: () => 5 } },\n  setup:`,
    ),
  });
  const d = await draft(page, ranked('desc'));
  const at = `/api/maker/games/${d.id}`;
  await page.request.post(`${at}/publish`, { data: { seq: 1 } });
  await page.request.post(at, { data: { seq: 1, files: ranked('asc') } });
  await page.goto(`/make/${d.id}`);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Best starts fresh because its order changed.')).toBeVisible();
  await page.getByRole('button', { name: 'Publish update' }).click();
  await expect(page.getByText('Best started fresh because its order changed.')).toBeVisible();

  await page.getByRole('button', { name: 'Versions' }).click();
  await page.getByRole('button', { name: 'Make live' }).click();
  await expect(page.getByText('Best starts fresh because its order changed.')).toBeVisible();
  await page.getByRole('button', { name: 'Make live anyway' }).click();
  await expect(page.getByText('Best started fresh because its order changed.')).toBeVisible();
});
