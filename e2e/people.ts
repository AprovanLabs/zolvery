// Shared steps for browser tests that need players, makers, and their games.
import {
  type APIRequestContext,
  type Browser,
  expect,
  type Locator,
  type Page,
  request,
} from '@playwright/test';
import { CLIENT_HEADER, TERMS_VERSION } from 'zolvery/platform';

/** Asks the API as the website does, for features released there alone. */
export const ON_WEB = { [CLIENT_HEADER]: 'web' };

// Letters that can't spell a word the name filter refuses.
const SAFE = 'bdgjlqvxy';
export const unique = (p: string) =>
  `${p}-${Array.from({ length: 8 }, () => SAFE[Math.floor(Math.random() * SAFE.length)]).join('')}`;

/** Signs in. With `terms` false the player neither accepts the terms nor chooses a name. */
export async function signIn(api: APIRequestContext, code: string, terms = true) {
  const start = await api.get('/api/auth/signin', { maxRedirects: 0 });
  const state = new URL(start.headers().location, 'http://x').searchParams.get('state')!;
  await api.get(`/api/auth/callback?${new URLSearchParams({ state, code })}`, {
    maxRedirects: 0,
  });
  if (!terms) return;
  await api.post('/api/account/terms', { data: { version: TERMS_VERSION } });
  await api.post('/api/account/name', { data: { name: code } });
}

/** Ticks the terms checkbox on the welcome page. */
export const agree = (page: Page) =>
  page.getByRole('checkbox', { name: /I'm 13 or older and I accept/ }).check();

/** Signs in through the sign-in page, choosing a name for a new account. */
export async function signInOnPage(page: Page, code: string, name = code) {
  await page.getByRole('link', { name: /Continue with email/ }).click();
  await page.getByLabel('Test account').fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/signin'));
  if (new URL(page.url()).pathname === '/welcome') {
    await page.getByLabel('Display name').fill(name);
    await agree(page);
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.waitForURL((u) => u.pathname !== '/welcome');
  }
}

/** Signs the page in as a new maker. */
export async function maker(page: Page, baseURL: string) {
  const code = unique('mk');
  await signIn(page.request, code);
  const mod = await moderator(baseURL);
  const { token } = await (await mod.post('/api/invites', { data: { note: code } })).json();
  await mod.dispose();
  expect((await page.request.post('/api/invites/accept', { data: { token } })).ok()).toBe(true);
  return code;
}

export const source = (
  name: string,
  label = 'Tap',
) => `import { Board, Button, defineGame, type ViewProps } from 'zolvery';

export const game = defineGame({
  name: '${name}',
  setup: () => ({ count: 0 }),
  moves: {
    tap(s) {
      s.count++;
      console.log('tapped', s.count);
    },
  },
  end: (s) => (s.count >= 3 ? { winners: [0] } : null),
});

export default function View({ state, move, myTurn }: ViewProps<typeof game>) {
  return (
    <Board>
      <p>Taps: {state.count}</p>
      <Button primary disabled={!myTurn} onClick={() => move('tap')}>
        ${label}
      </Button>
    </Board>
  );
}
`;

const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>';
/** Source that may be submitted for review. */
export const listable = (code: string) => ({
  'game.tsx': code.replace('setup:', "description: 'Tap to win.',\n  setup:"),
  'rules.md': 'Tap three times.',
  'icon.svg': ICON,
});

export async function draft(page: Page, files: Record<string, string>) {
  const r = await page.request.post('/api/maker/games', { data: { files } });
  return (await r.json()) as { id: string; seq: number };
}

/** Replaces the open file the way pasting would. */
export async function write(page: Page, text: string) {
  const code = page.locator('.cm-content');
  await code.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
}

export const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** A context signed in as the moderator. */
export async function moderator(baseURL: string) {
  const mod = await request.newContext({ baseURL });
  await signIn(mod, 'e2e-mod');
  return mod;
}

export const idOf = async (api: APIRequestContext): Promise<string> =>
  (await (await api.get('/api/session')).json()).actor.id;

/** Releases a new private game and returns its draft id and slug. */
export async function release(page: Page, files: Record<string, string>) {
  const d = await draft(page, files);
  const r = await (
    await page.request.post(`/api/maker/games/${d.id}/publish`, { data: { seq: d.seq } })
  ).json();
  expect(r.ok, JSON.stringify(r.report ?? r)).toBe(true);
  return { id: d.id, slug: r.slug as string };
}

/** Lists a released game without review, which only development servers allow. */
export async function list(api: APIRequestContext, slug: string) {
  expect((await api.post(`/api/dev/list/${slug}`, { data: {} })).ok()).toBe(true);
}

/** Publishes a new game to the public catalog and returns its draft id and slug. */
export async function publish(page: Page, files: Record<string, string>) {
  const g = await release(page, files);
  await list(page.request, g.slug);
  return g;
}

/** Lets `who` into a private game `page` released. */
export async function invite(page: Page, slug: string, who: APIRequestContext) {
  const r = await page.request.post(`/api/games/${slug}/invites/link`, { data: { on: true } });
  const { link } = await r.json();
  expect((await who.post(`/api/join/${link}`, { data: {} })).ok()).toBe(true);
}

/** Finishes a ranked match of `source()`. */
export async function finish(api: APIRequestContext, game: string) {
  const m = await (await api.post('/api/matches', { data: { game, fresh: true } })).json();
  for (let seq = 0; seq < 3; seq++)
    expect(
      (await api.post(`/api/matches/${m.id}/moves`, { data: { move: ['tap'], seq } })).ok(),
    ).toBe(true);
}

export async function cleanUp(page: Page) {
  const r = await page.request.get('/api/maker/games');
  if (!r.ok()) return;
  for (const g of await r.json())
    await page.request.post(`/api/maker/games/${g.id}/delete`, { data: {} });
}

/** The game page's Scores or Details dialog, while it is open. */
export const detailsOf = (page: Page) =>
  page.getByRole('dialog').filter({ has: page.locator('.game-details') });

/** Opens the game page's Scores or Details dialog unless it is open. */
export async function openPanel(page: Page) {
  const d = detailsOf(page);
  if (!(await d.isVisible())) await page.locator('.topbar [data-details]').click();
  await expect(d).toBeVisible();
  return d;
}

/** Closes the game page's Scores or Details dialog. */
export async function closePanel(page: Page) {
  const d = detailsOf(page);
  await d.locator('.dialog-head').first().getByRole('button', { name: 'Close' }).click();
  await expect(d).toHaveCount(0);
}

/** A game action kept under More, whether or not More is open. */
export const foldedAction = (page: Page, name: string) =>
  page.locator('.folded > .bar-btn').filter({ has: page.getByText(name, { exact: true }) });

/** Opens the More menu of a game page, or the More dialog on phones. */
export async function openMore(page: Page) {
  await page.locator('.topbar [data-more]').click();
  await expect(page.locator('.folded-place .folded, .menu-list .folded')).toBeAttached();
  return page.locator('.folded');
}

/** A game action such as Share or Forfeit, opening More when it is kept there. */
export async function gameAction(page: Page, name: string) {
  await page.locator('.topbar [data-details]').waitFor({ state: 'attached' });
  const held = foldedAction(page, name);
  const shown = page.getByRole('button', { name, exact: true });
  await expect(held.or(shown).first()).toBeAttached();
  if (!(await held.count())) return shown;
  if (!(await held.isVisible())) await openMore(page);
  return held;
}

let people = 0;
/** A player of a test server, signed in in a browser of their own. */
export async function player(
  s: { cookie(name: string): Promise<{ name: string; value: string; url: string }> },
  browser: Browser,
  like: Page,
  name: string,
) {
  const context = await browser.newContext({ viewport: like.viewportSize() });
  const who = `${name}${++people}`;
  await context.addCookies([await s.cookie(who)]);
  return { page: await context.newPage(), name: who };
}

/** Seats `page` and a second player at a new table of `slug`. `start` begins a game that seats more. */
export async function seatTwo(
  page: Page,
  browser: Browser,
  baseURL: string,
  slug: string,
  ranked = false,
  start = false,
) {
  const ada = unique('ada');
  const bo = unique('bo');
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, ada);
  await signIn(guest.request, bo);
  await page.goto(`/play/${slug}?mode=online`);
  if (ranked) await page.getByRole('switch', { name: 'Ranked' }).check();
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();
  if (start) await page.getByRole('button', { name: 'Start with 2 players' }).click();
  for (const p of [page, guest]) await expect(p.locator('.game-frame[data-ready]')).toBeVisible();
  return {
    ada,
    bo,
    guest,
    host: page.frameLocator('iframe'),
    away: guest.frameLocator('iframe'),
    close: () => other.close(),
  };
}

/**
 * Waits until the server's copy of a match shows what a screen already does.
 * The device that hosts a match shows each move before the server has it.
 */
export async function saved<T>(look: () => Promise<T>, done: (now: T) => boolean): Promise<T> {
  let now = await look();
  await expect
    .poll(async () => {
      if (!done(now)) now = await look();
      return done(now);
    })
    .toBe(true);
  return now;
}

/** Returns from a match to the game's setup screen. */
export async function toSetup(page: Page) {
  await page.locator('.topbar a.back').click();
  await expect(page.locator('.entry')).toBeVisible();
}

const addComputer = (page: Page) => page.getByRole('button', { name: /^Add (\d+ )?computers?$/ });

/** Seats `total` players in all at a table by adding computer players one at a time. */
async function fillSeats(page: Page, total: number) {
  const count = page.getByRole('heading', { name: /^Players \d+ of/ });
  for (let n = Number((await count.locator('span').innerText()).split(' ')[0]); n < total; n++) {
    await addComputer(page).click();
    await expect(count).toContainText(`${n + 1} of`);
  }
}

/** Opens a menu and picks the option with `value`, or the one at `index`. */
export async function pick(control: Locator, value: string | { index: number }) {
  await control.click();
  const list = control.page().getByRole('listbox');
  await (typeof value === 'string'
    ? list.locator(`[data-value="${value}"]`)
    : list.getByRole('option').nth(value.index)
  ).click();
  await expect(list).toHaveCount(0);
}

/** Picks one option on the setup screen, whether shown as buttons or a menu. */
export async function choose(page: Page, label: string, value: string) {
  const control = page.locator('.options').getByLabel(label, { exact: true });
  if (label === 'Computer players') {
    // A table shows this choice once a computer player sits down.
    await control.or(addComputer(page)).first().waitFor();
    if (!(await control.count())) await addComputer(page).click();
  }
  if (label === 'Players in total') {
    await page.getByRole('button', { name: /^Start with/ }).waitFor();
    if (!(await control.count())) return fillSeats(page, Number(value));
  }
  await control.waitFor();
  if ((await control.getAttribute('role')) === 'combobox') await pick(control, value);
  else await control.locator(`[data-value="${value}"]`).click();
}

/** Starts a new game from the setup screen. */
export async function startGame(page: Page) {
  await page.getByRole('button', { name: /^Start (game|practice)$/ }).click();
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
}

/** Changes one choice on the setup screen and starts a new game with it. */
export async function reconfigure(page: Page, label: string, value: string) {
  await toSetup(page);
  await choose(page, label, value);
  await startGame(page);
}

/** The rules of the game on the page, while they are open. */
export const rulesOf = (page: Page) => page.getByRole('dialog', { name: 'How to play' });

/** Closes the rules a newcomer sees and waits for the match that follows. */
export async function readRules(page: Page) {
  await rulesOf(page).getByRole('button', { name: 'Start playing' }).click();
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
}

/** Records what reaches the clipboard, or the share sheet of a touch screen. */
export async function listen(p: Page, sheet: boolean) {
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
