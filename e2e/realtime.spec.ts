import { expect, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { maker } from './people';

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer();
});
test.afterAll(() => s?.close());

const signIn = async (page: Page, name: string) =>
  page.context().addCookies([await s.cookie(name)]);

const begun = (page: Page) => page.waitForResponse((r) => r.url().endsWith('/begin'));

test('plays a ranked run of Hop @phone', async ({ page, isMobile }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const slug = await s.real('hop');
  await signIn(page, 'ann');
  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  const game = page.frameLocator('iframe');
  await expect(page.getByText('Attempt 1 of 3')).toBeVisible();
  await expect(game.getByText('Everyone runs the same course today.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const start = game.getByRole('button', { name: 'Start running' });
  const began = begun(page);
  if (isMobile) await start.tap();
  else {
    await expect(page.locator('iframe')).toBeFocused();
    await page.keyboard.press('Space');
  }
  await began;
  await expect(game.getByRole('img', { name: '3 stars' })).toBeVisible();
  if (isMobile) await game.getByRole('button', { name: 'Jump' }).tap();
  else await page.keyboard.press('Space');

  const saved = page.waitForResponse((r) => r.url().endsWith('/replay'), { timeout: 20_000 });
  const reply = await saved;
  expect(reply.status()).toBe(200);
  expect(reply.request().postDataJSON().inputs[0][1]).toBe('down');
  await expect(page.getByText(/\d+ points in \d+ m/)).toBeVisible();
  await expect(page.getByRole('link', { name: /#1 of 1/ })).toBeVisible();
  await expect(page.getByText('2 attempts left')).toBeVisible();

  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(page.getByText('Attempt 2 of 3')).toBeVisible();
  await expect(game.getByRole('button', { name: 'Start running' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('practices Hop as a guest and pauses when left', async ({ page }) => {
  await page.goto('/play/hop?mode=local');
  const game = page.frameLocator('iframe');
  await game.getByRole('button', { name: 'Start running' }).click();
  await expect(game.getByRole('button', { name: 'Jump' })).toBeVisible();
  const resume = game.getByRole('button', { name: 'Resume' });
  const start = game.getByRole('button', { name: 'Start running' });
  // Leaving before the first step only returns to the start.
  await expect(async () => {
    if (await start.isVisible()) await start.click();
    await game.locator('body').evaluate(() => dispatchEvent(new Event('blur')));
    await expect(resume).toBeVisible({ timeout: 500 });
  }).toPass();
  await resume.click();
  await expect(page.getByText(/\d+ points in \d+ m/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(game.getByRole('button', { name: 'Start running' })).toBeVisible();
});

test('spends attempts on runs left early', async ({ page }) => {
  const slug = s.add('dash');
  await signIn(page, 'bob');
  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  const game = page.frameLocator('iframe');
  for (const n of [1, 2]) {
    await expect(page.getByText(`Attempt ${n} of 2`)).toBeVisible();
    const began = begun(page);
    await game.getByRole('button', { name: 'Go' }).click();
    await began;
    await page.reload();
  }
  await expect(page.getByText('This run ended early')).toBeVisible();
  await expect(page.getByText('Next game in')).toBeVisible();
  await page.getByRole('button', { name: 'Play another ranked game' }).click();
  await expect(page).toHaveURL(/mode=ranked/);
});

test('keeps a run until the server takes it', async ({ page }) => {
  const slug = s.add('dash');
  await signIn(page, 'cy');
  let down = true;
  await page.route('**/replay', (r) =>
    down ? r.fulfill({ status: 503, json: { error: 'The server is busy' } }) : r.continue(),
  );
  await page.goto(`${s.url}/play/${slug}?mode=ranked`);
  const game = page.frameLocator('iframe');
  await game.getByRole('button', { name: 'Go' }).click();
  await game.getByRole('button', { name: 'Dash' }).click();
  await expect(game.getByText('Dashes: 1')).toBeVisible();
  await game.getByRole('button', { name: 'Dash' }).click();
  await expect(game.getByRole('alert')).toContainText('The server is busy', { timeout: 15_000 });
  down = false;
  await game.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Dashed')).toBeVisible();
});

test('checks a real-time game across engines in the editor', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const made: string[] = [];
  const make = async (code: string) => {
    const r = await page.request.post('/api/maker/games', {
      data: { files: { 'game.tsx': code } },
    });
    const { id } = await r.json();
    made.push(id);
    await page.goto(`/make/${id}`);
    await expect(page.frameLocator('iframe').getByRole('button', { name: 'Go' })).toBeVisible();
    await page.getByRole('button', { name: 'Check' }).click();
  };
  try {
    await make(s.dash);
    await expect(page.getByText('701 steps match')).toBeVisible({ timeout: 15_000 });
    await make(`let kept = 0;${s.dash.replace('s.t++;', 's.t++; s.x = ++kept;')}`);
    await expect(page.getByText(/plays out differently/).first()).toBeVisible({ timeout: 15_000 });
  } finally {
    for (const id of made) await page.request.post(`/api/maker/games/${id}/delete`, { data: {} });
  }
});
