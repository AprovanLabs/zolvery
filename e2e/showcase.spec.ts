import { expect, type Page, test } from '@playwright/test';
import type { Json } from 'zolvery/runtime';
import { boardsServer } from './boards-server';
import { fits, listen } from './people';

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer({ previewed: true });
});
test.afterAll(() => s?.close());

const fixture = (name: string, board: string) =>
  s.custom(`
  import { Board, Button, defineGame } from 'zolvery';
  export const game = defineGame({
    name: '${name}',
    description: 'Make something small each day.',
    daily: {},
    setup: ({ dealt, challenge }) => ({ dealt, challenge: !!challenge, done: false }),
    moves: { enter(s) { s.done = true; } },
    end: (s) => (s.done ? { winners: [0], label: 'All done' } : null),
    boards: { today: { title: 'Favorites', period: 'day', ...${board} } },
  });
  export default function View({ state, move, myTurn }) {
    return <Board width={440}>
      {state.challenge && <p>Just this one</p>}
      {state.dealt.map((d, i) => <p key={i}>{d.entry.text}</p>)}
      {myTurn ? <Button primary onClick={() => move('enter')}>Enter</Button> : <p>Thanks</p>}
    </Board>;
  }`);

const signIn = async (page: Page, name: string) => {
  await page.context().clearCookies();
  await page.context().addCookies([await s.cookie(name)]);
};
const finish = async (page: Page) => {
  await page.frameLocator('iframe').getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByText('All done')).toBeVisible();
};
/** Fills a finished round with judged entries. */
async function past(slug: string, entry: (i: number) => Json, more: { secret?: Json } = {}) {
  const day = s.finished(slug, 'today');
  for (let i = 0; i < 6; i++)
    await s.put(slug, 'today', `p${i}`, entry(i), { ...more, day, prompt: 'A quiet pond' });
  for (let i = 0; i < 6; i++) await s.rate(slug, 'today', `j${i}`, (n) => n % 2, 6, day);
  return day;
}

test('shares an entry, which a visitor likes before making their own @phone', async ({
  page,
  browser,
}) => {
  const slug = await fixture(
    'Pond Lines',
    `{ prompt: () => 'A windy cliff', entry: () => 'The gulls hold still',
       votes: { style: 'pick', ask: 'Which wins?' } }`,
  );
  const sent = await listen(page, true);
  await signIn(page, 'mira');
  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  await finish(page);
  await page.getByRole('button', { name: 'Share your entry' }).click();
  const [{ url }] = await sent();
  expect(url).toBe(`${s.url}/e/${await s.link(slug, 'today', 'mira')}?ref=entry`);
  expect(await (await page.request.get(url)).text()).toContain('mira&#39;s entry in Pond Lines');

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(url);
  await expect(visitor.getByText('A windy cliff')).toBeVisible();
  await expect(visitor.getByText('The gulls hold still')).toBeVisible();
  await expect(visitor.getByText(/^Results in/)).toBeVisible();
  const like = visitor.getByRole('button', { name: /^Like/ });
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  await visitor.reload();
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  expect(await fits(visitor)).toBe(true);
  await visitor.getByRole('link', { name: 'Make yours' }).click();
  await expect(visitor).toHaveURL(/mode=daily/);
  await expect(visitor.frameLocator('iframe').getByRole('button', { name: 'Enter' })).toBeVisible();
  await visitor.context().close();

  await page.goto(url);
  await expect(page.getByText('1 person liked this. Only you see that.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Like/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'See this round' }).click();
  await expect(page.getByRole('button', { name: 'Share your entry' })).toBeVisible();

  await signIn(page, 'mod');
  await page.goto(`${s.url}/moderation/catalog`);
  await expect(page.getByText('1 shared after entering').first()).toBeVisible();
});

test('shares results with a picture and lets others report and block', async ({ page }) => {
  const slug = await fixture('Reeds', `{ entry: () => 'Mine', votes: { style: 'pick' } }`);
  const day = await past(slug, (i) => `Old line ${i}`);
  await listen(page, false);
  await signIn(page, 'p0');
  await page.goto(`${s.url}/boards/${slug}`);
  await page.getByRole('button', { name: 'Share your entry' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share' });
  await expect(dialog.getByLabel('Link')).toHaveValue(
    `${s.url}/e/${await s.link(slug, 'today', 'p0', day)}?ref=result`,
  );
  await expect(dialog.getByRole('img', { name: /p0's entry in Reeds/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: "Share p1's entry" }).click();
  const theirs = await dialog.getByLabel('Link').inputValue();
  expect(theirs).toMatch(/\/e\/[0-9a-f-]{36}\?ref=fan$/);

  await page.goto(theirs);
  await expect(page.getByText('Old line 1')).toBeVisible();
  await expect(page.getByText(/^Picked \d+ of \d+$/)).toBeVisible();
  await page.getByRole('button', { name: "Options for p1's entry" }).click();
  await page.getByRole('button', { name: /^Report/ }).click();
  await page.getByLabel('Spam or scam').check();
  await page.getByRole('switch', { name: 'Also block p1' }).click();
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByText('You also blocked p1.')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('That entry is gone')).toBeVisible();

  await page.goto(`${s.url}/e/nothing`);
  await expect(page.getByText('That entry is gone')).toBeVisible();
});

test('answers past favorites in a showcase @phone', async ({ page }) => {
  const slug = await fixture(
    'Torn',
    `{ entry: () => ({ choices: ['Fly', 'Swim'] }),
       votes: { style: 'split', minimum: 2, showcase: 5 } }`,
  );
  await past(slug, (i) => ({ choices: [`Tea ${i}`, `Coffee ${i}`] }));
  await s.approve(slug);
  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  await finish(page);
  const shelf = page.getByRole('region', { name: 'Favorites from past rounds' });
  const cards = shelf.getByRole('article');
  await expect(cards).toHaveCount(3);
  const card = cards.first();
  await expect(card).not.toContainText('%');
  await card.getByRole('button', { name: /^Tea/ }).click();
  await expect(card.getByRole('button', { name: /^Tea.*%/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(card).toContainText(/\d+ answers/);
  const like = card.getByRole('button', { name: /^Like/ });
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  await shelf.getByRole('button', { name: 'More favorites' }).click();
  await expect(cards).toHaveCount(5);
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  expect(await fits(page)).toBe(true);
});

test('plays one shared entry as a challenge @phone', async ({ page }) => {
  const slug = await fixture(
    'Riddles',
    `{ entry: () => ({ text: 'My riddle' }),
       votes: { style: 'play', unit: 'fooled', showcase: 3 },
       deal: { count: 6, secret: () => 'hidden', judge: (s) => s.dealt.map(() => 1) } }`,
  );
  const day = await past(
    slug,
    (i) => ({ text: `Riddle ${i}`, preview: `Teaser ${i}`, reveal: `Answer ${i}` }),
    { secret: 'y' },
  );
  await s.approve(slug);
  const game = page.frameLocator('iframe');
  await page.goto(`${s.url}/e/${await s.link(slug, 'today', 'p2', day)}`);
  await expect(page.getByText('Teaser 2')).toBeVisible();
  await expect(page.getByText('Answer 2')).toHaveCount(0);
  await page.getByRole('link', { name: 'Try it' }).click();
  await expect(game.getByText('Just this one')).toBeVisible();
  await expect(game.getByText('Riddle 2')).toBeVisible();
  await expect(page.getByText("p2's entry")).toBeVisible();
  await finish(page);
  await expect(page.getByText(/p2's entry · Fooled \d+ of \d+/)).toBeVisible();
  await expect(page.getByText('Create a free account')).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  await page.getByRole('link', { name: 'Back to the entry' }).click();
  await expect(page.getByText('Answer 2')).toBeVisible();
  await expect(page.getByRole('link', { name: 'See how you did' })).toBeVisible();

  await page.getByRole('link', { name: 'Play a full round' }).click();
  await finish(page);
  const shelf = page.getByRole('region', { name: 'Favorites from past rounds' });
  await shelf
    .getByRole('link', { name: /^Try it/ })
    .first()
    .click();
  await finish(page);
  await page.getByRole('link', { name: 'Back', exact: true }).last().click();
  await expect(page).toHaveURL(/mode=daily/);
  await expect(shelf.getByRole('article').first()).toBeVisible();
});
