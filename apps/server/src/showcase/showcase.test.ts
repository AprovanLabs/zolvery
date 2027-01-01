import { afterEach, beforeEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import {
  entryLine,
  entryLinkAt,
  entryPath,
  lastRound,
  readEntryLink,
  roundBefore,
  sharedStanding,
} from 'zolvery/platform';
import { type Game, type Json, periodKey, platformDay, type VoteManifest } from 'zolvery/runtime';
import { cookieFrom, signInFrom } from '../auth/testing';
import { BOARDS } from '../boards/service';
import { isJudgedRanking } from '../core/ranking';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import previews, { withTags } from '../previews';
import { drawEntry } from '../previews/draw';
import { summarizeEntry } from '../previews/entry';
import tables from '../tables';
import showcase from '.';

const creative = (board: object): Game =>
  defineGame({
    name: 'Creative',
    daily: { content: ({ day }: any) => `Content of ${day}` },
    setup: ({ dealt, content, challenge }) => ({
      dealt,
      challenge,
      content: content ?? null,
      line: null as string | null,
      done: false,
    }),
    moves: {
      enter(s: any, line: string | null) {
        s.line = line;
        s.done = true;
      },
    },
    end: (s) => (s.done ? { winners: [0] } : null),
    boards: {
      today: {
        title: 'Today',
        period: 'day',
        prompt: () => 'A prompt',
        entry: (s: any) => s.line,
        ...(board as any),
      },
    },
  });
const games = {
  rate: creative({ votes: { style: 'rate', entrantsOnly: false, showcase: 3 } }),
  split: creative({
    entry: (s: any) => s.line && { choices: [s.line, 'Mud'] },
    votes: { style: 'split', entrantsOnly: false, minimum: 2, showcase: 5 },
  }),
  riddle: creative({
    entry: (s: any) => s.line && { text: s.line, preview: 'A hint', reveal: 'cat' },
    examples: () => [{ entry: 'House riddle', secret: 'dog' }],
    votes: { style: 'play', unit: 'fooled', showcase: 4 },
    deal: {
      count: 3,
      secret: (s: any) => `secret ${s.line}`,
      judge: (s: any) => s.dealt.map(() => 1),
    },
  }),
};

let a: Awaited<ReturnType<typeof arena>>;
beforeEach(async () => {
  a = await arena(games, ['ann', 'bo', 'cy'], [moderation, tables, previews, showcase]);
});
afterEach(() => a.close());

const boards = () => a.app.services.get(BOARDS);
const def = async (g: string) => (await a.app.catalog.get(g))!.manifest.boards[0] as VoteManifest;
const ranking = () => {
  const rk = a.app.rankings.get('votes');
  if (!isJudgedRanking(rk)) throw new Error('No judged ranking');
  return rk;
};
const id = (who: string) => a.ids[who] ?? who;
const put = async (g: string, who: string, entry: Json, day = platformDay(), more = {}) => {
  const board = await def(g);
  await ranking().apply({
    game: g,
    board,
    period: periodKey(board.period, day)!,
    match: 'seed',
    durationMs: 0,
    entries: [{ board: 'today', seat: 0, kind: 'votes', entry, player: id(who), ...more }],
  });
  return (await boards().sharing.idOf(g, board, id(who), day))!;
};
/** Gives an entry these votes from strangers. */
const judge = async (g: string, entry: string, day: string, values: number[]) => {
  const board = await def(g);
  const period = periodKey(board.period, day)!;
  for (const [i, value] of values.entries())
    await ranking().apply({
      game: g,
      board,
      period,
      match: `${entry}-${i}`,
      durationMs: 0,
      dealtFrom: period,
      entries: [
        {
          board: 'today',
          seat: 0,
          kind: 'votes',
          entry: null,
          player: `j${i}`,
          dealing: [entry],
          judged: [value],
        },
      ],
    });
  await ranking().settle();
};
const past = async (g: string, back = 0) => {
  const d = await def(g);
  let r = lastRound(d, Date.now())!;
  for (let i = 0; i < back; i++) r = roundBefore(d, r)!;
  return r.day;
};
const linkOf = async (g: string, who: string): Promise<string> =>
  (await a.as(who)(`/games/${g}/boards/today/entries`)).body.ownLink;
/** Posts as someone new without an account and keeps them as `key`. */
const stranger = async (key: string, path: string, body: unknown) => {
  const res = await fetch(`${a.url}/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const out = await res.json();
  a.cookies[key] = cookieFrom(res, 'session')!;
  expect(a.cookies[key], JSON.stringify(out)).toBeTruthy();
  return out;
};
const rows = (table: string) => a.app.store.all<any>(`SELECT * FROM ${table}`);

it('reads links and words places', () => {
  const u = '0b7dada7-5fef-5318-964c-ce714ab6e2e9';
  expect(readEntryLink(`${u}-0011223344556677`)).toEqual({ id: u, key: '0011223344556677' });
  expect(readEntryLink('nope')).toBeNull();
  expect(entryLinkAt(entryPath(u))).toBe(u);
  expect(entryLinkAt(`/e/${u}/more`)).toBeNull();
  expect(sharedStanding(3, 40)).toBe('#3 of 40');
  expect(sharedStanding(30, 400)).toBe('Top 10% of 400');
  expect(sharedStanding(300, 400)).toBeNull();
  expect(sharedStanding(1, 3)).toBeNull();
  expect(entryLine({ title: 'Owl', lines: ['Hoot', 'Hoot'] })).toBe('Owl: Hoot / Hoot');
});

it('opens a sealed entry only through its author’s link and keeps likes private', async () => {
  await a.play('ann', 'rate', ['enter', 'Hello there']);
  const link = await linkOf('rate', 'ann');
  const { id: plain, key } = readEntryLink(link)!;
  expect(key).toBeTruthy();
  expect((await a.as('bo')(`/entries/${plain}`)).status).toBe(404);
  expect((await a.as('bo')(`/entries/${plain}-0000000000000000`)).status).toBe(404);
  expect((await a.as('ann')(`/entries/${plain}`)).body).toMatchObject({ own: true, link });

  const seen = (await a.as(null)(`/entries/${link}`)).body;
  expect(seen).toMatchObject({
    id: plain,
    link,
    game: 'rate',
    entry: 'Hello there',
    name: 'Ann',
    round: { prompt: 'A prompt', sealed: true },
  });
  expect(seen.likes).toBeUndefined();
  expect(seen.votes).toBeUndefined();

  expect((await a.as('ann')(`/entries/${link}/like`, { on: true })).status).toBe(403);
  expect((await a.as('bo')(`/entries/${link}/like`, { on: true })).body).toMatchObject({
    liked: true,
  });
  expect(await stranger('v', `/entries/${link}/like`, { on: true })).toMatchObject({
    liked: true,
  });
  expect((await a.as('ann')(`/entries/${link}`)).body.likes).toBe(2);
  expect((await rows('board_entries')).find((r) => r.id === plain).votes).toBe(0);

  // Signing in keeps the like.
  a.cookies.v = (await signInFrom(a, 'cy', a.cookies.v, '/')).cookie;
  expect((await a.as('cy')(`/entries/${link}`)).body.liked).toBe(true);
  expect((await a.as('cy')(`/entries/${link}/like`, { on: false })).body.liked).toBeUndefined();

  await a.as('cy')(`/blocks/${a.ids.ann}`, { blocked: true });
  expect((await a.as('cy')(`/entries/${link}`)).status).toBe(404);
  await boards().hide('rate', await def('rate'), a.ids.ann, true);
  expect((await a.as('bo')(`/entries/${link}`)).status).toBe(404);
  await boards().hide('rate', await def('rate'), a.ids.ann, false);
  await boards().reset('rate', 'today');
  expect((await a.as('bo')(`/entries/${link}`)).status).toBe(404);

  await a.remove('ann');
  expect(await rows('board_reactions')).toEqual([]);
});

it('counts arrivals by game and kind and keeps fans from judging the author', async () => {
  await a.play('ann', 'rate', ['enter', 'Mine']);
  const link = await linkOf('rate', 'ann');
  expect((await a.as('ann')(`/entries/${link}/arrive`, { ref: 'entry' })).status).toBe(200);
  await a.as(null)(`/entries/${link}/arrive`, { ref: 'entry' });
  await a.as('bo')(`/entries/${link}/arrive`, { ref: 'entry' });
  await a.as('bo')(`/entries/${link}/arrive`, { ref: 'other' });
  expect((await a.as('bo')('/arrivals')).status).toBe(403);
  expect((await a.as('mod')('/arrivals')).body.rows).toEqual([
    { game: 'rate', name: 'Creative', kind: 'entry', visits: 2 },
  ]);

  // In a small round the author's entry is still dealt.
  const sheet = async (who: string) =>
    (await a.as(who)('/games/rate/boards/today/entries')).body.entries[0];
  expect((await sheet('bo')).entry).toBe('Mine');

  for (let i = 0; i < 30; i++) await put('rate', `p${i}`, `Line ${i}`);
  // Everyone else's entry has more votes, so Ann's would come first.
  await a.app.store.run('UPDATE board_entries SET votes = 1 WHERE player != ?', a.ids.ann);
  expect((await sheet('bo')).entry).not.toBe('Mine');
  await a.as('cy')('/matches', { game: 'rate', arrived: [link, 'junk'] });
  expect((await sheet('cy')).entry).not.toBe('Mine');
  expect((await sheet('mod')).entry).toBe('Mine');
});

it('shows the best past entries and lets anyone answer split ones', async () => {
  const one = await past('split');
  const two = await past('split', 1);
  const even = await put('split', 'ann', { choices: ['Tea', 'Coffee'] }, one);
  const lean = await put('split', 'bo', { choices: ['Cake', 'Mud'] }, one);
  const old = await put('split', 'p1', { choices: ['Up', 'Down'] }, two);
  await put('split', 'p2', { choices: ['No', 'Votes'] }, one);
  await put('split', 'p3', { choices: ['Still', 'Open'] });
  await judge('split', even, one, [0, 1]);
  await judge('split', lean, one, [0, 0]);
  await judge('split', old, two, [0, 1]);

  const path = '/games/split/boards/today/showcase';
  const list = (await a.as(null)(path)).body.entries;
  expect(list.map((e: any) => e.id)).toEqual([even, old, lean]);
  expect(list[0].votes).toBeUndefined();
  expect((await a.as('ann')(path)).body.entries.map((e: any) => e.id)).toEqual([old, lean]);

  expect((await a.as('cy')(`/entries/${even}/answer`, { value: 2 })).status).toBe(400);
  const got = await stranger('v', `/entries/${even}/answer`, { value: 1 });
  expect(got).toMatchObject({ mine: 1, votes: 2, sum: 1 });
  expect((await a.as('v')(`/entries/${even}/answer`, { value: 0 })).body.mine).toBe(1);
  expect((await a.as('v')(path)).body.entries[0]).toMatchObject({ mine: 1, votes: 2 });
  expect((await rows('board_entries')).find((r) => r.id === even).votes).toBe(2);

  await boards().hide('split', await def('split'), a.ids.ann, true, one);
  expect((await a.as(null)(path)).body.entries).toHaveLength(2);
  await boards().drain('j0');
  expect(await rows('board_reactions')).toHaveLength(1);
});

it('tells the place of a finished entry', async () => {
  const day = await past('rate');
  const ids: string[] = [];
  for (let i = 0; i < 6; i++) {
    ids.push(await put('rate', i ? `p${i}` : 'ann', `Line ${i}`, day));
    await judge('rate', ids[i], day, i ? [1, 1] : [3, 3]);
  }
  expect((await a.as('bo')(`/entries/${ids[0]}`)).body).toMatchObject({
    votes: 2,
    sum: 6,
    place: { rank: 1, total: 6 },
  });
  const own = (await a.as('ann')(`/entries/${ids[0]}`)).body.link;
  expect(own).not.toBe(ids[0]);
  expect((await a.as('ann')('/games/rate/boards/today')).body.ownLink).toBe(own);
  expect((await a.as('bo')('/games/rate/boards/today')).body.ownLink).toBeUndefined();

  // Whoever knows the author may block them with a report.
  const target = { kind: 'entry', game: 'rate', board: 'today', day, entry: ids[0] };
  const report = { reason: 'spam', block: true };
  expect((await a.as('bo')('/reports', { ...report, target })).status).toBe(400);
  const named = { ...target, player: a.ids.ann };
  expect((await a.as('bo')('/reports', { ...report, target: named })).status).toBe(200);
  expect((await a.as('bo')(`/entries/${ids[0]}`)).status).toBe(404);
});

it('plays one shared entry as a challenge that changes no ranking', async () => {
  await a.play('ann', 'riddle', ['enter', 'Whiskers']);
  const link = await linkOf('riddle', 'ann');
  const seen = (await a.as(null)(`/entries/${link}`)).body;
  expect(seen).toMatchObject({ playable: true, entry: { text: 'A hint' } });
  expect(JSON.stringify(seen)).not.toMatch(/Whiskers|secret/);
  expect((await a.as('ann')('/matches', { game: 'riddle', challenge: link })).status).toBe(403);
  expect((await a.as('bo')('/matches', { game: 'rate', challenge: link })).status).toBe(404);

  const m = await stranger('v', '/matches', { game: 'riddle', challenge: link });
  expect(m).toMatchObject({ guest: true, archived: true, ranked: false, today: { used: 0 } });
  expect(m.observation.state).toMatchObject({
    challenge: true,
    content: `Content of ${platformDay()}`,
    dealt: [{ secret: 'secret Whiskers', example: false }],
  });
  expect(m.observation.state.dealt).toHaveLength(1);
  const v = a.as('v');
  expect((await v('/matches', { game: 'riddle', challenge: link })).body.id).toBe(m.id);
  const end = await v(`/matches/${m.id}/moves`, { move: ['enter', 'Sneaky'], seq: 0 });
  expect(end.body.ok).toBe(true);
  const after = (await v(`/entries/${link}`)).body;
  expect(after).toMatchObject({ played: true, entry: { text: 'Whiskers' } });
  expect(after.entry.reveal).toBeUndefined();

  // The daily match is still there to play, and signing in keeps the challenge apart.
  const daily = (await v('/matches', { game: 'riddle' })).body;
  expect(daily.id).not.toBe(m.id);
  a.cookies.v = (await signInFrom(a, 'bo', a.cookies.v, '/')).cookie;
  const bo = a.as('bo');
  expect((await bo(`/entries/${link}`)).body.played).toBe(true);
  expect((await bo('/matches', { game: 'riddle', challenge: link })).body).toMatchObject({
    id: m.id,
    ranked: false,
  });
  const matches = a.app.services.get(MATCHES);
  expect((await matches.history(a.ids.bo, { casual: true })).matches).toEqual([]);

  const c = (await a.as('cy')('/matches', { game: 'riddle', challenge: link })).body;
  expect(c).toMatchObject({ archived: true, ranked: false });
  await a.as('cy')(`/matches/${c.id}/moves`, { move: ['enter', 'Also sneaky'], seq: 0 });
  await ranking().settle();
  expect(await rows('board_votes')).toEqual([]);
  expect((await rows('board_entries')).filter((r) => r.house === 0)).toHaveLength(1);

  await boards().hide('riddle', await def('riddle'), a.ids.ann, true);
  expect((await a.as('cy')(`/matches/${c.id}`)).status).toBe(404);
});

it('plays a past entry with the content of its day', async () => {
  const day = await past('riddle');
  const e = await put('riddle', 'ann', { text: 'Old', preview: 'Hint', reveal: 'dog' }, day, {
    secret: 'old secret',
  });
  await judge('riddle', e, day, [1, 0]);
  const path = '/games/riddle/boards/today/showcase';
  expect((await a.as('bo')(path)).body.entries).toMatchObject([
    { id: e, playable: true, entry: { text: 'Hint' } },
  ]);
  const m = (await a.as('bo')('/matches', { game: 'riddle', challenge: e })).body;
  expect(m.observation).toMatchObject({ day, state: { content: `Content of ${day}` } });
  await a.as('bo')(`/matches/${m.id}/moves`, { move: ['enter', null], seq: 0 });
  expect((await a.as('bo')(path)).body.entries[0]).toMatchObject({
    played: true,
    votes: 2,
    sum: 1,
    entry: { text: 'Old', reveal: 'dog' },
  });
});

it('previews a shared entry without giving it away', async () => {
  const preview = async (path: string) =>
    (await a.as(null)(`/preview?path=${encodeURIComponent(path)}`)).body;
  await a.play('ann', 'riddle', ['enter', 'Whiskers']);
  const link = await linkOf('riddle', 'ann');
  expect((await preview(entryPath(readEntryLink(link)!.id))).kind).toBe('site');
  const p = await preview(entryPath(link, 'entry'));
  expect(p).toMatchObject({
    kind: 'entry',
    title: "Ann's entry in Creative",
    description: 'Give it a try · A hint',
  });
  expect(p.url).toMatch(/\?ref=entry$/);
  expect(withTags('<title>x</title>', p)).toContain('noindex');
  const file = new URL(p.image.url).pathname;
  const res = await fetch(a.url + file);
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toMatch(/^private/);
  await boards().hide('riddle', await def('riddle'), a.ids.ann, true);
  expect((await fetch(a.url + file)).status).toBe(404);

  const day = await past('rate');
  const scene = {
    width: 200,
    height: 100,
    time: 2,
    shapes: [
      { rect: [-50, -50, 400, 300, 10], fill: 'tint' },
      { circle: [40, 50, 20], fill: 'accent', line: 'ink', move: [0, 0, 0, 2, 30, 0] },
      { oval: [100, 50, 20, 10], line: 'deep' },
      { path: [10, 90, 100, 60, 190, 90], smooth: true, closed: true, fill: 'soft' },
      { text: 'Hello', at: [100, 20], size: 5000 },
    ],
  };
  const e = await put('rate', 'bo', { title: 'A scene', scene } as unknown as Json, day);
  const shown = (await a.as(null)(`/entries/${e}`)).body;
  const s = summarizeEntry('Creative', shown);
  expect(s).toMatchObject({ title: 'A scene', player: 'Bo' });
  expect(drawEntry(s, null).length).toBeGreaterThan(1000);
  const pair = { ...s, scene: null, choices: ['Tea', 'Coffee'], call: '#1 of 9', placed: true };
  expect(drawEntry(pair, null).length).toBeGreaterThan(1000);
});
