import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { dayNumber, decodeDrawing } from 'zolvery';
import { type Json, platformDay } from 'zolvery/runtime';
import { type Day, entryOf, packLine } from '../games/twine-and-tacks/twine';
import { boardsServer } from './boards-server';
import { agree } from './people';

const dir = 'games/twine-and-tacks/data/days';
const days: Day[] = readdirSync(dir)
  .sort()
  .map((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')));
const dayOf = (day: string) => days[dayNumber(day) % days.length];
/** An example drawn backward, so the rules take it as a player's own. */
function reversed(d: string) {
  const p = decodeDrawing(d).strokes[0].points;
  const out: number[] = [];
  for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i], p[i + 1]);
  return packLine(out);
}

async function open(page: Page, url: string | null = '/play/twine-and-tacks?mode=local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (url) await page.goto(url);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const pad = game.getByRole('application', { name: /Drawing board/ });
  await expect(pad).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const button = (name: string) => game.getByRole('button', { name, exact: true });
  const status = game.getByRole('status');
  const caught = (n: number) =>
    expect(game.locator('.tt-pad')).toHaveAttribute('data-tacks', String(n));
  const box = (await pad.boundingBox())!;
  const tacks = await pad
    .locator('circle[r="8"]')
    .evaluateAll((all) =>
      all.map((c) => [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))]),
    );
  expect(tacks).toHaveLength(3);
  const at = ([x, y]: number[]) =>
    page.mouse.move(box.x + (x / 320) * box.width, box.y + (y / 320) * box.height, { steps: 6 });
  const draw = async (points: number[][]) => {
    await at(points[0]);
    await page.mouse.down();
    for (const p of points.slice(1)) await at(p);
    await page.mouse.up();
  };
  const subject = (await game.locator('.z-heading h2').textContent())!;
  const final = game.getByRole('img', { name: `Your drawing: ${subject}` });
  return { game, pad, button, status, caught, tacks, at, draw, subject, final, errors };
}

test('draws through three tacks and finishes @phone', async ({ page }) => {
  const g = await open(page);
  const finish = g.button('Finish');
  await expect(finish).toBeDisabled();
  await expect(finish).toBeInViewport();
  await expect(g.status).toContainText('one line through all three tacks');
  const before = await finish.boundingBox();

  // A line along the top edge misses every tack.
  await g.draw([
    [20, 10],
    [300, 10],
  ]);
  await expect(g.status).toContainText('misses 3 tacks');
  await expect(finish).toBeDisabled();

  await g.at(g.tacks[0]);
  await page.mouse.down();
  await g.at(g.tacks[1]);
  await g.caught(2);
  await expect(g.status).toContainText('One tack to go');
  await g.at(g.tacks[2]);
  await g.caught(3);
  await page.mouse.up();
  await expect(finish).toBeEnabled();
  expect(await finish.boundingBox()).toEqual(before);

  // A stray stroke leaves a finished line alone.
  await g.draw([
    [20, 10],
    [300, 10],
  ]);
  await expect(g.status).toContainText('Clear the board');
  await g.caught(3);

  await g.button('Clear').click();
  await g.caught(0);
  await g.button('Undo').click();
  await g.caught(3);

  await finish.click();
  await expect(page.getByText('Practice drawing finished')).toBeVisible();
  await expect(g.final).toBeVisible();
  await g.button('Play again').click();
  await g.button('Example 2').click();
  await expect(g.game.getByRole('img', { name: `Example 2: ${g.subject}` })).toBeVisible();
  await g.button('Example 2').click();
  await expect(g.final).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('pins the twine by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.pad.focus();
  for (let i = 1; i <= 3; i++) {
    await page.keyboard.press('t');
    await page.keyboard.press('Space');
    if (i > 1) await g.caught(i);
  }
  await expect(g.button('Finish')).toBeEnabled();
  await page.keyboard.press('Backspace');
  await g.caught(2);
  await page.keyboard.press('Control+z');
  await g.caught(0);
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('t');
    await page.keyboard.press('Enter');
  }
  await g.caught(3);
  await g.button('Finish').focus();
  await page.keyboard.press('Enter');
  await expect(g.final).toBeVisible();
  expect(g.errors).toEqual([]);
});

test.describe('with other players', () => {
  let s: Awaited<ReturnType<typeof boardsServer>>;
  test.beforeAll(async () => {
    s = await boardsServer();
  });
  test.afterAll(() => s?.close());

  const today = dayOf(platformDay());
  const seeded = async () => {
    const slug = await s.real('twine-and-tacks');
    // This server's catalog doesn't hand out data files.
    await s.content(slug, today as unknown as Json);
    await s.moves(slug, 'mira', [['submit', reversed(today.examples[0])]]);
    await s.moves(slug, 'theo', [['submit', reversed(today.examples[1])]]);
    return slug;
  };
  const ballotOf = (page: Page) =>
    page.getByRole('region', { name: 'Which drawing do you like better?' });

  test("submits a daily drawing, judges others', and reads results @phone", async ({ page }) => {
    const slug = await seeded();
    const past = s.finished(slug, 'today');
    const before = dayOf(past);
    for (let i = 0; i < 6; i++)
      await s.put(slug, 'today', `p${i}`, entryOf(before.examples[i % 4], before) as Json, {
        day: past,
        prompt: before.subject,
      });
    for (let i = 0; i < 6; i++) await s.rate(slug, 'today', `j${i}`, () => 0, 6, past);

    await page.context().addCookies([await s.cookie('ann')]);
    const g = await open(page, `${s.url}/play/${slug}?mode=daily`);
    await expect(g.game.getByText("Today's subject")).toBeVisible();
    expect(g.subject).toBe(today.subject);
    await g.draw([...g.tacks, g.tacks[0]]);
    await expect(g.status).toContainText('one entry a day');
    await page.reload();
    await g.caught(3);
    await g.button('Submit').click();
    await expect(page.getByText('Drawing submitted')).toBeVisible();
    await expect(g.final).toBeVisible();
    await expect(g.game.getByRole('heading', { name: today.subject })).toBeVisible();
    await expect(g.button('Example 1')).toHaveCount(0);

    const ballot = ballotOf(page);
    await expect(ballot.getByRole('img', { name: `Drawing: ${today.subject}` })).toHaveCount(2);
    await expect(ballot.getByText('Example')).toHaveCount(0);
    await expect(ballot.getByRole('button', { name: 'Play again' })).toHaveCount(2);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await ballot.getByRole('button', { name: 'Pick entry 1' }).click();
    await expect(ballot.getByRole('status')).toHaveText('2 of 3');
    await expect(ballot.getByRole('img', { name: `Drawing: ${today.subject}` })).toHaveCount(2);
    await expect(ballot.getByText('Example')).toHaveCount(0);
    await ballot.getByRole('button', { name: 'Pick entry 2' }).click();
    await expect(ballot.getByRole('status')).toHaveText('3 of 3');
    await ballot.getByRole('button', { name: 'Pick entry 1' }).click();
    await expect(page.getByText("You've judged 3.")).toBeVisible();

    await page.getByRole('link', { name: 'See results' }).click();
    await expect(page.getByText(before.subject, { exact: true })).toBeVisible();
    const rows = page.getByRole('list', { name: "Today's drawings" }).getByRole('listitem');
    await expect(rows).toHaveCount(6);
    await expect(rows.first()).toContainText(/^1.*Picked \d+ of \d+/);
    await expect(
      rows.first().getByRole('img', { name: `Drawing: ${before.subject}` }),
    ).toBeVisible();
    expect(g.errors).toEqual([]);
  });

  test('keeps a signed-out drawing until its maker signs up', async ({ page }) => {
    const slug = await seeded();
    await page.goto(`${s.url}/play/${slug}`);
    await page.getByRole('button', { name: "Play today's game" }).click();
    const g = await open(page, null);
    expect(g.subject).toBe(today.subject);
    await g.draw([...g.tacks, g.tacks[0]]);
    await g.button('Submit').click();
    await expect(g.final).toBeVisible();
    await expect(page.getByText('Only you can see this entry.')).toBeVisible();
    await expect(ballotOf(page)).toHaveCount(0);

    await page.getByRole('link', { name: 'Create a free account' }).click();
    await page.getByLabel('Test account').fill('newcomer');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByLabel('Display name').fill('newcomer');
    await agree(page);
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(g.final).toBeVisible();
    await expect(ballotOf(page).getByRole('button', { name: 'Pick entry 1' })).toBeVisible();
    expect(g.errors).toEqual([]);
  });
});
