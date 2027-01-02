import { readFileSync } from 'node:fs';
import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { signIn, unique } from './people';

const up = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

function parts(page: Page) {
  const game = page.frameLocator('iframe');
  const tray = game.getByRole('group', { name: 'Word tiles' }).getByRole('button');
  const placed = game.getByRole('group', { name: 'Your note' }).getByRole('button');
  return {
    game,
    tray,
    placed,
    status: game.getByRole('status'),
    post: game.getByRole('button', { name: 'Post note' }),
    done: game.locator('figure'),
  };
}

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/note-on-the-fridge?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const p = parts(page);
  await expect(p.tray).toHaveCount(30);
  const overflow = await p.game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const words = await p.tray.allTextContents();
  const prompt = (await p.game.getByRole('heading').textContent())!;
  return { ...p, words, prompt, errors };
}

async function write(game: FrameLocator, words: string[]) {
  const tray = game.getByRole('group', { name: 'Word tiles' });
  for (const w of words) await tray.getByRole('button', { name: w, exact: true }).click();
}

async function drag(page: Page, from: Locator, to: Locator) {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
}

test('writes a practice note in Note on the Fridge @phone', async ({ page }) => {
  const { game, tray, placed, status, post, done, words, prompt, errors } = await open(page);
  const [a, b, c] = words.slice(20, 23);
  await expect(post).toBeDisabled();
  await expect(status).toContainText('3 to 12 tiles');
  const top = () => tray.first().evaluate((el) => el.getBoundingClientRect().top);
  const before = await top();

  await write(game, [a, b]);
  await expect(status).toHaveText('1 tile more to go.');
  await expect(placed).toHaveText([up(a), b]);
  await game.getByRole('button', { name: 'period' }).click();
  await write(game, [c, c]);
  await expect(placed).toHaveText([up(a), `${b}.`, up(c), c]);
  expect(await top()).toBe(before);

  await placed.nth(3).click();
  await expect(placed).toHaveCount(3);
  await game.getByRole('button', { name: 'Clear' }).click();
  await expect(placed).toHaveCount(0);
  await game.getByRole('button', { name: 'Undo' }).click();
  await expect(placed).toHaveCount(3);

  await game.getByRole('button', { name: 'question mark' }).click();
  await post.click();
  await expect(page.getByText('Practice note finished')).toBeVisible();
  await expect(done).toContainText(`${up(a)} ${b}. ${up(c)}?`);
  await expect(done).toContainText(prompt);

  const others = game.getByRole('region', { name: 'Other notes' }).getByRole('button');
  await expect(others).toHaveCount(3);
  await others.first().click();
  await expect(game.getByRole('img', { name: /^Your favorite/ })).toBeVisible();
  await expect(others).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('stops at twelve tiles in Note on the Fridge', async ({ page }) => {
  const { tray, placed, status, words } = await open(page);
  const short = words.indexOf([...words].sort((x, y) => x.length - y.length)[0]);
  for (let i = 0; i < 13; i++) await tray.nth(short).click();
  await expect(placed).toHaveCount(12);
  await expect(status).toContainText('holds 12 tiles');
});

test('reorders and keeps a daily draft in Note on the Fridge', async ({ page }) => {
  await signIn(page.request, unique('nf'));
  const { game, tray, placed, post, done, words, errors } = await open(page, 'daily');
  const [a, b, c] = words.slice(20, 23);
  await write(game, [a, b]);
  await drag(page, tray.nth(22), placed.nth(1));
  await expect(placed).toHaveText([up(a), c, b]);
  await drag(page, placed.nth(0), placed.nth(2));
  await expect(placed).toHaveText([up(c), b, a]);
  await drag(page, placed.nth(1), tray.nth(5));
  await expect(placed).toHaveText([up(c), a]);

  await tray.nth(21).focus();
  await page.keyboard.press('Enter');
  await expect(placed).toHaveText([up(c), a, b]);
  await placed.nth(2).focus();
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(placed).toHaveText([up(c), b, a]);
  await expect(placed.nth(1)).toBeFocused();
  await page.keyboard.press('!');
  await expect(placed.nth(2)).toHaveText(`${a}!`);

  await expect
    .poll(() => page.evaluate(() => Object.values(localStorage).join(' ')))
    .toContain('[20,"!"]');
  await page.reload();
  await expect(placed).toHaveText([up(c), b, `${a}!`]);
  await post.click();
  await expect(page.getByText('Note posted')).toBeVisible();
  await expect(done).toContainText(`${up(c)} ${b} ${a}!`);
  await expect(game.getByRole('region', { name: 'Other notes' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('plays the daily Note on the Fridge without an account', async ({ page }) => {
  const { game, post, words, errors } = await open(page, 'daily');
  await expect(page.getByText('One attempt a day')).toBeVisible();
  await write(game, words.slice(0, 3));
  await post.click();
  await expect(page.getByText('Note posted')).toBeVisible();
  await expect(page.getByText('Only you can see this entry.')).toBeVisible();
  expect(errors).toEqual([]);
});

const [prompt, list, ...examples] = readFileSync('games/note-on-the-fridge/notes.txt', 'utf8')
  .split('\n\n')[0]
  .split('\n');
const today = { prompt, tiles: list.split(', '), examples };
const pieces = (text: string) =>
  text.split(' ').map((w) => {
    const mark = /[,.?!]$/.test(w) ? w.slice(-1) : '';
    return [today.tiles.indexOf(mark ? w.slice(0, -1) : w), mark];
  });

test.describe('judging', () => {
  let s: Awaited<ReturnType<typeof boardsServer>>;
  test.beforeAll(async () => {
    s = await boardsServer();
  });
  test.afterAll(() => s?.close());

  test('judges other notes in Note on the Fridge @phone', async ({ page }) => {
    const slug = await s.real('note-on-the-fridge');
    await s.content(slug, today);
    const rivals = ['I brought the vacuum.', 'Please keep the door.', 'Your nap was loud!'];
    for (const [i, r] of rivals.entries())
      await s.moves(slug, `p${i}`, [
        ['submit', pieces(r.replace(/^[PY]/, (l) => l.toLowerCase()))],
      ]);

    await page.context().addCookies([await s.cookie('ann')]);
    await page.goto(`${s.url}/play/${slug}?mode=daily`);
    const { game, post, done } = parts(page);
    await write(game, ['sorry', 'about', 'the', 'tuna']);
    await post.click();
    await expect(page.getByText('Note posted')).toBeVisible();
    await expect(done).toContainText(prompt);

    const ballot = page.getByRole('region', { name: 'Which note is your favorite?' });
    const cards = ballot.getByRole('article');
    await expect(cards).toHaveCount(3);
    for (const r of rivals) await expect(ballot).toContainText(r);
    for (let i = 1; i <= 3; i++) {
      await expect(ballot.getByRole('status')).toHaveText(`${i} of 3`);
      await expect(cards).toHaveCount(3);
      await expect(ballot).not.toContainText(/example/i);
      await ballot.getByRole('button', { name: 'Pick entry 2' }).click();
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
  });
});
