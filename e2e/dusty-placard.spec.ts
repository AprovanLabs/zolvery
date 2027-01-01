import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { signIn, unique } from './people';

const LABEL = 'Ceremonial throne for a very small and grumpy monarch';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/dusty-placard?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const field = game.getByRole('textbox', { name: 'Your label' });
  await expect(field).toBeVisible();
  const name = (await game.getByRole('heading').textContent())!;
  await expect(game.getByRole('img', { name, exact: true })).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return {
    game,
    field,
    name,
    errors,
    status: game.getByRole('status'),
    hang: game.getByRole('button', { name: 'Hang label' }),
  };
}

test('writes a practice label in Dusty Placard @phone', async ({ page }) => {
  const { game, field, name, errors, status, hang } = await open(page);
  await expect(hang).toBeDisabled();
  await expect(status).toContainText('baffled curator');

  await game.getByRole('button', { name: 'Idea' }).click();
  const idea = (await status.textContent())!;
  expect(idea).toMatch(/\?$/);
  await game.getByRole('button', { name: 'Another' }).click();
  await expect(status).not.toHaveText(idea);

  await field.fill('Ancient');
  await expect(status).toHaveText('2 words more to go.');
  await field.fill(`Probably a ${name} of sorts`);
  await expect(status).toContainText('never heard of');
  await field.fill(Array(17).fill('old').join(' '));
  await expect(status).toHaveText('Trim 2 words');
  await expect(hang).toBeDisabled();

  await field.fill(LABEL);
  await expect(game.getByRole('img', { name: '9 of 15 words' })).toBeVisible();
  await hang.click();
  await expect(page.getByText('Practice label hung')).toBeVisible();
  await expect(game.getByText(LABEL)).toBeVisible();

  const others = game.getByRole('region', { name: 'Other labels' }).getByRole('button');
  await expect(others).toHaveCount(3);
  await others.first().click();
  const chosen = game.getByRole('img', { name: /^Your favorite/ });
  await expect(chosen).toBeVisible();
  await expect(others).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('hangs a daily label in Dusty Placard by keyboard', async ({ page }) => {
  await signIn(page.request, unique('dp'));
  const { game, field, errors, status, hang } = await open(page, 'daily');
  await field.fill(LABEL.toLowerCase());
  await expect(status).toContainText('Ready to hang');
  await field.press('Enter');
  await expect(hang).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Label hung')).toBeVisible();
  await expect(game.locator('figure').getByText(LABEL)).toBeVisible();
  await expect(game.getByRole('region', { name: 'Other labels' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('plays the daily Dusty Placard without an account', async ({ page }) => {
  const { game, field, errors, hang } = await open(page, 'daily');
  await expect(game.getByText('Unearthed 1,000 years from now')).toBeVisible();
  await field.fill(LABEL);
  await hang.click();
  await expect(page.getByText('Label hung')).toBeVisible();
  await expect(game.locator('figure').getByText(LABEL)).toBeVisible();
  await expect(page.getByText('Only you can see this entry.')).toBeVisible();
  expect(errors).toEqual([]);
});

const exhibit = (i: string) =>
  JSON.parse(readFileSync(`games/dusty-placard/data/days/${i}.json`, 'utf8'));

test.describe('judging', () => {
  let s: Awaited<ReturnType<typeof boardsServer>>;
  test.beforeAll(async () => {
    s = await boardsServer();
  });
  test.afterAll(() => s?.close());

  test('judges other labels and reads results in Dusty Placard @phone', async ({ page }) => {
    const slug = await s.real('dusty-placard');
    // This server loads no data files, so today's object is supplied.
    const today = exhibit('032');
    await s.content(slug, today);
    const rivals = [
      'Pocket dragon for timid clerks',
      'Iron jaw of a polite wolf',
      'Tiny drawbridge for ants',
    ];
    for (const [i, r] of rivals.entries()) await s.moves(slug, `p${i}`, [['submit', r]]);

    const day = s.finished(slug, 'today');
    const past = exhibit('033');
    const prompt = { title: past.name, scene: past.scene };
    for (let i = 0; i < 6; i++)
      await s.put(slug, 'today', `p${i}`, `Admiral of bath fleet number ${i}`, { day, prompt });
    for (let i = 0; i < 6; i++) await s.rate(slug, 'today', `j${i}`, () => 0, 4, day);

    await page.context().addCookies([await s.cookie('ann')]);
    await page.goto(`${s.url}/play/${slug}?mode=daily`);
    const game = page.frameLocator('iframe');
    await game.getByRole('textbox', { name: 'Your label' }).fill(LABEL);
    await game.getByRole('button', { name: 'Hang label' }).click();
    await expect(page.getByText('Label hung')).toBeVisible();
    await expect(game.getByRole('img', { name: today.name })).toBeVisible();

    const ballot = page.getByRole('region', { name: 'Which label is funniest?' });
    await expect(ballot.getByRole('article')).toHaveCount(3);
    for (const r of rivals) await expect(ballot).toContainText(r);
    await expect(ballot.getByRole('status')).toHaveText('1 of 3');
    await ballot.getByRole('button', { name: 'Pick entry 2' }).click();
    await expect(ballot.getByRole('status')).toHaveText('2 of 3');
    await expect(ballot).not.toContainText(rivals[0]);
    await expect(ballot.getByRole('article')).toHaveCount(3);
    await expect(ballot.getByText('Example')).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);

    await page.goto(`${s.url}/boards/${slug}`);
    await expect(page.getByRole('img', { name: past.name })).toBeVisible();
    const rows = page.getByRole('list', { name: 'Best labels' }).getByRole('listitem');
    await expect(rows).toHaveCount(6);
    await expect(rows.first()).toContainText(/^1.*Picked \d+ of \d+Admiral of bath fleet/);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
  });
});

test('gives a lone player three full ballots in Dusty Placard', async ({ page }) => {
  const s = await boardsServer();
  try {
    const slug = await s.real('dusty-placard');
    const today = exhibit('032');
    await s.content(slug, today);
    await page.context().addCookies([await s.cookie('ann')]);
    await page.goto(`${s.url}/play/${slug}?mode=daily`);
    const game = page.frameLocator('iframe');
    await game.getByRole('textbox', { name: 'Your label' }).fill(LABEL);
    await game.getByRole('button', { name: 'Hang label' }).click();

    const ballot = page.getByRole('region', { name: 'Which label is funniest?' });
    const cards = ballot.getByRole('article');
    const seen = new Set<string>();
    for (let i = 1; i <= 3; i++) {
      await expect(ballot.getByRole('status')).toHaveText(`${i} of 3`);
      await expect(cards).toHaveCount(3);
      await expect(ballot).not.toContainText(/example/i);
      for (const text of await cards.allTextContents()) {
        const label = today.examples.find((e: string) => text.includes(e));
        expect(label).toBeTruthy();
        seen.add(label);
      }
      await ballot.getByRole('button', { name: 'Pick entry 1' }).click();
    }
    expect(seen.size).toBe(9);
    await expect(page.getByText("You've judged every entry so far.")).toBeVisible();
  } finally {
    await s.close();
  }
});
