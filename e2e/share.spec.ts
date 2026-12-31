import { expect, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { fits, player } from './people';

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer();
});
test.afterAll(() => s?.close());

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });

/** Records what reaches the clipboard, or the share sheet of a touch screen. */
async function listen(p: Page, sheet: boolean) {
  await p.addInitScript((sheet) => {
    const got: unknown[] = [];
    Object.assign(window, { got });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (t: string) => void got.push(t) },
    });
    Object.defineProperty(navigator, 'share', {
      value: sheet ? async (d: unknown) => void got.push(d) : undefined,
    });
    if (!sheet) return;
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q) =>
      q === '(pointer: coarse)' ? ({ matches: true } as MediaQueryList) : real(q);
  }, sheet);
  return () => p.evaluate(() => (window as unknown as { got: any[] }).got);
}

test('sends each move with a link of its own @phone', async ({ page, browser }) => {
  const slug = await s.real('tic-tac-toe');
  const ada = await player(s, browser, page, 'Ada');
  const bo = await player(s, browser, page, 'Bo');
  const sent = await listen(ada.page, true);
  const copied = await listen(bo.page, false);
  const post = async (p: Page, path: string, data: object = {}) =>
    (await p.request.post(`${s.url}/api${path}`, { data })).json();
  const t = await post(ada.page, '/tables', { game: slug, pace: 'unhurried' });
  const on = await post(bo.page, `/tables/${t.id}/join`);
  const link = (seq: number) => `${s.url}/t/${t.id}/${on.match.id.slice(0, 3)}${seq}`;
  const cell = (p: Page, r: number, c: number) =>
    p.frameLocator('iframe').getByRole('button', { name: new RegExp(`Row ${r}, column ${c}`) });

  // Short enough that the board's height is what limits it.
  const view = ada.page.viewportSize()!;
  await ada.page.setViewportSize({ width: view.width, height: view.width < 900 ? 700 : 800 });
  await ada.page.goto(`${s.url}/table/${t.id}`);
  const frame = ada.page.locator('.game-frame[data-ready][data-fill]');
  await expect(frame).toBeVisible();
  await expect(cell(ada.page, 1, 1)).toBeVisible();
  await expect(button(ada.page, 'Send your move')).toHaveCount(0);
  const before = (await frame.boundingBox())!;
  await cell(ada.page, 1, 1).click();
  await expect(button(ada.page, 'Send your move')).toBeVisible();
  expect(await fits(ada.page)).toBe(true);
  // The button sits under the board, in view, and leaves the board where it was.
  await expect(button(ada.page, 'Send your move')).toBeInViewport({ ratio: 1 });
  const after = (await frame.boundingBox())!;
  expect(after).toEqual(before);
  expect((await button(ada.page, 'Send your move').boundingBox())!.y).toBeGreaterThanOrEqual(
    after.y + after.height,
  );
  await button(ada.page, 'Send your move').click();
  expect(await sent()).toEqual([{ url: link(1) }]);

  await bo.page.goto(link(1));
  await expect(bo.page).toHaveURL(`${s.url}/table/${t.id}`);
  await cell(bo.page, 2, 1).click();
  await button(bo.page, 'Send your move').click();
  await expect(button(bo.page, 'Copied')).toBeVisible();
  expect(await copied()).toEqual([link(2)]);
  await expect(button(ada.page, 'Send your move')).toHaveCount(0);

  await cell(ada.page, 1, 2).click();
  await expect(button(ada.page, 'Send your move')).toBeVisible();
  await ada.page.reload();
  await button(ada.page, 'Send your move').click();
  expect(await sent()).toEqual([{ url: link(3) }]);

  await post(bo.page, `/tables/${t.id}/forfeit`, { match: on.match.id });
  await button(ada.page, 'Share result').click();
  expect((await sent())[1]).toEqual({ url: link(4) });
  await expect(button(ada.page, 'Rematch')).toBeVisible();
});

const pace = (p: Page) =>
  p.getByRole('group', { name: 'Pace' }).getByRole('button', {
    name: 'Turn-based',
  });

test('invites a friend with the first move @phone', async ({ page, browser }) => {
  const slug = await s.real('tic-tac-toe');
  const ada = await player(s, browser, page, 'Ada');
  const bo = await player(s, browser, page, 'Bo');
  const sent = await listen(ada.page, true);
  const cell = (p: Page, r: number, c: number) =>
    p.frameLocator('iframe').getByRole('button', { name: new RegExp(`Row ${r}, column ${c}`) });
  await ada.page.goto(`${s.url}/play/${slug}?mode=online`);
  await pace(ada.page).click();
  await button(ada.page, 'Invite a friend').click();
  const invite = ada.page.getByRole('region', { name: 'Invite' });
  await expect(invite).toContainText('Make the first move');
  await expect(button(ada.page, 'Invite now')).toBeInViewport({ ratio: 1 });
  await cell(ada.page, 1, 1).click();
  await expect(invite).toContainText('Now invite a friend');
  expect(await fits(ada.page)).toBe(true);
  await button(ada.page, 'Send invite').click();
  await expect(invite).toContainText('Invite sent');
  const [{ url, text }] = await sent();
  expect(text).toBe('Tic Tac Toe? Your move!');
  expect(url).toMatch(/\/t\/[a-zA-Z0-9]{10}\/[a-z0-9]{3}1$/);

  await bo.page.goto(url);
  await expect(
    bo.page.getByRole('heading', { name: `${ada.name} invited you to play Tic Tac Toe` }),
  ).toBeVisible();
  await expect(bo.page.getByText(`${ada.name} made the first move.`)).toBeVisible();
  expect(await fits(bo.page)).toBe(true);
  await button(bo.page, 'Accept invite').click();
  await expect(cell(bo.page, 1, 1)).toHaveAccessibleName(/X$/);
  await expect(invite).toHaveCount(0);
  await expect(ada.page.frameLocator('iframe').getByText(bo.name).first()).toBeVisible();
  await cell(bo.page, 2, 2).click();
  await expect(cell(ada.page, 2, 2)).toHaveAccessibleName(/O$/);
});

test('cancels an invitation nobody accepted', async ({ page, browser }) => {
  const slug = await s.real('tic-tac-toe');
  const ada = await player(s, browser, page, 'Ada');
  await ada.page.goto(`${s.url}/play/${slug}?mode=online`);
  await pace(ada.page).click();
  await button(ada.page, 'Invite a friend').click();
  await button(ada.page, 'Cancel invite').click();
  const link = ada.page.url();
  await ada.page.getByRole('dialog').getByRole('button', { name: 'Cancel invite' }).click();
  await expect(ada.page).toHaveURL(new RegExp(`/play/${slug}`));
  await ada.page.goto(link);
  await expect(ada.page.getByText('This table has closed')).toBeVisible();
});

test('starts a group game once everyone invited accepts @phone', async ({ page, browser }) => {
  const slug = await s.real('yacht-dice');
  const [ada, bo, cy] = await Promise.all(
    ['Ada', 'Bo', 'Cy'].map((n) => player(s, browser, page, n)),
  );
  const copied = await listen(ada.page, false);
  await ada.page.goto(`${s.url}/play/${slug}?mode=online`);
  await pace(ada.page).click();
  await ada.page.getByRole('group', { name: 'Players' }).getByRole('button', { name: '3' }).click();
  await expect(ada.page.getByText(/as soon as 2 friends accept/)).toBeVisible();
  await button(ada.page, 'Invite friends').click();
  await expect(ada.page.getByRole('heading', { name: 'Invite your friends' })).toBeVisible();
  await button(ada.page, 'Copy invite').click();
  await expect(ada.page.getByText('Invite copied. Paste it in any chat.')).toBeVisible();
  expect(await fits(ada.page)).toBe(true);
  const link = (await copied())[0].split('\n').pop();

  await bo.page.goto(link);
  await button(bo.page, 'Accept invite').click();
  await expect(ada.page.getByRole('heading', { name: 'Waiting for 1 more' })).toBeVisible();
  await expect(button(ada.page, 'Start now with 2')).toBeVisible();
  await cy.page.goto(link);
  await button(cy.page, 'Accept invite').click();
  for (const p of [ada, bo, cy])
    await expect(p.page.locator('.game-frame[data-ready]')).toBeVisible();
});

test('shares a daily result @phone', async ({ page, context }) => {
  const slug = s.add('dice');
  await s.score(slug, 'today', 'rival', 500);
  await s.moves(slug, 'dee', [['bank'], ['bank'], ['bank']]);
  await context.addCookies([await s.cookie('dee')]);
  const copied = await listen(page, false);
  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  await button(page, 'Share result').click();
  await expect(button(page, 'Copied')).toBeVisible();
  expect(await fits(page)).toBe(true);
  const [text] = await copied();
  expect(text).toMatch(/^Lucky Five · .+\nBanked \d+ · #2 of 2\n/);
  expect(text.endsWith(`${s.url}/play/${slug}?mode=daily`)).toBe(true);
});
