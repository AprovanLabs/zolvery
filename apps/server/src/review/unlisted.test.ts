import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { frameDocument, manifestFor } from '@aprovan/patchwork/frame';
import { createSandbox, type Executor } from '@aprovan/rules-sandbox';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildKit } from 'zolvery/compile';
import { createGuest, defineGame } from 'zolvery/guest';
import {
  type Actor,
  CHECKLIST,
  can,
  entryPath,
  type PlayerContent,
  TERMS_VERSION,
} from 'zolvery/platform';
import { directRules, type Game } from 'zolvery/runtime';
import { auth, cookieFrom, signIn } from '../auth/testing';
import boards from '../boards';
import type { Feature } from '../core/app';
import { type BuiltGame, builtCatalog } from '../core/catalog';
import { testServer } from '../core/testing';
import discovery from '../discovery';
import favorites from '../favorites';
import { ALL } from '../flags/contract';
import { switchable } from '../flags/testing';
import matches from '../matches';
import moderation from '../moderation';
import previews from '../previews';
import publish, { publicContentLimit } from '../publish';
import { LISTINGS } from '../publish/service';
import { screeningFeature } from '../screening';
import { fakeScreener } from '../screening/fake';
import showcase from '../showcase';
import { creative } from '../showcase/testing';
import stats from '../stats';
import tables from '../tables';
import { rally } from '../tables/testing';
import { usageFeature } from '../usage';
import review from '.';

const tap = defineGame({
  name: 'Tap',
  description: 'Tap once.',
  setup: () => ({ done: false }),
  moves: {
    stop(s) {
      s.done = true;
    },
  },
  end: (s) => (s.done ? { winners: [0] } : null),
  boards: { best: { title: 'Best', score: () => 1 } },
});
const daily = defineGame({
  ...tap,
  name: 'Daily',
  daily: { content: () => 1 },
  boards: { today: { title: 'Today', period: 'day', score: () => 1 } },
} as any) as Game;
const GAMES: Record<string, Game> = { tap, daily, rally };
const versionOf = (slug: string) =>
  (Object.keys(GAMES).indexOf(slug) + 1).toString(16).padStart(32, '0');

const DOC = frameDocument({ runtime: '0;', code: '', manifest: manifestFor('t'), cache: true });

let dir: string;
let s!: Awaited<ReturnType<typeof testServer>>;
type Who = { id: string; headers: { cookie: string } };
let ann: Who;
let bob: Who;
let ada: Who;
let mod: Who;

async function build(
  rename: Record<string, string> = {},
  content: Record<string, PlayerContent> = {},
) {
  const index: BuiltGame[] = [];
  for (const [slug, game] of Object.entries(GAMES)) {
    const version = versionOf(slug);
    const at = join(dir, 'games', version);
    await mkdir(join(at, 'data'), { recursive: true });
    await writeFile(join(at, 'rules.js'), version);
    await writeFile(join(at, 'frame.html'), DOC.html);
    await writeFile(join(at, 'icon'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await writeFile(join(at, 'card.png'), 'card');
    await writeFile(join(at, 'data.json'), '{"one":1}');
    await writeFile(join(at, 'data', 'one.json'), '1');
    index.push({
      slug: rename[slug] ?? slug,
      ...(rename[slug] ? { formerly: [slug] } : {}),
      ...(content[slug] ? { playerContent: content[slug] } : {}),
      version,
      author: 'Zolvery',
      ownerId: null,
      icon: `/g/${version}/icon`,
      iconType: 'image/svg+xml',
      manifest: await directRules(game).call('describe', {}),
      frame: `/f/${version}`,
      frameHeaders: DOC.headers,
      rules: `/g/${version}/rules.js`,
      guide: null,
      data: true,
    });
  }
  await writeFile(join(dir, 'games', 'index.json'), JSON.stringify(index));
}

async function boot(executor?: Executor, env?: NodeJS.ProcessEnv, more: Feature[] = []) {
  const guests = new Map(Object.entries(GAMES).map(([k, g]) => [versionOf(k), createGuest(g)]));
  s = await testServer(
    [
      auth,
      boards,
      matches,
      moderation,
      publish,
      tables,
      review,
      favorites,
      previews,
      stats,
      usageFeature({ shortest: 0 }),
      discovery,
      showcase,
      ...more,
    ],
    {
      env,
      dataDir: dir,
      catalog: await builtCatalog(join(dir, 'games'), null),
      executor: executor ?? {
        run: (p, [op, input]) =>
          JSON.parse(JSON.stringify(guests.get(p)!(op as any, JSON.parse(JSON.stringify(input))))),
      },
    },
  );
  ann = await signIn(s, 'ann', { name: 'Ann' });
  bob = await signIn(s, 'bob', { name: 'Bob' });
  ada = await signIn(s, 'ada', { name: 'Ada', maker: true });
  mod = await signIn(s, 'mod', { name: 'Mod', moderator: true });
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'zolvery-'));
  await mkdir(join(dir, 'web'));
  await writeFile(join(dir, 'web', 'index.html'), '<head><title>Zolvery</title></head>');
  await build();
  await writeFile(join(dir, 'games', 'card.png'), 'site');
});
afterEach(async () => {
  await s?.close();
  s = undefined as any;
  await rm(dir, { recursive: true, force: true });
});

const as = (who?: Who) => (path: string, body?: unknown) =>
  s.call(`/api${path}`, body, who?.headers);
const ok = async (who: Who | undefined, path: string, body?: unknown) => {
  const r = await as(who)(path, body);
  expect(r.status, `${path}: ${JSON.stringify(r.body)}`).toBe(200);
  return r.body;
};
const status = async (who: Who | undefined, path: string, body?: unknown) =>
  (await as(who)(path, body)).status;
const raw = (path: string, who?: Who) => fetch(s.url + path, { headers: who?.headers });
const unlist = (slug: string, on = true) => ok(mod, `/games/${slug}/unlisted`, { on });
const slugs = async (who: Who | undefined, path = '/games') =>
  ((await ok(who, path)) as { slug: string }[]).map((g) => g.slug);
const preview = (path: string, who?: Who) => ok(who, `/preview?path=${encodeURIComponent(path)}`);
async function play(who: Who, game: string) {
  const m = await ok(who, '/matches', { game, fresh: true });
  await ok(who, `/matches/${m.id}/moves`, { move: ['stop'], seq: 0 });
  return m;
}
async function guest(table: string, name = 'Gus') {
  const res = await fetch(`${s.url}/api/tables/${table}/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, terms: TERMS_VERSION }),
  });
  return res;
}

describe('unlisting a first-party game', () => {
  beforeEach(() => boot());

  it('is for moderators only', async () => {
    expect(await status(undefined, '/games/tap/unlisted', { on: true })).toBe(401);
    for (const who of [ann, ada])
      expect(await status(who, '/games/tap/unlisted', { on: true })).toBe(403);
    expect(await status(mod, '/games/tap/unlisted', { on: 'yes' })).toBe(400);
    expect(await status(mod, '/games/none/unlisted', { on: true })).toBe(404);
    expect(await slugs(undefined)).toContain('tap');
    await unlist('tap');
    await unlist('tap');
    expect(await status(ann, '/games/tap/unlisted', { on: false })).toBe(403);
    expect(await status(undefined, '/unlisted')).toBe(401);
    for (const who of [ann, ada]) expect(await status(who, '/unlisted')).toBe(403);
    expect(await ok(mod, '/unlisted')).toMatchObject([
      { slug: 'tap', private: true, unlisted: true },
    ]);
    await unlist('tap', false);
    await unlist('tap', false);
    expect(await slugs(mod, '/unlisted')).toEqual([]);
  });

  it('hides the game everywhere and keeps everything for its return', async () => {
    const v = versionOf('tap');
    const files = [
      `/f/${v}`,
      `/g/${v}/rules.js`,
      `/g/${v}/icon`,
      (await ok(undefined, '/games/tap')).icon,
      new URL((await preview('/play/tap')).image.url).pathname,
      `/g/${v}/data.json`,
      `/g/${v}/data/one`,
      `/preview/game/${v}.png`,
    ];
    for (const f of files) expect((await raw(f)).status, f).toBe(200);
    await ok(ann, '/favorites/tap', { account: ann.id, on: true });
    const done = await play(ann, 'tap');
    await play(ann, 'daily');
    const open = await ok(ann, '/matches', { game: 'tap', fresh: true });
    const history = async (who?: Who) => (await ok(who, `/players/${ann.id}/matches`)).played;
    expect(await history()).toBe(2);
    expect(Object.keys(await ok(ann, '/today'))).toContain('daily');
    expect((await preview('/play/tap')).kind).toBe('game');

    await unlist('tap');
    await unlist('daily');

    for (const who of [undefined, ann, ada]) {
      expect(await slugs(who)).toEqual(['rally']);
      expect(await slugs(who, '/shared')).toEqual([]);
      for (const rest of ['', '/boards', '/boards/best', '/today', '/unfinished'])
        expect(await status(who, `/games/tap${rest}`), rest).toBe(404);
      expect(await history(who)).toBe(0);
      expect(await ok(who, '/today')).toEqual({});
      expect((await preview('/play/tap', who)).kind).toBe('site');
    }
    expect(await (await raw('/play/tap')).text()).not.toContain('Tap');
    expect(await status(ada, '/remix/tap')).toBe(404);
    expect(await status(ada, '/remix/tap', {})).toBe(404);
    expect((await ok(ann, '/favorites')).games).toEqual([]);
    expect(await status(ann, '/favorites/tap', { account: ann.id, on: true })).toBe(404);
    expect(await status(ann, '/matches', { game: 'tap' })).toBe(404);
    expect(await status(ann, `/matches/${done.id}`)).toBe(404);
    expect(await status(ann, `/matches/${open.id}/moves`, { move: ['stop'], seq: 0 })).toBe(404);
    for (const f of files) expect((await raw(f)).status, f).toBe(404);

    // Moderators still reach it, through answers no cache keeps for others.
    expect(await slugs(mod)).toEqual(['rally']);
    expect(await slugs(mod, '/shared')).toEqual([]);
    expect((await slugs(mod, '/unlisted')).sort()).toEqual(['daily', 'tap']);
    for (const path of ['/api/games/tap', '/api/unlisted'])
      expect((await raw(path, mod)).headers.get('cache-control')).toBe('no-store');
    expect((await preview('/play/tap', mod)).kind).toBe('site');
    const g = await ok(mod, '/games/tap');
    expect(g).toMatchObject({ slug: 'tap', private: true, unlisted: true, data: true });
    const base = g.rules.replace('/rules.js', '');
    for (const f of [g.frame, g.rules, g.icon, `${base}/data.json`, `${base}/data/one`]) {
      const res = await raw(f);
      expect(res.status, f).toBe(200);
      expect(res.headers.get('cache-control')).toContain('private');
    }
    expect((await raw(`${g.frame}?embed=1`)).status).toBe(404);
    expect(await play(mod, 'daily')).toMatchObject({ daily: true });
    expect((await ok(mod, '/games/tap/boards/best')).rows).toHaveLength(1);

    await unlist('tap', false);
    await unlist('daily', false);
    const back = await ok(undefined, '/games/tap');
    expect(back.private ?? back.unlisted).toBeUndefined();
    expect(back.frame).toBe(`/f/${v}`);
    for (const f of files) expect((await raw(f)).status, f).toBe(200);
    expect((await ok(ann, '/favorites')).games).toEqual(['tap']);
    expect(await history()).toBe(2);
    expect(Object.keys(await ok(ann, '/today'))).toContain('daily');
    expect((await ok(undefined, '/games/tap/boards/best')).rows).toHaveLength(1);
    await ok(ann, `/matches/${open.id}/moves`, { move: ['stop'], seq: 0 });
  });

  it('closes tables and invitations until the game is back', async () => {
    const first = await ok(ann, '/tables', { game: 'rally' });
    const on = await ok(bob, `/tables/${first.id}/join`, {});
    await ok(ann, `/tables/${first.id}/forfeit`, { match: on.match.id });
    const asked = await ok(ann, '/tables', { game: 'rally', pace: 'unhurried', players: 2 });
    await ok(ann, `/tables/${asked.id}/invite`, { player: bob.id });
    const t = await ok(bob, '/tables', { game: 'rally' });
    const res = await guest(t.id);
    expect(res.status).toBe(200);
    const headers = { cookie: cookieFrom(res, 'session')! };
    const gus: Who = {
      id: (await s.call('/api/session', undefined, headers)).body.actor.id,
      headers,
    };
    const lobby = await ok(ann, '/tables', { game: 'rally' });
    expect(await ok(bob, '/table-invites')).toHaveLength(1);

    const ws = new WebSocket(`${s.url.replace('http', 'ws')}/api/live?table=${t.id}`, {
      headers: bob.headers,
    } as any);
    const closed = new Promise<number>((r) => {
      ws.onclose = (e) => r(e.code);
    });
    await new Promise((r) => {
      ws.onmessage = r;
    });

    await unlist('rally');
    expect(await closed).not.toBe(1000);
    for (const who of [ann, bob, gus]) {
      expect(await ok(who, '/tables')).toEqual([]);
      expect(await ok(who, '/table-invites')).toEqual([]);
    }
    for (const who of [undefined, bob, gus]) {
      expect(await status(who, `/tables/${t.id}`)).toBe(404);
      expect(await status(who, `/tables/${t.id}/brief`)).toBe(404);
    }
    expect(await status(gus, '/games/rally')).toBe(404);
    expect(await status(gus, '/games/rally/unlisted', { on: false })).toBe(403);
    expect(await status(bob, `/tables/${asked.id}/join`, {})).toBe(404);
    expect(await status(ann, '/tables', { game: 'rally' })).toBe(404);
    expect((await guest(lobby.id, 'Hal')).status).toBe(404);
    expect((await preview(`/table/${t.id}`)).kind).toBe('site');
    expect((await ok(mod, `/tables/${t.id}`)).players).toHaveLength(2);
    const own = await ok(mod, '/tables', { game: 'rally' });
    expect(await ok(mod, '/tables')).toMatchObject([{ id: own.id }]);

    await unlist('rally', false);
    expect(await ok(gus, '/tables')).toMatchObject([{ id: t.id }]);
    expect((await ok(bob, `/tables/${t.id}`)).status).toBe('playing');
    expect(await ok(bob, '/table-invites')).toHaveLength(1);
  });

  it('lasts across restarts and renames', async () => {
    await unlist('tap');
    await s.close();
    await boot();
    expect(await status(ann, '/games/tap')).toBe(404);
    await s.close();
    await build({ tap: 'taps' });
    await boot();
    expect(await status(ann, '/games/taps')).toBe(404);
    expect(await slugs(mod, '/unlisted')).toEqual(['taps']);
    await unlist('taps', false);
    expect(await status(ann, '/games/taps')).toBe(200);
  });

  it('keeps one entry when both names of a renamed game were unlisted', async () => {
    await s.app.store.run("INSERT INTO unlisted_games (slug, at) VALUES ('tap', 1), ('taps', 2)");
    await s.close();
    await build({ tap: 'taps' });
    await boot();
    expect(await s.app.store.all('SELECT slug, at FROM unlisted_games')).toEqual([
      { slug: 'taps', at: 2 },
    ]);
  });
});

describe('games that show the public player content', () => {
  const free: PlayerContent = { words: 'free' };
  const hold = (most: string) => boot(undefined, { ZOLVERY_PUBLIC_CONTENT: most });
  const again = async (most: string) => {
    await s.close();
    await hold(most);
  };
  beforeEach(async () => {
    GAMES.poem = creative({ votes: { style: 'rate', entrantsOnly: false } });
    await build({}, { poem: free, rally: free });
  });
  afterEach(() => {
    delete GAMES.poem;
    delete GAMES.sketch;
  });

  it('are held outside development unless the setting says otherwise', () => {
    expect(publicContentLimit({}, false)).toBe('limited');
    expect(publicContentLimit({}, true)).toBe('free');
    expect(publicContentLimit({ ZOLVERY_PUBLIC_CONTENT: ' free ' }, false)).toBe('free');
    expect(publicContentLimit({ ZOLVERY_PUBLIC_CONTENT: 'none' }, true)).toBe('none');
    expect(() => publicContentLimit({ ZOLVERY_PUBLIC_CONTENT: 'off' }, false)).toThrow(
      /ZOLVERY_PUBLIC_CONTENT/,
    );
  });

  it('stay unlisted with their entries until the limit is lifted', async () => {
    await boot();
    const m = await ok(ann, '/matches', { game: 'poem' });
    await ok(ann, `/matches/${m.id}/moves`, { move: ['enter', 'Hello there'], seq: 0 });
    const { ownLink } = await ok(ann, '/games/poem/boards/today/entries');
    const kind = (await preview(entryPath(ownLink))).kind;
    expect(kind).not.toBe('site');
    await ok(undefined, `/entries/${ownLink}`);
    await unlist('tap');

    await again('limited');
    for (const who of [undefined, ann]) {
      expect((await slugs(who)).sort()).toEqual(['daily', 'rally']);
      for (const path of ['/games/poem', '/games/poem/boards/today', `/entries/${ownLink}`])
        expect(await status(who, path), path).toBe(404);
      expect((await preview(entryPath(ownLink), who)).kind).toBe('site');
    }
    expect((await raw(`/f/${versionOf('poem')}`)).status).toBe(404);
    expect(await ok(mod, '/unlisted')).toMatchObject([
      { slug: 'tap' },
      { slug: 'poem', private: true, unlisted: true, heldForContent: true },
    ]);
    expect((await ok(mod, '/games/tap')).heldForContent).toBeUndefined();
    const listings = s.app.services.get(LISTINGS);
    expect(await s.app.store.tx(() => listings.withheld('poem'))).toMatchObject({
      unlisted: true,
    });
    await unlist('poem');
    expect(await status(mod, '/games/poem/unlisted', { on: false })).toBe(409);
    expect(await s.app.store.all('SELECT slug FROM unlisted_games')).toEqual([{ slug: 'tap' }]);

    await again('free');
    expect((await slugs(undefined)).sort()).toEqual(['daily', 'poem', 'rally']);
    await ok(undefined, `/entries/${ownLink}`);
    expect((await preview(entryPath(ownLink))).kind).toBe(kind);
  });

  it('can each come back while screening checks every entry', async () => {
    GAMES.sketch = creative({ votes: { style: 'rate', entrantsOnly: false } });
    await build({}, { poem: free, sketch: { words: 'free', images: 'free' } });
    const flags = switchable();
    const more = [flags.feature, screeningFeature({ models: [fakeScreener()] })];
    await boot(undefined, { ZOLVERY_PUBLIC_CONTENT: 'limited' }, more);
    expect(await status(mod, '/games/poem/unlisted', { on: false })).toBe(409);
    flags.some('zolvery-screening', [mod.id]);
    expect(await status(mod, '/games/poem/unlisted', { on: false })).toBe(409);

    flags.on('zolvery-screening');
    expect(await slugs(ann)).not.toContain('poem');
    const poem = await ok(mod, '/games/poem');
    expect(poem.screened).toBe(true);
    expect(poem.heldForContent).toBeUndefined();
    expect((await ok(mod, '/games/sketch')).heldForContent).toBe(true);
    expect(await status(mod, '/games/sketch/unlisted', { on: false })).toBe(409);

    await unlist('poem', false);
    expect(await slugs(ann)).toContain('poem');
    expect(await slugs(mod, '/unlisted')).toEqual(['sketch']);
    const listings = s.app.services.get(LISTINGS);
    expect(await s.app.store.tx(() => listings.withheld('poem'))).toBeNull();
    const heard: boolean[] = [];
    listings.onUnlist(async (_, on) => void heard.push(on));

    flags.off('zolvery-screening');
    expect(await slugs(ann)).not.toContain('poem');
    expect(await s.app.store.tx(() => listings.withheld('poem'))).toMatchObject({
      unlisted: true,
    });
    flags.on('zolvery-screening');
    expect(await slugs(ann)).toContain('poem');
    expect(heard).toEqual([true, false]);

    await s.close();
    const again = switchable({ 'zolvery-screening': ALL });
    await boot(undefined, { ZOLVERY_PUBLIC_CONTENT: 'limited' }, [
      again.feature,
      screeningFeature({ models: [fakeScreener()] }),
    ]);
    expect(await slugs(ann)).toContain('poem');
    await unlist('poem');
    expect(await slugs(ann)).not.toContain('poem');
    expect(await s.app.store.all('SELECT slug FROM unlisted_games')).toEqual([]);
  });

  it('follow the limit and leave a moderator’s choice in place', async () => {
    await build({}, { poem: { images: 'limited' } });
    await hold('limited');
    expect(await slugs(undefined)).toContain('poem');
    await unlist('poem');
    await again('none');
    expect(await ok(mod, '/unlisted')).toMatchObject([{ slug: 'poem', heldForContent: true }]);
    await again('limited');
    expect(await slugs(mod, '/unlisted')).toEqual(['poem']);
    await unlist('poem', false);
    expect(await slugs(undefined)).toContain('poem');
  });
});

describe('unlisting a maker game', () => {
  let kit: string;
  let box: Executor;
  beforeAll(async () => {
    kit = JSON.stringify(
      await buildKit(fileURLToPath(new URL('../../../../packages/kit/src', import.meta.url))),
    );
    box = await createSandbox();
  });
  beforeEach(async () => {
    await writeFile(join(dir, 'kit.json'), kit);
    await boot(box);
  });

  const source = (name = 'Tapper', taps = 1) => ({
    'game.tsx': `import { Board, Button, defineGame } from 'zolvery';
export const game = defineGame({
  name: '${name}',
  description: 'Tap to win.',
  setup: () => ({ count: 0 }),
  moves: { stop(s) { s.count++; } },
  end: (s) => (s.count >= ${taps} ? { winners: [0] } : null),
  boards: { best: { title: 'Best', score: (s) => s.count } },
  bot: () => ['stop'],
});
export default function View({ move }) {
  return <Board><Button onClick={() => move('stop')}>Tap</Button></Board>;
}`,
    'rules.md': 'Tap until you win.',
    'icon.svg':
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>',
  });
  const at = (d: { id: string }, rest = '') => `/maker/games/${d.id}${rest}`;
  async function release(who = ada, d?: any) {
    d ??= await ok(who, '/maker/games', { files: source() });
    const r = await ok(who, at(d, '/publish'), { seq: d.seq });
    expect(r.ok, JSON.stringify(r.report)).toBe(true);
    return { ...d, slug: r.slug as string, version: r.version.version as string };
  }
  const list = (slug: string, who = ada) => ok(who, `/dev/list/${slug}`, {});

  it('leaves the game with its maker and survives updates', async () => {
    const g = await release();
    expect(await status(mod, `/games/${g.slug}/unlisted`, { on: true })).toBe(409);
    const target = { kind: 'game', game: g.slug };
    expect(await slugs(ada, '/shared')).toEqual([g.slug]);
    await ok(mod, '/moderation/act', { target, hidden: true });
    expect(await slugs(ada, '/shared')).toEqual([]);
    await ok(mod, '/moderation/act', { target, hidden: false });
    const { link } = await ok(ada, `/games/${g.slug}/invites/link`, { on: true });
    await ok(bob, `/join/${link}`, {});
    await list(g.slug);
    const listings = s.app.services.get(LISTINGS);
    const since = await listings.listedAt(g.slug);
    const changes: boolean[] = [];
    listings.onChange(async (_, on) => {
      s.app.store.afterCommit(() => void changes.push(on));
    });
    await play(ann, g.slug);

    await unlist(g.slug);
    for (const who of [undefined, ann, bob]) {
      expect(await slugs(who)).not.toContain(g.slug);
      expect(await status(who, `/games/${g.slug}`)).toBe(404);
      expect(await slugs(who, '/shared')).toEqual([]);
      expect(await status(who, `/join/${link}`)).toBe(404);
    }
    expect((await raw(`/f/${g.version}`)).status).toBe(404);

    expect(await ok(ada, `/games/${g.slug}`)).toMatchObject({ private: true, unlisted: true });
    expect(await slugs(ada, '/shared')).toEqual([]);
    expect(await slugs(mod, '/shared')).toEqual([]);
    expect(await ok(mod, '/unlisted')).toMatchObject([{ slug: g.slug, unlisted: true }]);
    expect(await ok(ada, at(g))).toMatchObject({ listed: true, unlisted: true });
    expect(await ok(ada, at(g, '/review'))).toMatchObject({ listed: true, unlisted: true });
    await play(ada, g.slug);
    expect(await status(ada, at(g, '/unlist'), {})).toBe(409);
    expect(await status(ada, `/games/${g.slug}/unlisted`, { on: false })).toBe(403);
    expect(await status(ada, `/games/${g.slug}/invites/link`, { on: true })).toBe(403);

    g.seq = (await ok(ada, at(g), { seq: g.seq, files: source('Tapper', 2) })).seq;
    const sub = await ok(ada, at(g, '/submit'), { seq: g.seq });
    expect(sub.ok, JSON.stringify(sub.report)).toBe(true);
    const { submission } = sub;
    const seen = await ok(mod, `/review/${submission.id}`);
    expect(seen.detail.unlisted).toBe(true);
    await ok(mod, `/review/${submission.id}`, {
      decision: 'approved',
      reply: '',
      checked: Object.keys(CHECKLIST),
      stamp: seen.stamp,
    });
    expect((await ok(ada, at(g))).live).toBe(2);
    expect(await status(ann, `/games/${g.slug}`)).toBe(404);

    await unlist(g.slug, false);
    expect(changes).toEqual([]);
    expect(await listings.listedAt(g.slug)).toBe(since);
    expect(await slugs(ann)).toContain(g.slug);
    expect((await ok(ann, `/games/${g.slug}/boards/best`)).rows).toHaveLength(2);
    expect(await status(bob, `/join/${link}`)).toBe(200);
  });

  it('keeps the name from remixes and ends with delisting or deletion', async () => {
    const g = await release();
    await list(g.slug);
    const cy = await signIn(s, 'cy', { name: 'Cy', maker: true });
    const r = await release(cy, await ok(cy, `/remix/${g.slug}`, {}));
    await list(r.slug, cy);
    expect((await ok(ann, `/games/${r.slug}`)).parent.slug).toBe(g.slug);

    await unlist(g.slug);
    expect((await ok(ann, `/games/${r.slug}`)).parent ?? null).toBeNull();
    expect(JSON.stringify(await ok(cy, at(r)))).not.toContain(`"${g.slug}"`);
    const copy = await ok(cy, '/maker/games', { files: source() });
    const taken = await ok(cy, at(copy, '/submit'), { seq: copy.seq });
    expect(taken.ok).toBe(false);
    await unlist(g.slug, false);
    expect((await ok(ann, `/games/${r.slug}`)).parent.slug).toBe(g.slug);

    await unlist(g.slug);
    await ok(mod, `/games/${g.slug}/delist`, { reply: 'Broken' });
    const left = await ok(ada, `/games/${g.slug}`);
    expect(left.private).toBe(true);
    expect(left.unlisted).toBeUndefined();
    expect(await slugs(mod, '/unlisted')).toEqual([]);

    await unlist(r.slug);
    await ok(cy, at(r, '/delete'), {});
    expect(await s.app.services.get(LISTINGS).unlisted()).toEqual([]);
  });
});

it('ignores invitations to an unlisted game', () => {
  const a = { id: 'a', name: 'A', maker: true, moderator: false } as Actor;
  const game = { ownerId: 'b', private: true, invited: true, unlisted: true } as const;
  expect(can(a, 'game.view', game)).toBe(false);
  expect(can(a, 'game.join', game)).toBe(false);
  expect(can({ ...a, id: 'b' }, 'game.view', game)).toBe(true);
  expect(can({ ...a, id: 'b' }, 'game.invite', game)).toBe(false);
  expect(can({ ...a, moderator: true }, 'game.view', game)).toBe(true);
});
