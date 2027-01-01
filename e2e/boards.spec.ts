import { expect, type Page, test } from '@playwright/test';
import { platformDay } from 'zolvery/runtime';
import { CATEGORIES } from '../games/yacht-dice/sheet';
import { boardsServer } from './boards-server';
import { agree, closePanel, openPanel, pick, startGame, toSetup } from './people';

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer();
});
test.afterAll(() => s?.close());

const signIn = async (page: Page, name: string) =>
  page.context().addCookies([await s.cookie(name)]);
const today = (page: Page) => page.getByRole('button', { name: "Play today's game" }).click();
async function bank(page: Page, rounds = 3) {
  const game = page.frameLocator('iframe');
  for (let i = 0; i < rounds; i++) {
    const left = await game.getByText(/^Round/).textContent();
    await game.getByRole('button', { name: /^Bank/ }).click();
    await expect(game.getByText(left!)).toHaveCount(0);
  }
}

test('plays the daily match and an ordinary ranked one @phone', async ({ page }) => {
  const slug = s.add('dice');
  for (let i = 0; i < 9; i++) await s.score(slug, 'today', `p${i}`, 200 - i);
  await signIn(page, 'ann');
  await page.goto(`${s.url}/play/${slug}`);
  await today(page);

  await bank(page, 1);
  await page.reload();
  await expect(page.frameLocator('iframe').getByText('Round 2 of 3')).toBeVisible();
  await expect(page.getByText('One attempt a day')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restart' })).toHaveCount(0);

  await bank(page, 2);
  await expect(page.getByText(/^Banked/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play again' })).toHaveCount(0);
  await expect(page.getByText('Next game in')).toBeVisible();
  await expect(page.getByRole('link', { name: /#10 of 10/ })).toBeVisible();
  await openPanel(page);
  const rows = page.getByRole('list', { name: 'Today' }).getByRole('listitem');
  await expect(rows).toHaveCount(7);
  await expect(rows.last()).toContainText(/^10.*You/);

  await closePanel(page);
  await page.getByRole('button', { name: 'Play another ranked game' }).click();
  await expect(page).toHaveURL(/mode=ranked/);
  await openPanel(page);
  await expect(page.getByRole('button', { name: 'All time' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Total' }).click();
  await expect(page.getByText('No results yet')).toBeVisible();
  await closePanel(page);
  await bank(page);
  await openPanel(page);
  await expect(page.getByRole('list', { name: 'Total' })).toContainText('You');
  await closePanel(page);
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(page.frameLocator('iframe').getByText('Round 1 of 3')).toBeVisible();

  await toSetup(page);
  await expect(page.getByText('Done for today')).toBeVisible();
  await page.getByRole('button', { name: 'See your result' }).click();
  await expect(page.getByText(/^Banked/)).toBeVisible();

  s.add('dice', 'Other Dice');
  await toSetup(page);
  await page.getByRole('link', { name: 'Games', exact: true }).click();
  await expect(page.getByText('#10 today')).toHaveCount(1);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByLabel('Search games').fill('Lucky');
  await expect(page.getByText('#10 today')).toBeVisible();

  await page.goto(`${s.url}/players/${await s.id('ann')}`);
  const played = page.getByRole('link', { name: /Lucky Five/ });
  await expect(played).toHaveCount(2);
  await expect(played.first()).toContainText('Banked');
});

test('draws an empty board and marks the own row flat @phone', async ({ page }) => {
  const slug = s.add('dice');
  await signIn(page, 'ann');
  await page.goto(`${s.url}/play/${slug}?mode=local`);
  const panel = await openPanel(page);
  const empty = panel.getByRole('status').filter({ hasText: 'No results yet' });
  await expect(empty).toContainText("This game isn't ranked.");
  await expect(panel.getByText("This game isn't ranked.")).toHaveCount(1);
  await empty.getByRole('button', { name: "Play today's game" }).click();
  await expect(page.getByText('One attempt a day')).toBeVisible();

  await s.score(slug, 'today', 'mira', 50);
  await s.score(slug, 'today', 'ann', 40);
  await openPanel(page);
  const mine = panel.getByRole('listitem').filter({ hasText: 'You' });
  await expect(mine).toHaveAttribute('aria-current', 'true');
  await expect(panel.getByText('2 players')).toBeVisible();
  const body = panel.locator('.dialog-body');
  const [row, box] = [(await mine.boundingBox())!, await body.evaluate((e) => e.clientWidth)];
  expect(Math.round(row.width)).toBe(box);
  expect(await body.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
});

test('folds many leaderboards into a menu @phone', async ({ page }) => {
  const slug = s.add('dice');
  await page.route(`**/api/games/${slug}`, async (r) => {
    const game = await (await r.fetch()).json();
    for (const b of game.manifest.boards) b.title = `${b.title} with a much longer name`;
    await r.fulfill({ json: game });
  });
  await page.goto(`${s.url}/boards/${slug}`);
  const menu = page.getByRole('combobox', { name: 'Leaderboards' });
  await pick(menu, 'total');
  await expect(menu).toHaveAttribute('data-value', 'total');
  await expect(page.getByText('This week')).toBeVisible();
});

test('shows guests the board and pages through earlier days @phone', async ({ page }) => {
  const slug = s.add('dice');
  await s.score(slug, 'today', 'mira', 50);
  await s.score(slug, 'today', 'otto', 40, platformDay(Date.now() - 86400_000));
  await page.goto(`${s.url}/play/${slug}`);
  const invite = page.getByRole('link', { name: 'Sign in to compete' });
  await expect(page.getByRole('button', { name: "Play today's game" })).toBeVisible();
  await expect(invite).toHaveCount(0);
  await openPanel(page);
  await expect(page.getByText('mira')).toBeVisible();
  await page.getByRole('link', { name: 'Full leaderboard' }).click();
  await expect(page.getByText('1 player')).toBeVisible();
  await page.getByRole('button', { name: 'Earlier' }).click();
  await expect(page.getByText('otto')).toBeVisible();
  await page.getByRole('button', { name: 'Later' }).click();
  await expect(page.getByText('mira')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Later' })).toBeDisabled();
  await expect(invite).toBeVisible();
});

const signUp = async (page: Page, name: string) => {
  await page.getByRole('link', { name: 'Create a free account' }).click();
  await page.getByLabel('Test account').fill(name);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Display name').fill(name);
  await agree(page);
  await page.getByRole('button', { name: 'Continue' }).click();
};

test("plays today's game without an account and keeps the result @phone", async ({
  page,
  browser,
}) => {
  const slug = s.add('dice');
  await s.moves(slug, 'mira', [['bank'], ['bank'], ['bank']]);
  const member = await browser.newPage();
  await signIn(member, 'mira');
  await member.goto(`${s.url}/play/${slug}?mode=daily`);
  const theirs = await member.getByText(/^Banked/).textContent();
  await member.close();

  await page.goto(`${s.url}/play/${slug}`);
  await today(page);
  const offer = page.getByRole('link', { name: 'Create a free account' });
  await bank(page, 1);
  await page.reload();
  await expect(page.frameLocator('iframe').getByText('Round 2 of 3')).toBeVisible();
  await expect(page.getByText('One attempt a day')).toBeVisible();
  await expect(offer).toHaveCount(0);

  await bank(page, 2);
  await expect(page.getByText(/^Banked/)).toHaveText(theirs!);
  await expect(page.getByText('Next game in')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share result' })).toBeVisible();
  await expect(page.getByText('to keep this result')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const panel = await openPanel(page);
  await expect(panel.getByText("Games started without an account don't count here.")).toBeVisible();
  await expect(panel.getByRole('list', { name: 'Today' }).getByRole('listitem')).toHaveCount(1);
  await closePanel(page);

  await signUp(page, `guest-${slug}`);
  await expect(page.getByText(/^Banked/)).toHaveText(theirs!);
  await expect(offer).toHaveCount(0);

  await toSetup(page);
  await page.getByRole('switch', { name: 'Ranked' }).uncheck();
  await startGame(page);
  await openPanel(page);
  await page.getByRole('button', { name: "Play today's game" }).click();
  await expect(page.getByText(/^Banked/)).toBeVisible();

  await page.goto(`${s.url}/account`);
  await expect(page.getByText('Unranked games')).toBeVisible();
  await expect(page.getByRole('link', { name: /Lucky Five/ })).toContainText('Daily');
});

test('keeps a guest entry private until they sign up to enter', async ({ page }) => {
  const slug = s.add('poem');
  await page.goto(`${s.url}/play/${slug}`);
  await expect(page.getByRole('heading', { name: 'Nothing to play today' })).toBeVisible();
  await s.content(slug, 'Rain');
  await page.reload();
  const game = page.frameLocator('iframe');
  await expect(game.getByText('Prompt: Rain')).toBeVisible();
  await game.getByLabel('Your line').fill('Wet socks again');
  await game.getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByText('Only you can see this entry.')).toBeVisible();
  await signUp(page, `guest-${slug}`);
  await expect(game.getByLabel('Your line')).toBeVisible();
  await expect(page.getByText('One attempt a day')).toBeVisible();
});

test('recovers from a failed board', async ({ page }) => {
  const slug = s.add('dice');
  await s.score(slug, 'today', 'mira', 50);
  await page.route('**/boards/today*', (r) => r.fulfill({ status: 503, json: { error: 'Busy' } }));
  await page.goto(`${s.url}/boards/${slug}`);
  await expect(page.getByText('Busy')).toBeVisible();
  await page.unroute('**/boards/today*');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('mira')).toBeVisible();
});

test('schedules content, enters, votes, and moderates @phone', async ({ page }) => {
  const slug = s.add('poem');
  await signIn(page, 'ann');
  await page.goto(`${s.url}/play/${slug}`);
  await expect(page.getByRole('heading', { name: 'Nothing to play today' })).toBeVisible();

  await signIn(page, 'mod');
  await page.reload();
  await openPanel(page);
  await page.getByRole('link', { name: 'Daily content' }).click();
  await page.getByLabel('Content').fill('{"a":1}');
  await page.getByRole('button', { name: 'Save content' }).click();
  await expect(page.getByRole('alert')).toContainText('The prompt must be text');
  await page.getByLabel('Content').fill('Rain');
  await page.getByRole('button', { name: 'Save content' }).click();
  await expect(page.getByText(/^Saved/)).toBeVisible();
  await s.enter(slug, 'bob', 'Drops on the roof');

  await signIn(page, 'ann');
  await page.goto(`${s.url}/play/${slug}`);
  const game = page.frameLocator('iframe');
  await game.getByLabel('Your line').fill('Wet socks again');
  await game.getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByText('Entered')).toBeVisible();
  await openPanel(page);
  await expect(page.getByText('Your entry · No votes yet')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Voting' })).toHaveCount(0);
  await closePanel(page);
  const four = page.getByRole('group', { name: 'Rate entry 1' }).getByRole('button', { name: '4' });
  await four.click();
  await expect(four).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('4 votes left')).toBeVisible();
  // Scores show the votes cast under the game.
  await openPanel(page);
  const list = page.getByRole('list', { name: 'Crowd favorite' });
  await expect(list).toContainText('Drops on the roof');
  await closePanel(page);
  await page.getByRole('link', { name: 'See standings' }).click();
  await expect(list).toContainText('Drops on the roof');
  await page.getByRole('button', { name: 'Vote', exact: true }).click();
  await expect(page.getByText('Your entry')).toBeVisible();
  await page.getByRole('button', { name: 'Your earlier votes (1)' }).click();
  await expect(four).toHaveAttribute('aria-pressed', 'true');

  await signIn(page, 'mod');
  await page.goto(`${s.url}/boards/${slug}`);
  await page.getByRole('button', { name: "Options for bob's result" }).click();
  await page.getByRole('button', { name: /Hide result/ }).click();
  await expect(list).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(list).toContainText('bob');
});

test('ranks Lettered with its time tiebreak and practices apart @phone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const slug = await s.real('lettered');
  await s.content(slug, 'plant');
  await s.moves(slug, 'mira', [
    ['guess', 'crane'],
    ['guess', 'plant'],
  ]);
  await page.goto(`${s.url}/play/${slug}`);
  await expect(page.getByRole('button', { name: "Play today's game" })).toBeVisible();

  await signIn(page, 'mod');
  await page.reload();
  await today(page);
  await expect(page.getByText('One attempt a day')).toBeVisible();
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  for (const [i, word] of ['crane', 'plant'].entries()) {
    for (const k of word.toUpperCase())
      await game.getByRole('button', { name: new RegExp(`^${k}(,|$)`) }).click();
    await game.getByRole('button', { name: 'Enter' }).click();
    await expect(
      game.getByRole('region', { name: `Guess ${i + 1}` }).locator('[data-mark]'),
    ).toHaveCount(5);
  }
  await expect(page.getByRole('link', { name: /#2 of 2.*Fewest guesses · 2 in \d/ })).toBeVisible();
  await openPanel(page);
  await expect(page.getByText('Lowest wins. Ties go to the faster player.')).toBeVisible();
  const rows = page.getByRole('list', { name: 'Fewest guesses' }).getByRole('listitem');
  await expect(rows).toHaveText([/^1.*mira.*\d+\.\ds2$/, /^2.*You.*\d+\.\ds2$/]);
  await expect(page.getByRole('link', { name: 'Daily content' })).toBeVisible();

  await closePanel(page);
  await page.getByRole('button', { name: 'Keep practicing' }).click();
  await expect(game.getByText('Find the secret five-letter word.')).toBeVisible();
  await expect(page.getByText('Next game in')).toHaveCount(0);
});

test('plays ranked Yacht Dice in both modes @phone', async ({ page }) => {
  const slug = await s.real('yacht-dice');
  const early = CATEGORIES.filter((c) => c.id !== 'chance');
  await s.moves(
    slug,
    'mod',
    early.flatMap((c) => [
      ['roll', []],
      ['score', c.id],
    ]),
  );
  await signIn(page, 'mod');
  await page.goto(`${s.url}/play/${slug}`);
  await page.getByRole('button', { name: "Continue today's game" }).click();
  const game = page.frameLocator('iframe');
  await game.getByRole('button', { name: /Roll/ }).click();
  await game.getByRole('button', { name: /^Chance/ }).click();
  await game.getByRole('button', { name: /^Score/ }).click();
  await expect(page.getByRole('link', { name: /#1 of 1.*Today's dice/ })).toBeVisible();
  await openPanel(page);
  await expect(page.getByRole('list', { name: "Today's dice" })).toContainText('You');
  await expect(page.getByRole('link', { name: 'Daily content' })).toHaveCount(0);
  await closePanel(page);
  await page.getByRole('button', { name: 'Play another ranked game' }).click();
  await expect(game.locator('.z-seat')).toHaveCount(2);
  await game.getByRole('button', { name: /Roll/ }).click();
  await game.getByRole('button', { name: /^Chance/ }).click();
  await game.getByRole('button', { name: /^Score/ }).click();
  await expect(game.getByRole('status')).toContainText(/Bot scored \d+ in/, { timeout: 10_000 });
  await openPanel(page);
  await expect(page.getByRole('list', { name: 'Best score' })).toContainText('You');

  await page.goto(`${s.url}/boards/${slug}/content`);
  await expect(page.getByRole('heading', { name: 'Add past days' })).toBeVisible();
  await signIn(page, 'ann');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No daily content' })).toBeVisible();
});

test('writes and rates haiku in Poetry Slam @phone', async ({ page }) => {
  const slug = await s.real('poetry-slam');
  await s.moves(slug, 'mira', [
    ['submit', 'soft rain on the roof I count the drops one by one morning comes slowly'],
  ]);
  await s.moves(slug, 'theo', [
    ['submit', 'the kettle sings low steam curls over the window nobody hurries'],
  ]);
  await s.rate(slug, 'today', 'theo', () => 4);

  await signIn(page, 'ann');
  await page.goto(`${s.url}/boards/${slug}?board=today&vote=1`);
  await expect(page.getByText('Enter first to start voting.')).toBeVisible();
  await page.getByRole('link', { name: 'Play now' }).click();

  const game = page.frameLocator('iframe');
  const field = game.getByLabel('Your haiku');
  const submit = game.getByRole('button', { name: 'Submit haiku' });
  await field.fill('one two three four water');
  await expect(game.getByRole('status')).toContainText('Line 1 is 1 syllable over');
  await expect(submit).toBeDisabled();
  const poem = 'an old silent pond a frog jumps into the pond splash silence again';
  await field.fill(poem);
  await field.press('End');
  await field.pressSequentially('x');
  await expect(field).toHaveValue(poem);
  await expect(game.getByRole('status')).toContainText('Delete a word');
  await submit.click();
  await expect(page.getByText('Haiku submitted')).toBeVisible();

  const ballot = page.getByRole('region', { name: 'Vote on entries' });
  const cards = ballot.getByRole('article');
  await expect(cards).toHaveCount(3);
  await expect(ballot.getByText('Example')).toHaveCount(1);
  await expect(ballot).toContainText('0 of 2 votes needed to rank');
  const first = cards.first();
  await expect(first.getByRole('button', { name: '3', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.route('**/entries/*', (r) => r.fulfill({ status: 503, json: { error: 'Busy' } }));
  await first.getByRole('button', { name: '5', exact: true }).click();
  await first.getByRole('button', { name: 'Vote 5' }).click();
  await expect(first.getByRole('alert')).toHaveText('Busy');
  await page.unroute('**/entries/*');
  await first.getByRole('button', { name: 'Vote 5' }).click();
  await expect(first).toContainText('You rated it 5');
  await first.getByRole('button', { name: /Change rating/ }).click();
  await first.getByRole('button', { name: '4', exact: true }).click();
  await first.getByRole('button', { name: 'Save 4' }).click();
  await expect(first).toContainText('You rated it 4');

  await cards.nth(1).getByRole('button', { name: 'Vote 3' }).click();
  await expect(cards.nth(1)).toContainText('You rated it 3');
  await cards.nth(2).getByRole('button', { name: 'Vote 3' }).click();
  await expect(ballot.getByText('7 votes left')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await ballot.getByRole('button', { name: 'Rate 2 more' }).click();
  await expect(cards).toHaveCount(2);
  await expect(ballot.getByText('Example')).toHaveCount(2);
  await page.getByRole('button', { name: 'Your earlier votes (3)' }).click();
  await expect(cards).toHaveCount(5);

  await signIn(page, 'mod');
  await page.goto(`${s.url}/boards/${slug}?board=today&vote=1`);
  await page.getByRole('button', { name: 'Options for entry 1' }).click();
  await page.getByRole('button', { name: /Hide entry/ }).click();
  await expect(page.getByText('Hid that entry.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('article')).toHaveCount(6);
});

test('draws structured entries and rates wide ranges @phone', async ({ page }) => {
  const slug = s.add('gallery');
  await s.put(slug, 'art', 'bob', {
    title: 'Sunset',
    colors: ['#ff7b72', '#ffd84d'],
    text: 'Warm colors for a cold evening.',
    tags: ['warm', 'dusk'],
    madeWith: 'crayons',
  });
  await s.put(slug, 'art', 'cyd', {
    pixels: [
      ['#000', null],
      [null, '#000'],
    ],
    caption: 'Two dots',
  });
  await signIn(page, 'ann');
  await page.goto(`${s.url}/boards/${slug}?board=art&vote=1`);
  await expect(page.getByText('Made with')).toBeVisible();
  await expect(page.getByRole('img', { name: '#ff7b72' })).toBeVisible();
  await expect(page.getByRole('img', { name: /2 by 2 pixels/ })).toBeVisible();
  const slider = page.getByRole('slider', { name: 'Rate entry 1' });
  await slider.fill('80');
  await page.getByRole('button', { name: 'Vote 80' }).click();
  await expect(page.getByText('1 vote left')).toBeVisible();
  await page.getByRole('button', { name: 'Vote 50' }).click();
  await expect(page.getByText('No votes left.')).toBeVisible();
  await page.getByRole('button', { name: 'See standings' }).click();
  await expect(page.getByRole('list', { name: 'Gallery' })).toContainText('Sunset');
});
