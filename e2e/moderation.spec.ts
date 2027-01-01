import { type Browser, expect, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import {
  cleanUp,
  closePanel,
  finish,
  fits,
  idOf,
  maker,
  moderator,
  openPanel,
  publish,
  signIn,
  source,
  unique,
} from './people';

const ranked = (name: string) => ({
  'game.tsx': source(name).replace(
    'setup:',
    "boards: { best: { title: 'Best', score: () => 5 } },\n  setup:",
  ),
});

async function player(browser: Browser, baseURL: string, code = unique('pl')) {
  const page = await (await browser.newContext({ baseURL })).newPage();
  await signIn(page.request, code);
  return { page, code, id: await idOf(page.request) };
}

async function report(page: Page, what: string, reason: string, note = '') {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: `Report ${what}` }).click();
  await expect(dialog.getByRole('button', { name: 'Send report' })).toBeDisabled();
  await dialog.getByLabel(reason).check();
  if (note) await dialog.getByLabel(/Details/).fill(note);
  await dialog.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByRole('dialog', { name: 'Thanks for telling us' })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
}

test('players report a game, an entry, and a player, and moderators act @phone', async ({
  page,
  baseURL,
  browser,
}) => {
  const makerPage = await (await browser.newContext({ baseURL })).newPage();
  const author = await maker(makerPage, baseURL!);
  const name = unique('Loud');
  const { slug } = await publish(makerPage, ranked(name));
  const rival = await player(browser, baseURL!);
  await finish(rival.page.request, slug);

  await page.goto('/moderation');
  await expect(page.getByRole('heading', { name: 'Moderators only' })).toBeVisible();
  await page.goto(`/play/${slug}`);
  await openPanel(page);
  await expect(page.getByText('Made by')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Report or block' })).toHaveCount(0);

  const me = unique('rep');
  await signIn(page.request, me);
  await page.reload();
  await openPanel(page);
  await page.getByRole('button', { name: 'Report or block' }).click();
  await report(page, 'game', 'Spam or scam', 'Full of ads');

  await page.goto(`/boards/${slug}`);
  await page.getByRole('button', { name: `Options for ${rival.code}'s result` }).click();
  await report(page, 'result', 'Cheating');

  await page.goto(`/players/${rival.id}`);
  await page.getByRole('button', { name: `Options for ${rival.code}` }).click();
  await report(page, 'player', 'Harassment or bullying');

  const mod = await player(browser, baseURL!, 'e2e-mod');
  await mod.page.goto('/');
  await mod.page.getByRole('link', { name: 'Moderation', exact: true }).click();
  const game = mod.page.getByRole('listitem', { name: `Game: ${name}` });
  await expect(game).toContainText('Full of ads');
  await expect(game).toContainText(author);
  await expect(game).toContainText(me);
  await game.getByRole('button', { name: 'Hide game' }).click();
  await game.getByRole('button', { name: 'Confirm hide' }).click();
  await expect(game).toHaveCount(0);
  expect((await page.request.get(`/api/games/${slug}`)).ok()).toBe(false);

  const entry = mod.page.getByRole('listitem', { name: 'Entry: Best' }).filter({ hasText: name });
  await expect(entry).toContainText(rival.code);
  await entry.getByRole('button', { name: 'Dismiss' }).click();
  await expect(entry).toHaveCount(0);

  const who = mod.page.getByRole('listitem', { name: `Player: ${rival.code}` });
  await who.getByRole('button', { name: 'Hide player' }).click();
  await who.getByRole('button', { name: 'Confirm hide' }).click();
  await expect(who).toHaveCount(0);
  await rival.page.goto('/account');
  await expect(rival.page.getByText('A moderator hid your account.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Player not found' })).toBeVisible();

  await mod.page.getByRole('button', { name: /^Hidden/ }).click();
  for (const c of [game, who]) {
    await c.getByRole('button', { name: 'Restore' }).click();
    await expect(c).toHaveCount(0);
  }
  expect((await page.request.get(`/api/games/${slug}`)).ok()).toBe(true);

  // Moderators can also act from the page itself.
  await mod.page.goto(`/play/${slug}`);
  await openPanel(mod.page);
  await mod.page.getByRole('button', { name: 'Moderate game' }).click();
  await mod.page.getByRole('button', { name: /Hide game/ }).click();
  await mod.page.getByRole('button', { name: 'Hide game' }).click();
  await expect(mod.page.getByText('This game is hidden')).toBeVisible();
  await openPanel(mod.page);
  await mod.page.getByRole('button', { name: 'Moderate game' }).click();
  await mod.page.getByRole('button', { name: /Restore game/ }).click();
  await expect(mod.page.getByRole('button', { name: 'Start game' })).toBeVisible();

  await cleanUp(makerPage);
  for (const p of [makerPage, rival.page, mod.page]) await p.context().close();
});

test('blocking hides a player until undone @phone', async ({ page, baseURL, browser }) => {
  const makerPage = await (await browser.newContext({ baseURL })).newPage();
  const author = await maker(makerPage, baseURL!);
  const name = unique('Block');
  const { slug } = await publish(makerPage, ranked(name));
  await finish(makerPage.request, slug);

  await signIn(page.request, unique('me'));
  await page.goto('/account');
  await expect(page.getByText("You haven't blocked anyone.")).toBeVisible();

  await page.goto(`/boards/${slug}`);
  const row = page.getByRole('link', { name: author });
  await expect(row).toBeVisible();
  await page.getByRole('button', { name: `Options for ${author}'s result` }).click();
  await page.getByRole('button', { name: `Block ${author}` }).click();
  await expect(
    page.getByText("If you're in an online game with them, you forfeit it."),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Block', exact: true }).click();
  await expect(row).toHaveCount(0);

  const listed = async () =>
    (await (await page.request.get('/api/games')).json()).some((g: any) => g.slug === slug);
  expect(await listed()).toBe(false);

  await page.goto(`/players/${await idOf(makerPage.request)}`);
  await expect(page.getByText(`You blocked ${author}.`)).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.getByRole('button', { name: 'Unblock' }).click();
  await expect(page.getByText('Games made')).toBeVisible();
  expect(await listed()).toBe(true);

  // Reporting can block too.
  await page.getByRole('button', { name: `Options for ${author}` }).click();
  await page.getByRole('button', { name: 'Report player' }).click();
  await page.getByLabel('Something else').check();
  await page.getByRole('switch', { name: `Also block ${author}` }).check();
  await page.getByRole('button', { name: 'Send report' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText(`You blocked ${author}.`)).toBeVisible();

  await page.goto('/account');
  await page.getByRole('button', { name: `Unblock ${author}` }).click();
  await expect(page.getByText("You haven't blocked anyone.")).toBeVisible();

  const mod = await moderator(baseURL!);
  const q = await (await mod.get('/api/moderation')).json();
  for (const c of q.cases)
    if (c.subject.title === author)
      await mod.post(`/api/moderation/${c.subject.key}`, { data: { action: 'dismiss' } });
  await mod.dispose();
  await cleanUp(makerPage);
  await makerPage.context().close();
});

test.describe('on its own server', () => {
  let s: Awaited<ReturnType<typeof boardsServer>>;
  test.beforeAll(async () => {
    s = await boardsServer();
  });
  test.afterAll(() => s?.close());

  test('handles anonymous entries and an empty queue', async ({ page }) => {
    await page.context().addCookies([await s.cookie('mod')]);
    await page.goto(`${s.url}/moderation`);
    await expect(page.getByText('No open reports.')).toBeVisible();
    await page.getByRole('button', { name: /^Hidden/ }).click();
    await expect(page.getByText('Nothing is hidden.')).toBeVisible();

    const slug = s.add('poem');
    await s.content(slug, 'Rain');
    await s.enter(slug, 'bob', 'Buy cheap things');
    await page.context().addCookies([await s.cookie('ann')]);
    await page.goto(`${s.url}/boards/${slug}?board=crowd&vote=1`);
    await page.getByRole('button', { name: 'Options for entry 1' }).click();
    await expect(page.getByText('Entries are anonymous')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Block/ })).toHaveCount(0);

    await page.route('**/api/reports', (r) =>
      r.fulfill({ status: 429, json: { error: 'Too many reports' } }),
    );
    await page.getByRole('button', { name: 'Report entry' }).click();
    await page.getByLabel('Spam or scam').check();
    await page.getByRole('button', { name: 'Send report' }).click();
    await expect(page.getByRole('alert')).toHaveText('Too many reports');
    await page.unroute('**/api/reports');
    await page.getByRole('button', { name: 'Send report' }).click();
    await page.getByRole('button', { name: 'Done' }).click();

    await page.context().addCookies([await s.cookie('mod')]);
    await page.goto(`${s.url}/moderation`);
    const c = page.getByRole('listitem', { name: 'Entry: Crowd favorite' });
    await expect(c).toContainText('Buy cheap things');
    await expect(c).toContainText('bob');
    await c.getByRole('button', { name: 'Hide entry' }).click();
    await c.getByRole('button', { name: 'Confirm hide' }).click();
    await expect(page.getByText('No open reports.')).toBeVisible();
  });

  test('reports and blocks in a voting round under a result @phone', async ({ page }) => {
    const slug = await s.custom(`
      import { Board, defineGame } from 'zolvery';
      export const game = defineGame({
        name: 'Verses', daily: {}, setup: () => ({ poem: '' }),
        moves: { submit(s, poem) { s.poem = poem; } },
        end: (s) => (s.poem ? { winners: [0], label: 'Submitted' } : null),
        boards: { today: { title: "Today's haiku", period: 'day', entry: (s) => s.poem,
          examples: () => ['one example', 'two examples', 'three examples'],
          votes: { range: [1, 5], start: 3, batch: 3, perPlayer: 10, tally: 'average', minimum: 2, entrantsOnly: true } } },
      });
      export default function View({ state }) { return <Board><p>{state.poem}</p></Board>; }`);
    const submit = (who: string, poem: string) => s.moves(slug, who, [['submit', poem]]);
    await submit('mira', 'soft rain on the roof I count the drops one by one morning comes slowly');
    await submit('theo', 'the kettle sings low steam curls over the window nobody hurries');
    await submit('ines', 'an old silent pond a frog jumps into the pond splash silence again');
    await submit('ann', 'cold wind in the pines I walk home along the road the moon follows me');
    await s.rate(slug, 'today', 'theo', () => 4);
    await s.rate(slug, 'today', 'ines', () => 4);
    await page.context().addCookies([await s.cookie('ann')]);
    await page.goto(`${s.url}/play/${slug}?mode=daily`);

    const ballot = page.getByRole('region', { name: 'Vote on entries' });
    const cards = ballot.getByRole('article');
    const mira = cards.filter({ hasText: 'soft rain' });
    await expect(cards).toHaveCount(3);
    await mira.getByRole('button', { name: /^Options for entry/ }).click();
    await report(page, 'entry', 'Spam or scam');
    expect(await fits(page)).toBe(true);

    // Blocking from the game's standings clears the ballot too.
    await openPanel(page);
    await page.getByRole('button', { name: "Options for mira's result" }).click();
    await page.getByRole('button', { name: 'Block mira' }).click();
    await page.getByRole('button', { name: 'Block', exact: true }).click();
    await closePanel(page);
    await expect(mira).toHaveCount(0);
    await expect(cards).toHaveCount(2);

    for (const c of await cards.all()) await c.getByRole('button', { name: 'Vote 3' }).click();
    await ballot.getByRole('button', { name: 'Rate 3 more' }).click();
    await cards
      .first()
      .getByRole('button', { name: /^Options for entry/ })
      .click();
    await expect(page.getByText('Entries are anonymous while voting is open.')).toBeVisible();
    await report(page, 'entry', 'Something else');

    await page.goto(`${s.url}/boards/${slug}?board=today`);
    await page
      .getByRole('button', { name: /^Options for example/ })
      .first()
      .click();
    await expect(page.getByRole('dialog')).toContainText('This example comes from the game');
    await expect(page.getByRole('button', { name: /^Block/ })).toHaveCount(0);
    await page.goto(`${s.url}/boards/${slug}?board=today&vote=1`);
    await expect(cards.first()).toBeVisible();
    await expect(mira).toHaveCount(0);

    await page.context().addCookies([await s.cookie('mod')]);
    await page.goto(`${s.url}/moderation`);
    const cases = page.getByRole('listitem', { name: "Entry: Today's haiku" });
    await expect(cases).toHaveCount(2);
    await expect(cases.filter({ hasText: 'soft rain' })).toContainText('by mira');
    const sample = cases.filter({ hasText: 'Example from the game' });
    expect(await fits(page)).toBe(true);
    await sample.getByRole('button', { name: 'Hide entry' }).click();
    await sample.getByRole('button', { name: 'Confirm hide' }).click();
    await expect(cases).toHaveCount(1);
    await cases.getByRole('button', { name: 'Dismiss' }).click();
    await expect(cases).toHaveCount(0);
  });
});

test('blocking and hiding keep players apart at online tables @phone', async ({
  page,
  baseURL,
  browser,
}) => {
  const other = await player(browser, baseURL!);
  const me = unique('me');
  await signIn(page.request, me);
  const seat = async () => {
    const t = await (
      await other.page.request.post('/api/tables', { data: { game: 'tic-tac-toe' } })
    ).json();
    await page.goto(`/table/${t.id}`);
    await page.getByRole('button', { name: 'Join table' }).click();
    await expect(page.locator('iframe')).toBeVisible();
    await other.page.goto(`/table/${t.id}`);
    await expect(other.page.locator('iframe')).toBeVisible();
  };
  await seat();
  await openPanel(page);
  await page.getByRole('button', { name: `Options for ${other.code}` }).click();
  await page.getByRole('button', { name: 'Report player' }).click();
  await page.getByLabel('Harassment or bullying').check();
  await page.getByRole('switch', { name: `Also block ${other.code}` }).check();
  await expect(page.getByText('You forfeit this game')).toBeVisible();
  await page.getByRole('button', { name: 'Send report' }).click();
  // The thanks outlasts the table behind it.
  await expect(page.getByText('You blocked someone at this table.')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  expect(await fits(page)).toBe(true);
  await expect(other.page.getByText('You won by forfeit')).toBeVisible();
  await expect(other.page.getByText(`${me} left the table.`)).toBeVisible();

  const mine = await (
    await page.request.post('/api/tables', { data: { game: 'tic-tac-toe' } })
  ).json();
  await other.page.goto(`/table/${mine.id}`);
  await expect(other.page.getByText("You can't join this table.")).toBeVisible();

  await page.request.post(`/api/blocks/${other.id}`, { data: { blocked: false } });
  await seat();
  const mod = await moderator(baseURL!);
  const target = { kind: 'player', player: other.id };
  await mod.post('/api/moderation/act', { data: { target, hidden: true } });
  await expect(other.page.getByText('Online tables are off')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'This game ended early' })).toBeVisible();
  await other.page.goto('/play/tic-tac-toe?mode=online');
  await expect(other.page.getByText('Online tables are off')).toBeVisible();
  await mod.post('/api/moderation/act', { data: { target, hidden: false } });
  await mod.dispose();
  await other.page.context().close();
});
