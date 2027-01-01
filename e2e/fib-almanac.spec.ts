import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { addDays, type Json, platformDay } from 'zolvery/runtime';
import { boardsServer } from './boards-server';
import { agree, fits as pageFits, signIn, unique } from './people';

interface Q {
  id: string;
  ask: string;
  answer: string;
  fibs: string[];
  note: string;
}
const dir = 'games/fib-almanac/data/days';
const days = readdirSync(dir)
  .sort()
  .map((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as Q[]);
const all = new Map<string, Q>(days.flat().map((q) => [q.ask, q]));

async function open(page: Page, mode = 'local', at = '/play/fib-almanac') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${at}?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const heading = game.locator('.z-heading h2');
  await expect(heading).toBeVisible();
  const fits = async () =>
    expect(
      await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  await fits();
  const asked = async () => all.get((await heading.textContent())!)!;
  const option = (text: string) =>
    game.locator('button.f-option', { has: game.getByText(text, { exact: true }) });
  const button = (name: string) => game.getByRole('button', { name, exact: true });
  const status = game.getByRole('status');
  const field = game.getByRole('textbox', { name: 'Your fib' });
  /** Gives up on every question left and moves on to writing. */
  const pass = async (left = 3) => {
    for (let i = left; i > 0; i--) {
      await button('Show me').click();
      await button(i > 1 ? 'Next question' : 'Write your fib').click();
    }
    await expect(field).toBeVisible();
  };
  return { game, errors, heading, asked, option, button, fits, status, field, pass };
}

test('finds truths and writes a fib in Fib Almanac @phone', async ({ page }) => {
  const { game, errors, heading, asked, option, button, fits, status, field } = await open(page);
  let q = await asked();
  await option(q.answer).click();
  await expect(status).toContainText("That's the truth!");
  await expect(game.getByText(q.note)).toBeVisible();
  await fits();
  await button('Next question').click();
  await expect(heading).not.toHaveText(q.ask);
  q = await asked();
  await option(q.fibs[0]).click();
  await expect(status).toContainText('You fell for a fib.');
  await button('Next question').click();
  await button('Show me').click();
  await expect(status).toContainText("Here's the truth.");
  await button('Write your fib').click();

  await expect(field).toBeVisible();
  await fits();
  const first = await asked();
  await button('Swap question').click();
  await expect(heading).not.toHaveText(first.ask);
  await expect(button('Swap question')).toHaveCount(0);
  q = await asked();
  await field.fill(q.answer);
  await expect(status).toContainText('too close to the truth');
  await expect(button('Finish')).toBeDisabled();
  await field.fill(q.fibs[1]);
  await button('Finish').click();
  await expect(page.getByText('Found 1 of 3 truths')).toBeVisible();
  await expect(game.getByText(q.fibs[1], { exact: true })).toBeVisible();
  await fits();
  expect(errors).toEqual([]);
});

test('plays the daily Fib Almanac by keyboard', async ({ page }) => {
  await signIn(page.request, unique('fib'));
  const { game, heading, asked, status, field } = await open(page, 'daily');
  await heading.click();
  for (let i = 0; i < 3; i++) {
    await expect(status).toContainText('One answer is true');
    const q = await asked();
    const at = (await game.locator('.f-words').allTextContents()).indexOf(q.answer);
    await page.keyboard.press(String(at + 1));
    await expect(status).toContainText("That's the truth!");
    await page.keyboard.press('Enter');
  }
  await expect(field).toBeFocused();
  await page.keyboard.type((await asked()).fibs[2]);
  await expect(game.getByRole('button', { name: 'Send fib' })).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Found 3 of 3 truths')).toBeVisible();
  await expect(game.getByText(/fool tomorrow's players/)).toBeVisible();
});

test.describe("other players' fibs", () => {
  let s: Awaited<ReturnType<typeof boardsServer>>;
  test.beforeAll(async () => {
    s = await boardsServer();
  });
  test.afterAll(() => s?.close());

  const [today, yesterday, earlier] = days;
  const as = async (page: Page, name: string) => page.context().addCookies([await s.cookie(name)]);
  /** A copy of the game. The test server holds no data files, so it is given a day. */
  const fresh = async () => {
    const slug = await s.real('fib-almanac');
    await s.content(slug, today as unknown as Json);
    return slug;
  };
  const seed = (slug: string, name: string, q: Q, fib: string, day: string) =>
    s.put(
      slug,
      'today',
      name,
      {
        text: q.ask,
        lines: [`The fib: ${fib}`],
        preview: q.ask,
        reveal: `The truth: ${q.answer}`,
      },
      { secret: { q, fib } as unknown as Json, group: q.id, day },
    );
  const FIBS = ['Purple umbrellas', 'A singing walrus', 'Velvet trousers'];
  const seedYesterday = async (slug: string) => {
    for (const [i, fib] of FIBS.entries())
      await seed(slug, `writer${i}`, yesterday[i], fib, addDays(platformDay(), -1));
  };
  const fibFor = (q: Q) => FIBS[yesterday.indexOf(q)];

  test('judges fibs other players wrote and reads results @phone', async ({ page }) => {
    const slug = await fresh();
    await seedYesterday(slug);
    const past = s.finished(slug, 'today');
    for (const [i, q] of earlier.slice(0, 6).entries())
      await seed(slug, `writer${i}`, q, q.fibs[0], past);
    for (let i = 0; i < 8; i++)
      await s.rate(slug, 'today', `judge${i}`, (k) => (k === 0 || i % 3 === k ? 1 : 0), 99, past);

    await as(page, 'ann');
    const g = await open(page, 'daily', `${s.url}/play/${slug}`);
    const first = await g.asked();
    await g.option(fibFor(first)).click();
    await expect(g.status).toContainText("Another player's fib fooled you.");
    await expect(g.option(fibFor(first))).toContainText("Player's fib");
    await g.fits();
    await g.button('Next question').click();
    await expect(g.heading).not.toHaveText(first.ask);
    const second = await g.asked();
    await g.option(second.answer).click();
    await expect(g.option(fibFor(second))).toContainText("Player's fib");
    await g.button('Next question').click();
    await expect(g.heading).not.toHaveText(second.ask);
    await expect(g.option(fibFor(await g.asked()))).toBeVisible();
    await g.pass(1);

    const mine = await g.asked();
    await g.field.fill(mine.fibs[1]);
    await page.reload();
    await expect(g.field).toHaveValue(mine.fibs[1]);
    await g.button('Send fib').click();
    await expect(page.getByText('Found 1 of 3 truths')).toBeVisible();
    await expect(g.game.getByText(mine.ask)).toBeVisible();

    const after = page.getByRole('region', { name: "You're in" });
    await expect(after).toContainText('Your entry · Judging starts');
    await after.getByRole('button', { name: 'What you played (3)' }).click();
    const cards = after.getByRole('article');
    await expect(cards).toHaveCount(3);
    await expect(cards.filter({ hasText: fibFor(first) })).toContainText('Fooled you');
    await expect(cards.filter({ hasText: fibFor(second) })).not.toContainText('Fooled you');
    await expect(after).not.toContainText('The truth:');
    expect(await pageFits(page)).toBe(true);

    await page.goto(`${s.url}/boards/${slug}`);
    const rows = page.getByRole('list', { name: "Today's fibs" }).getByRole('listitem');
    await expect(rows).toHaveCount(6);
    const top = rows.first();
    await expect(top).toContainText(/Fooled \d+ of \d+/);
    const shown = (await top.textContent())!;
    const q = earlier.find((x) => shown.includes(x.ask))!;
    await expect(top).not.toContainText(q.fibs[0]);
    await top.getByRole('button', { name: 'Reveal' }).click();
    await expect(top).toContainText(`The fib: ${q.fibs[0]}`);
    await expect(top).toContainText(`The truth: ${q.answer}`);
    expect(await pageFits(page)).toBe(true);

    // The writer sees that someone played yesterday's fib.
    await as(page, `writer${yesterday.indexOf(first)}`);
    await page.goto(`${s.url}/boards/${slug}`);
    await page.getByRole('button', { name: 'This round', exact: true }).click();
    await expect(page.getByText(/Played once/)).toBeVisible();
    expect(g.errors).toEqual([]);
  });

  test('skips writing and still judges', async ({ page }) => {
    const slug = await fresh();
    await seedYesterday(slug);
    await as(page, 'bo');
    const g = await open(page, 'daily', `${s.url}/play/${slug}`);
    await g.pass();
    await g.button('Skip').click();
    await expect(g.status).toContainText("You can't add a fib later today.");
    await g.button('Yes, skip').click();
    await expect(g.game.getByText('No fib from you this time.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'What you played (3)' })).toBeVisible();
  });

  test('gives visitors house fibs and keeps theirs through sign-up', async ({ page }) => {
    const slug = await fresh();
    await seedYesterday(slug);
    const g = await open(page, 'daily', `${s.url}/play/${slug}`);
    for (let i = 0; i < 3; i++) {
      const q = await g.asked();
      expect(today).toContain(q);
      await g.option(q.answer).click();
      await expect(g.status).toContainText("That's the truth!");
      await expect(g.game.getByText("Player's fib")).toHaveCount(0);
      await g.button(i < 2 ? 'Next question' : 'Write your fib').click();
      await expect(g.heading).not.toHaveText(q.ask);
    }
    const mine = await g.asked();
    await g.field.fill(mine.fibs[0]);
    await g.button('Send fib').click();
    await expect(page.getByText('Found 3 of 3 truths')).toBeVisible();
    await page.getByRole('link', { name: 'Create a free account' }).click();
    await page.getByLabel('Test account').fill('newcomer');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByLabel('Display name').fill('newcomer');
    await agree(page);
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('region', { name: "You're in" })).toBeVisible();
    await expect(g.game.getByText(mine.fibs[0], { exact: true })).toBeVisible();
    expect(g.errors).toEqual([]);
  });

  test('plays one shared fib without an account @phone', async ({ page }) => {
    const slug = await s.real('fib-almanac');
    const [q] = earlier;
    const day = s.finished(slug, 'today');
    await seed(slug, 'mira', q, FIBS[0], day);
    for (const i of [0, 1]) await s.rate(slug, 'today', `judge${i}`, () => i, 1, day);
    await page.goto(`${s.url}/e/${await s.link(slug, 'today', 'mira', day)}`);
    await expect(page.getByText(q.ask)).toBeVisible();
    await expect(page.getByText(FIBS[0])).toHaveCount(0);
    await page.getByRole('link', { name: 'Try it' }).click();
    const game = page.frameLocator('iframe');
    await expect(game.locator('.z-heading h2')).toHaveText(q.ask);
    await game.locator('button.f-option', { hasText: FIBS[0] }).click();
    await expect(page.getByText('Missed the truth', { exact: true })).toBeVisible();
    await expect(page.getByText("mira's entry · Fooled 1 of 2")).toBeVisible();
    expect(await pageFits(page)).toBe(true);
    await page.getByRole('link', { name: 'Back to the entry' }).click();
    await expect(page.getByText(`The truth: ${q.answer}`)).toBeVisible();
  });
});
