import { readFileSync } from 'node:fs';
import {
  type APIRequestContext,
  type Browser,
  expect,
  type Page,
  request,
  type TestInfo,
  test,
} from '@playwright/test';
import { cardName, type Observation, type Random } from 'zolvery';
import { compileGame } from 'zolvery/compile';
import type { LiveMatch, Table, VoiceRequest } from 'zolvery/platform';
import { splitSummary, withSummary } from 'zolvery/runtime';
import { choose } from '../games/cards-and-marbles/bot';
import type { View } from '../games/cards-and-marbles/rules';
import { billingServer } from './billing-server';
import { closePanel, fits, foldedAction, idOf, openPanel, saved, signIn, unique } from './people';

let s: Awaited<ReturnType<typeof billingServer>>;
const cleanup: (() => unknown)[] = [];
let errors: string[] = [];
test.beforeAll(async () => {
  s = await billingServer({ ZOLVERY_FLAGS: 'zolvery-voice', ZOLVERY_AI_FAKE: '1' });
});
test.afterAll(() => s?.close());
test.afterEach(async () => {
  for (const f of cleanup.splice(0).reverse()) await f();
  const seen = errors;
  errors = [];
  expect(seen).toEqual([]);
});

async function post(api: APIRequestContext, path: string, data: object = {}) {
  const r = await api.post(`/api${path}`, { data });
  expect(r.ok(), await r.text()).toBe(true);
  return r.json();
}
const get = async <T>(api: APIRequestContext, path: string): Promise<T> =>
  (await api.get(`/api${path}`)).json();

/** A signed-in player in a browser of their own, with a stand-in microphone. */
async function player(browser: Browser, info: TestInfo, name: string, on = true) {
  const { viewport, isMobile, hasTouch, userAgent } = info.project.use;
  const context = await browser.newContext({
    baseURL: s.url,
    viewport,
    isMobile,
    hasTouch,
    userAgent,
    serviceWorkers: 'block',
  });
  cleanup.push(() => context.close());
  const who = unique(name);
  await signIn(context.request, who);
  const id = await idOf(context.request);
  if (on) await post(context.request, '/voice', { account: id, on: true });
  await context.addInitScript(
    ([id, on]) => {
      if (window !== top) return;
      if (on)
        localStorage.setItem(
          'zolvery.voice.agreed',
          JSON.stringify({ account: id, reader: 'typesafe' }),
        );
      const w = window as any;
      w.SpeechRecognition = class {
        onresult: ((e: unknown) => void) | null = null;
        start() {
          const done: unknown[] = [];
          w.__say = (transcript: string) => {
            done.push(Object.assign([{ transcript }], { isFinal: true }));
            this.onresult?.({ results: done });
          };
          w.__mic = true;
        }
        abort() {
          w.__mic = false;
        }
      };
    },
    [id, on] as const,
  );
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  const asked: VoiceRequest[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/api/voice/decide')) asked.push(r.postDataJSON());
  });
  return { page, api: context.request, who, id, asked };
}

async function absent(name: string) {
  const api = await request.newContext({ baseURL: s.url });
  cleanup.push(() => api.dispose());
  await signIn(api, unique(name));
  return api;
}

const pill = (p: Page) => p.locator('.voice-pill');
const toggle = (p: Page) => p.locator('.topbar').getByRole('button', { name: 'Voice control' });
const modes = (p: Page) => p.getByRole('group', { name: 'Voice control' });
const frame = (p: Page) => p.frameLocator('iframe');
const ready = (p: Page) => expect(p.locator('.game-frame[data-ready]')).toBeVisible();
const cell = (p: Page, r: number, c: number) =>
  frame(p).getByRole('button', { name: new RegExp(`^Row ${r}, column ${c},`) });
async function say(p: Page, text: string) {
  await p.waitForFunction(() => (window as any).__mic);
  await p.evaluate((t) => (window as any).__say(t), text);
}
/** Says a move and plays it without waiting out the countdown. */
async function play(p: Page, text: string) {
  await say(p, text);
  await expect(pill(p)).toHaveAttribute('data-kind', 'go');
  await say(p, 'yes');
}
const apart = (p: Page) =>
  expect
    .poll(async () => {
      const f = (await p.locator('.play-stage').boundingBox())!;
      const d = (await pill(p).boundingBox())!;
      return f.y + f.height <= d.y + 1 || f.x + f.width <= d.x + 1;
    })
    .toBe(true);

test('two players play a casual table by voice @phone', async ({ browser }, info) => {
  test.setTimeout(60_000);
  const ada = await player(browser, info, 'ada', false);
  const bo = await player(browser, info, 'bo');

  // Turned on while opening the table, and shown again in its lobby.
  await ada.page.goto('/play/tic-tac-toe?mode=online');
  await modes(ada.page).getByRole('button', { name: 'Voice' }).click();
  await ada.page
    .getByRole('dialog', { name: 'Play by voice' })
    .getByRole('button', { name: 'Turn on' })
    .click();
  await expect.poll(async () => (await get<any>(ada.api, '/voice')).on).toBe(true);
  await ada.page.getByRole('button', { name: 'Open a table' }).click();
  await expect(ada.page.getByRole('heading', { name: 'Preferences' })).toBeVisible();
  await expect(modes(ada.page).getByRole('button', { name: 'Voice' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await fits(ada.page)).toBe(true);

  const id = new URL(ada.page.url()).pathname.split('/').pop()!;
  await bo.page.goto(`/table/${id}`);
  await bo.page.getByRole('button', { name: 'Join table' }).click();
  for (const p of [ada, bo]) {
    await ready(p.page);
    await expect(p.page.locator('.play-top')).toHaveAttribute('data-direct', 'direct', {
      timeout: 20_000,
    });
  }
  const table = await get<Table>(ada.api, `/tables/${id}`);
  const [first, second] =
    table.match!.observation.turn[0] === table.match!.observation.me ? [ada, bo] : [bo, ada];

  await expect(pill(first.page)).toHaveText('Listening');
  await expect(pill(second.page)).toHaveText('Waiting for your turn');
  await apart(first.page);
  expect(await fits(first.page)).toBe(true);

  await say(second.page, 'row 1 column 1');
  await expect(pill(second.page)).toContainText("It's not your turn");
  expect(second.asked).toHaveLength(0);

  await play(first.page, 'row 1 column 1');
  await expect(cell(second.page, 1, 1)).not.toHaveAccessibleName(/empty/);
  await expect(pill(second.page)).toHaveText('Listening');
  await expect(pill(first.page)).toHaveText('Waiting for your turn');

  // A command that needs the model carries no names.
  await second.page.route('**/api/voice/decide', (r) => r.fulfill({ json: { kind: 'miss' } }));
  await say(second.page, `somewhere sneaky against ${first.who}`);
  await expect.poll(() => second.asked.length).toBe(1);
  const told = JSON.stringify(second.asked[0]);
  expect(told).toContain('Player');
  expect(told).not.toContain(ada.who);
  expect(told).not.toContain(bo.who);
  await expect(pill(second.page)).toHaveAttribute('data-kind', 'idle');

  await play(second.page, 'row 2 column 1');
  await expect(cell(first.page, 2, 1)).not.toHaveAccessibleName(/empty/);
  await play(first.page, 'row 1 column 2');
  await expect(pill(second.page)).toHaveText('Listening');
  // Touch and voice mix.
  await cell(second.page, 2, 2).click();
  await expect(pill(first.page)).toHaveText('Listening');
  await play(first.page, 'row 1 column 3');

  await expect(first.page.getByRole('button', { name: 'Rematch' })).toBeVisible();
  await expect(pill(first.page)).toHaveText('Game over');
  await first.page.getByRole('button', { name: 'Rematch' }).click();
  await second.page.getByRole('button', { name: 'Accept rematch' }).click();
  await expect(cell(first.page, 1, 1)).toHaveAccessibleName(/empty/);
  await expect(pill(second.page)).toHaveText('Listening');
  await play(second.page, 'row 3 column 3');
  await expect(cell(first.page, 3, 3)).not.toHaveAccessibleName(/empty/);

  // Each player's choice is their own.
  const panel = await openPanel(first.page);
  await panel
    .getByRole('group', { name: 'Voice control' })
    .getByRole('button', { name: 'Touch' })
    .click();
  await closePanel(first.page);
  await expect(pill(first.page)).toHaveCount(0);
  await expect(pill(second.page)).toBeVisible();
});

test('plays by voice at a turn-based table the server runs', async ({ browser }, info) => {
  const ada = await player(browser, info, 'ada');
  const bo = await player(browser, info, 'bo');
  const t: Table = await post(ada.api, '/tables', {
    game: 'tic-tac-toe',
    pace: 'unhurried',
    players: 2,
  });
  await ada.page.goto(`/table/${t.id}`);
  await ready(ada.page);
  await expect(pill(ada.page)).toHaveText('Listening');
  await apart(ada.page);
  await play(ada.page, 'row 2 column 2');
  await expect(cell(ada.page, 2, 2)).not.toHaveAccessibleName(/empty/);

  await post(bo.api, `/tables/${t.id}/join`);
  await bo.page.goto(`/table/${t.id}`);
  await expect(pill(bo.page)).toHaveText('Listening');
  await apart(bo.page);
  await play(bo.page, 'row 1 column 1');
  await expect(cell(ada.page, 1, 1)).not.toHaveAccessibleName(/empty/);
  await expect(pill(ada.page)).toHaveText('Listening');
  await apart(ada.page);
  const panel = await openPanel(ada.page);
  await expect(panel.getByRole('button', { name: 'Share table link' })).toBeVisible();
  await expect(panel.getByRole('group', { name: 'Voice control' })).toBeVisible();
  await closePanel(ada.page);
});

test('leaves ranked tables and spectators without voice', async ({ browser }, info) => {
  const ada = await player(browser, info, 'ada');
  const bo = await absent('bo');
  await ada.page.goto('/play/tic-tac-toe?mode=online');
  await expect(modes(ada.page)).toBeVisible();
  await ada.page.getByRole('switch', { name: 'Ranked' }).check();
  await expect(modes(ada.page)).toHaveCount(0);

  const ranked: Table = await post(ada.api, '/tables', { game: 'tic-tac-toe', casual: false });
  await ada.page.goto(`/table/${ranked.id}`);
  await expect(ada.page.getByRole('switch', { name: 'Ranked' })).toBeChecked();
  await expect(modes(ada.page)).toHaveCount(0);
  await post(bo, `/tables/${ranked.id}/join`);
  await ready(ada.page);
  await expect(foldedAction(ada.page, 'Forfeit')).toBeAttached();
  await expect(toggle(ada.page)).toHaveCount(0);
  await expect(pill(ada.page)).toHaveCount(0);

  const cy = await absent('cy');
  const casual: Table = await post(bo, '/tables', { game: 'tic-tac-toe' });
  await post(cy, `/tables/${casual.id}/join`);
  await ada.page.goto(`/table/${casual.id}`);
  await ready(ada.page);
  await expect(ada.page.getByText('This game is in progress')).toBeVisible();
  await expect(toggle(ada.page)).toHaveCount(0);
  await expect(pill(ada.page)).toHaveCount(0);
});

const random: Random = {
  next: () => 0.5,
  int: (min) => min,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
};

test('plays Cards and Marbles by voice from two devices @phone', async ({ browser }, info) => {
  test.setTimeout(90_000);
  const ada = await player(browser, info, 'ada');
  const bo = await player(browser, info, 'bo');
  const apis = [ada.api, bo.api, await absent('cy'), await absent('di')];
  const pages = [ada.page, bo.page];

  await ada.page.goto('/play/cards-and-marbles');
  await expect(modes(ada.page)).toBeVisible();

  const { id } = await post(ada.api, '/tables', { game: 'cards-and-marbles', direct: false });
  for (const a of apis.slice(1)) await post(a, `/tables/${id}/join`);
  const table: Table = await post(ada.api, `/tables/${id}/start`);
  const match = table.match!.id;
  const seen = async (i: number) =>
    (await get<LiveMatch>(apis[i], `/matches/${match}`)).observation as Observation<View>;
  for (const p of pages) {
    await p.goto(`/table/${id}`);
    await ready(p);
  }

  // The stand-in takes the first move offered, preferring one that plays at once.
  const offered: VoiceRequest[][] = [[], []];
  for (const i of [0, 1])
    await pages[i].route('**/api/voice/decide', (r) => {
      const ask = r.request().postDataJSON() as VoiceRequest;
      offered[i].push(ask);
      const k = ask.choices.findIndex((c) => !/^(Split|Choose|Play|Undo|Put)/.test(c));
      return r.fulfill({ json: { kind: 'go', pick: Math.max(0, k) } });
    });

  const played = [0, 0];
  let o = await seen(0);
  while ((played[0] < 2 || played[1] < 2) && !o.result) {
    const i = o.turn[0];
    const now = await seen(i);
    if (i > 1 || played[i] >= 2) {
      await post(apis[i], `/matches/${match}/moves`, {
        move: choose(now.state, now.me!, 'medium', random),
        seq: now.seq,
      });
      o = await seen(0);
      continue;
    }
    const p = pages[i];
    await expect(pill(p)).toHaveText('Listening');
    if (!played[i]) await apart(p);
    const before = offered[i].length;
    await say(p, 'something for this marble');
    await expect.poll(() => offered[i].length).toBe(before + 1);

    // Only this player's cards and no names reach the model.
    const told = JSON.stringify(offered[i][before]).toLowerCase();
    for (const c of now.state.hand) expect(told).toContain(cardName(c).toLowerCase());
    const shown = now.state.done.map((d) => d?.card);
    for (const c of (await seen(2)).state.hand)
      if (!shown.includes(c)) expect(told).not.toContain(cardName(c).toLowerCase());
    for (const who of [ada.who, bo.who]) expect(told).not.toContain(who);

    // A turn built in steps takes a few more commands.
    for (let k = 0; k < 8; k++) {
      // Steps toward a move apply at once.
      await expect(pill(p)).toHaveAttribute('data-kind', /^(go|done)$/);
      if ((await pill(p).getAttribute('data-kind')) === 'go') await say(p, 'yes');
      await expect(pill(p)).toHaveAttribute('data-kind', 'done');
      if ((await seen(i)).seq > now.seq) break;
      const was = await pill(p).innerText();
      await say(p, 'something for this marble');
      await expect.poll(() => offered[i].length).toBe(before + k + 2);
      await expect(pill(p)).not.toHaveText(was);
    }
    o = await saved(
      () => seen(0),
      (x) => x.seq > now.seq,
    );
    played[i]++;
  }
  expect(played).toEqual([2, 2]);
});

// A voice-only view for Tic Tac Toe that reaches its cells through free answers.
const ANSWERS = `
import { defineMini, MINI_INPUT, refuse } from 'zolvery';
const at = (cell, a11y) => ({ move: ['mark', cell], a11y });
export default defineMini({
  voiceOnly: true,
  view(s, { me, myTurn, draft }) {
    const them = 1 - me;
    return {
      draft: { name: 'plan' },
      news: [{ move: ['mark', MINI_INPUT], says: 'Over to {' + them + '}' }],
      moves: !myTurn ? [] : [
        { to: 'menu', label: 'Get ready', draft: true, quick: true, news: 'Ready' },
        ...(draft ? [{ to: 'menu', label: 'Take the middle', move: ['mark', 4] }] : []),
        { answer: { kind: 'number', a11y: 'Number a cell', hint: 'Say a cell', min: 1, max: 9,
          resolve: (n) => s.cells[n - 1] === null ? at(n - 1, 'Mark cell ' + n) : refuse('Taken by {' + them + '}') } },
        { answer: { kind: 'span', a11y: 'Span cells', resolve: ([lo]) => at(lo - 1, 'Mark cell ' + lo) } },
        { answer: { kind: 'letter', a11y: 'Letter a cell', resolve: (l) => at('abcdefghi'.indexOf(l), 'Mark ' + l) } },
        { answer: { a11y: 'Name a side', known: ['side'], resolve: (w) => w !== 'side' ? null : [
          at(3, 'Block {' + them + '} on the left'), at(5, 'Block {' + them + '} on the right')] } },
      ],
    };
  },
});`;

test('takes free answers in a voice-only view at a table', async ({ browser }, info) => {
  test.setTimeout(60_000);
  const kit = JSON.parse(readFileSync('dist/kit.json', 'utf8'));
  const built = await compileGame(
    {
      'game.tsx': `import { defineGame } from 'zolvery';
export const game = defineGame({ name: 'Answers', setup: () => ({}), moves: {} });
export default function View() { return null; }`,
      'mini.ts': ANSWERS,
    },
    kit,
  );
  const mini = splitSummary(built.rules).summary!;
  const ada = await player(browser, info, 'ada');
  const bo = await player(browser, info, 'bo');
  for (const { page } of [ada, bo])
    await page.route('**/rules.js', async (r) => {
      const res = await r.fetch();
      const body = withSummary(splitSummary(await res.text()).rules, mini);
      await r.fulfill({ response: res, body });
    });

  const { id } = await post(ada.api, '/tables', { game: 'tic-tac-toe' });
  await ada.page.goto(`/table/${id}`);
  await bo.page.goto(`/table/${id}`);
  await bo.page.getByRole('button', { name: 'Join table' }).click();
  for (const p of [ada, bo]) {
    await ready(p.page);
    await expect(p.page.locator('.play-top')).toHaveAttribute('data-direct', 'direct', {
      timeout: 20_000,
    });
  }
  const table = await get<Table>(ada.api, `/tables/${id}`);
  const [first, second] =
    table.match!.observation.turn[0] === table.match!.observation.me ? [ada, bo] : [bo, ada];

  await expect(pill(first.page)).toHaveText('Say a cell');
  await play(first.page, '1');
  await expect(cell(second.page, 1, 1)).not.toHaveAccessibleName(/empty/);
  await expect(pill(first.page)).toContainText(`Over to ${second.who}`);

  await expect(pill(second.page)).toHaveText('Say a cell');
  await say(second.page, '1');
  await expect(pill(second.page)).toContainText(`Taken by ${first.who}`);
  await play(second.page, 'between 4 and 6');
  await expect(cell(first.page, 2, 1)).not.toHaveAccessibleName(/empty/);

  await expect(pill(first.page)).toHaveText('Say a cell');
  await play(first.page, 'B as in bravo');
  await expect(cell(second.page, 1, 2)).not.toHaveAccessibleName(/empty/);

  await expect(pill(second.page)).toHaveText('Say a cell');
  await say(second.page, 'get ready');
  await expect(pill(second.page)).toContainText('Ready');
  await play(second.page, 'take the middle');
  await expect(cell(first.page, 2, 2)).not.toHaveAccessibleName(/empty/);
  expect([...first.asked, ...second.asked]).toHaveLength(0);

  // Choosing among results through the model sends seat numbers.
  await expect(pill(first.page)).toHaveText('Say a cell');
  await first.page.route('**/api/voice/decide', (r) =>
    r.fulfill({ json: { kind: 'go', pick: 1 } }),
  );
  await say(first.page, 'side');
  await expect(pill(first.page)).toHaveAttribute('data-kind', 'ask');
  await say(first.page, 'the sneaky one');
  await expect(cell(second.page, 2, 3)).not.toHaveAccessibleName(/empty/);
  expect(first.asked[0].choices.join()).toMatch(/Block Player [12] on the right/);
  expect(JSON.stringify(first.asked)).not.toContain(second.who);
});
