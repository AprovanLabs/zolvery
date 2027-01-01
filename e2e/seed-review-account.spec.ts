// Runs the script that prepares app review accounts against the built server.
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { type APIRequestContext, expect, request, test } from '@playwright/test';
import {
  LATEST_WIDGET,
  type TableBrief,
  type TableSummary,
  WIDGET_LEVEL_HEADER,
  WIDGET_STAGE_LEVEL,
  type WidgetCatalog,
  type WidgetState,
} from 'zolvery/platform';
import { billingServer } from './billing-server';
import { signIn, unique } from './people';

const SCRIPT = 'scripts/seed-review-account.mjs';
const GAMES = ['reversi', 'four-in-a-row'];
const PLAIN = 'mancala';
const DAILY = 'yacht-dice';
const headers = { [WIDGET_LEVEL_HEADER]: String(WIDGET_STAGE_LEVEL) };

let s: Awaited<ReturnType<typeof billingServer>>;
let dir: string;
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'seed-'));
  s = await billingServer({ ZOLVERY_FLAGS: 'zolvery-widget-matches', DATA_DIR: dir });
});
test.afterAll(async () => {
  await s?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function seed(origin: string, codes: string[], ...args: string[]) {
  const [review, partner, gone] = codes.map((c) => `${c}@example.test`);
  return new Promise<{ code: number; out: string }>((done) => {
    execFile(
      process.execPath,
      [SCRIPT, '--dev', '--origin', origin, '--delete-name', codes[2], ...args],
      {
        env: {
          PATH: process.env.PATH,
          REVIEW_EMAIL: review,
          PARTNER_EMAIL: partner,
          DELETE_EMAIL: gone,
        },
      },
      (e, out, err) => done({ code: e ? 1 : 0, out: out + err }),
    );
  });
}
const codes = () => [unique('rev'), unique('opp'), unique('del')];

async function player(code: string) {
  const api = await request.newContext({ baseURL: s.url });
  await signIn(api, code);
  const get = async <T>(path: string): Promise<T> => (await api.get(`/api${path}`)).json();
  const post = async (path: string, data: object = {}) => {
    const r = await api.post(`/api${path}`, { data });
    expect(r.ok(), await r.text()).toBe(true);
    return r.json();
  };
  const latest = async (data: object = {}): Promise<WidgetState> =>
    (await api.post(`/api/widgets/${LATEST_WIDGET}`, { data, headers })).json();
  return { api, get, post, latest, id: (await get<{ id: string }>('/account')).id };
}
type Player = Awaited<ReturnType<typeof player>>;

async function open(host: Player, guest: Player, game: string, casual = true) {
  const { id } = await host.post('/tables', {
    game,
    pace: 'unhurried',
    casual,
    direct: false,
    players: 2,
  });
  const t = await guest.post(`/tables/${id}/join`);
  if (t.status !== 'playing') await host.post(`/tables/${id}/start`);
  return id as string;
}
const brief = (p: Player, id: string) => p.get<TableBrief>(`/tables/${id}/brief`);
const tables = async (p: Player) =>
  Object.fromEntries((await p.get<TableSummary[]>('/tables')).map((t) => [t.game, t]));
const listed = async (api: APIRequestContext) =>
  ((await (await api.get('/api/widgets', { headers })).json()) as WidgetCatalog).games
    .map((g) => g.slug)
    .filter((id) => id.startsWith('_table_'));

async function seeded(origin: string, who: string[], ...args: string[]) {
  const r = await seed(origin, who, '--yes', ...args);
  expect(r.code, r.out).toBe(0);
  return r.out;
}

/** Leaves a table's match on rules the server no longer has, as an update to its game does. */
async function strand(p: Player, id: string) {
  const match = (await brief(p, id)).match!.id;
  const old = '0'.repeat(32);
  const db = new DatabaseSync(join(dir, 'zolvery.db'));
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare(
    `INSERT OR IGNORE INTO match_versions (version, manifest, frame)
     SELECT ?, manifest, frame FROM match_versions
     WHERE version = (SELECT version FROM matches WHERE id = ?)`,
  ).run(old, match);
  db.prepare('INSERT OR IGNORE INTO match_rules (version, digest) VALUES (?, ?)').run(old, 'old');
  db.prepare('UPDATE matches SET version = ? WHERE id = ?').run(old, match);
  db.close();
  // Drops what the server remembers of the match.
  await s.restart({});
  expect((await p.api.get(`/api/matches/${match}`)).status()).toBe(410);
  expect((await brief(p, id)).status).toBe('playing');
}

test('only plans without --yes', async () => {
  const r = await seed('http://127.0.0.1:9', codes());
  expect(r.code, r.out).toBe(0);
  expect(r.out).toContain('Dry run');
  for (const g of [DAILY, ...GAMES]) expect(r.out).toContain(g);
});

test('leaves matches the widget can play and keeps them on a rerun', async () => {
  const who = codes();
  await seeded(s.url, who);
  const review = await player(who[0]);
  const partner = await player(who[1]);

  const first = await tables(review);
  expect(Object.keys(first).sort()).toEqual([...GAMES].sort());
  for (const g of GAMES) {
    expect(first[g].myTurn).toBe(true);
    expect((await brief(review, first[g].id)).host.id).toBe(partner.id);
  }
  const shown = await review.latest();
  expect(shown.game.path).toContain(`/table/${first[GAMES[1]].id}`);
  expect(shown.taps.length).toBeGreaterThan(0);
  expect(shown.action?.id).toBe('next');
  expect((await partner.get<{ me: unknown }>(`/games/${DAILY}/boards/today`)).me).toBeTruthy();

  await seeded(s.url, who);
  expect(await tables(review)).toEqual(first);

  // A reviewer's move and a block are undone.
  await review.latest({ token: shown.token, cell: shown.taps[0] });
  await seeded(s.url, who);
  const second = await tables(review);
  expect(second[GAMES[1]].id).not.toBe(first[GAMES[1]].id);
  expect(second[GAMES[1]].myTurn).toBe(true);

  await review.post(`/blocks/${partner.id}`, { blocked: true });
  await seeded(s.url, who);
  expect(await review.get('/blocks')).toEqual([]);
  expect(Object.keys(await tables(review)).sort()).toEqual([...GAMES].sort());
});

test('closes other tables between the two accounts', async () => {
  const who = codes();
  const review = await player(who[0]);
  const partner = await player(who[1]);
  await seeded(s.url, who, '--no-widget');
  expect(Object.keys(await tables(review))).toEqual([PLAIN]);

  const done = await open(partner, review, GAMES[1]);
  await review.post(`/tables/${done}/forfeit`, { match: (await brief(review, done)).match!.id });
  await open(partner, review, GAMES[0], false);
  await open(review, partner, GAMES[1]);

  await seeded(s.url, who);
  const now = await tables(review);
  expect(Object.keys(now).sort()).toEqual([...GAMES].sort());
  expect((await listed(review.api)).sort()).toEqual(GAMES.map((g) => `_table_${now[g].id}`).sort());
  expect((await review.get<{ casual: boolean }>(`/tables/${now[GAMES[0]].id}`)).casual).toBe(true);

  await seeded(s.url, who, '--max-age-hours', '0');
  expect((await tables(review))[GAMES[1]].id).not.toBe(now[GAMES[1]].id);
});

test('replaces tables stranded by an update to their game', async () => {
  const who = codes();
  const review = await player(who[0]);
  const partner = await player(who[1]);

  await seeded(s.url, who, '--no-widget');
  const waiting = (await tables(review))[PLAIN].id;
  await strand(review, waiting);
  await seeded(s.url, who, '--no-widget');
  const replaced = (await tables(review))[PLAIN];
  expect(replaced.id).not.toBe(waiting);
  expect(replaced.myTurn).toBe(true);

  // One where the opponent has yet to move.
  await review.post(`/tables/${replaced.id}/forfeit`, {
    match: (await brief(review, replaced.id)).match!.id,
  });
  const unmoved = await open(partner, review, PLAIN);
  await strand(review, unmoved);
  await seeded(s.url, who, '--no-widget');
  expect((await tables(review))[PLAIN].id).not.toBe(unmoved);
  expect((await tables(review))[PLAIN].myTurn).toBe(true);

  // Forfeiting a ranked match needs its rules too.
  const ranked = await open(partner, review, PLAIN, false);
  await strand(review, ranked);
  await seeded(s.url, who);
  const first = await tables(review);
  expect(Object.keys(first).sort()).toEqual([...GAMES].sort());

  await strand(review, first[GAMES[0]].id);
  await seeded(s.url, who);
  const second = await tables(review);
  expect(Object.keys(second).sort()).toEqual([...GAMES].sort());
  expect(second[GAMES[0]].id).not.toBe(first[GAMES[0]].id);
});

test('stops before seeding while matches in widgets are off', async ({ baseURL }) => {
  const who = codes();
  const r = await seed(baseURL!, who, '--yes');
  expect(r.code).toBe(1);
  expect(r.out).toContain('zolvery-widget-matches');
  expect(r.out).not.toContain(DAILY);
  expect(await seeded(baseURL!, who, '--no-widget')).toContain(`${PLAIN} table waiting`);
});
