import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSandbox, type Executor } from '@aprovan/rules-sandbox';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildKit } from 'zolvery/compile';
import { templateFor } from 'zolvery/maker';
import { CHECKLIST, REVIEW_LIMITS, TERMS_VERSION } from 'zolvery/platform';
import { addDays, newSeed, platformDay } from 'zolvery/runtime';
import archive from '../archive';
import { auth, cookieFrom, signIn, signInFrom } from '../auth/testing';
import boards from '../boards';
import { testServer } from '../core/testing';
import discovery from '../discovery';
import matches from '../matches';
import { MATCHES } from '../matches/service';
import moderation from '../moderation';
import publish from '../publish';
import { LISTINGS } from '../publish/service';
import stats from '../stats';
import tables from '../tables';
import { usageFeature } from '../usage';
import { USAGE } from '../usage/service';
import review from '.';

let kit: string;
let box: Executor;
beforeAll(async () => {
  kit = JSON.stringify(
    await buildKit(fileURLToPath(new URL('../../../../packages/kit/src', import.meta.url))),
  );
  box = await createSandbox();
});

let s: Awaited<ReturnType<typeof testServer>>;
type Who = { id: string; headers: { cookie: string } };
let ada: Who;
let bob: Who;
let mod: Who;

async function boot(more: (typeof review)[] = []) {
  s = await testServer([auth, boards, matches, moderation, publish, tables, review, ...more], {
    executor: box,
  });
  await writeFile(join(s.app.config.distDir, 'kit.json'), kit);
  ada = await signIn(s, 'ada', { name: 'Ada', maker: true });
  bob = await signIn(s, 'bob', { name: 'Bob' });
  mod = await signIn(s, 'mod', { name: 'Mod', moderator: true });
}
beforeEach(() => boot());
afterEach(() => s.close());

const as = (who?: Who) => (path: string, body?: unknown) =>
  s.call(`/api${path}`, body, who?.headers);
const ok = async (who: Who | undefined, path: string, body?: unknown) => {
  const r = await as(who)(path, body);
  expect(r.status, `${path}: ${JSON.stringify(r.body)}`).toBe(200);
  return r.body;
};
const status = async (who: Who | undefined, path: string, body?: unknown) =>
  (await as(who)(path, body)).status;

const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>';
const game = (name = 'Tapper', extra = "bot: () => ['tap'],", taps = 3) => ({
  'game.tsx': `import { Board, Button, defineGame } from 'zolvery';
export const game = defineGame({
  name: '${name}',
  description: 'Tap to win.',
  setup: () => ({ count: 0 }),
  moves: { tap(s) { s.count++; } },
  end: (s) => (s.count >= ${taps} ? { winners: [0] } : null),
  boards: { best: { title: 'Best', score: (s) => s.count } },
  ${extra}
});
export default function View({ move }) {
  return <Board><Button onClick={() => move('tap')}>Tap</Button></Board>;
}`,
  'rules.md': 'Tap until you win.',
  'icon.svg': ICON,
});
const duel = game('Duel', "seats: 2, turn: (s) => s.count % 2, bot: () => ['tap'],", 2);

const at = (d: { id: string }, rest = '') => `/maker/games/${d.id}${rest}`;
const make = (files: object = game()) => ok(ada, '/maker/games', { files });
async function save(d: { id: string; seq: number }, files: object) {
  d.seq = (await ok(ada, at(d), { seq: d.seq, files })).seq;
}
async function release(files: object = game()) {
  const d = await make(files);
  const r = await ok(ada, at(d, '/publish'), { seq: d.seq });
  expect(r.ok, JSON.stringify(r.report)).toBe(true);
  return { ...d, slug: r.slug as string, version: r.version.version as string };
}
const link = async (slug: string) =>
  (await ok(ada, `/games/${slug}/invites/link`, { on: true })).link as string;
async function submit(d: { id: string; seq: number }, o: object = {}) {
  const r = await ok(ada, at(d, '/submit'), { seq: d.seq, ...o });
  expect(r.ok, JSON.stringify(r.report)).toBe(true);
  return r.submission;
}
const checked = Object.keys(CHECKLIST);
async function decide(id: string, decision = 'approved', reply = '') {
  const { stamp } = await ok(mod, `/review/${id}`);
  return ok(mod, `/review/${id}`, { decision, reply, checked, stamp });
}
async function finish(who: Who, slug: string, taps = 3) {
  const m = await ok(who, '/matches', { game: slug, fresh: true });
  for (let seq = 0; seq < taps; seq++)
    await ok(who, `/matches/${m.id}/moves`, { move: ['tap'], seq });
  return m;
}
async function guest(token: string, name = 'Gus'): Promise<Who> {
  const res = await fetch(`${s.url}/api/join/${token}/guest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, terms: TERMS_VERSION }),
  });
  expect(res.status, await res.clone().text()).toBe(200);
  const headers = { cookie: cookieFrom(res, 'session')! };
  return { id: (await s.call('/api/session', undefined, headers)).body.actor.id, headers };
}
const put = (slug: string, day: string, content: unknown) =>
  fetch(`${s.url}/api/games/${slug}/content/${day}`, {
    method: 'PUT',
    headers: { ...ada.headers, 'content-type': 'application/json' },
    body: JSON.stringify({ content }),
  }).then((r) => r.json());

describe('private games', () => {
  it('stay out of reach of everyone not invited', async () => {
    const g = await release();
    for (const who of [undefined, bob, ada, mod]) expect(await ok(who, '/games')).toEqual([]);
    for (const who of [undefined, bob]) {
      expect(await status(who, `/games/${g.slug}`)).toBe(404);
      expect(await status(who, `/games/${g.slug}/boards`)).toBe(404);
      expect(await status(who, `/remix/${g.slug}`)).toBe(404);
    }
    expect(await status(bob, '/matches', { game: g.slug })).toBe(404);
    expect(await status(bob, '/tables', { game: g.slug })).toBe(404);

    const mine = await ok(ada, `/games/${g.slug}`);
    expect(mine).toMatchObject({ private: true });
    expect((await ok(mod, `/games/${g.slug}`)).slug).toBe(g.slug);
    expect((await ok(ada, `/remix/${g.slug}`)).available).toBe(false);
    expect(await status(ada, `/remix/${g.slug}`, {})).toBe(403);

    for (const path of [`/f/${g.version}`, `/g/${g.version}/rules.js`, `/g/${g.version}/icon`])
      expect((await fetch(s.url + path)).status).toBe(404);
    for (const path of [mine.frame, mine.rules, mine.icon]) {
      const res = await fetch(s.url + path);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toContain('private');
    }
    expect((await fetch(`${s.url}${mine.frame}?embed=1`)).status).toBe(404);
    const forged = mine.frame.replace(/.$/, (c: string) => (c === '0' ? '1' : '0'));
    expect((await fetch(s.url + forged)).status).toBe(404);

    const m = await ok(ada, '/matches', { game: g.slug });
    expect(m).toMatchObject({ frame: mine.frame, rules: mine.rules });
    expect((await ok(ada, at(g))).icon).toBe(mine.icon);
  });

  it('admit players by a link the maker controls', async () => {
    const g = await release();
    expect(await status(bob, `/games/${g.slug}/invites`)).toBe(404);
    const token = await link(g.slug);
    expect(await ok(undefined, `/join/${token}`)).toMatchObject({
      name: 'Tapper',
      from: 'Ada',
      joined: false,
      full: false,
    });
    expect(await status(undefined, `/join/${token}`, {})).toBe(401);
    const late = await signIn(s, 'late', { terms: false });
    expect((await as(late)(`/join/${token}`, {})).body.code).toBe('terms');

    expect(await ok(bob, `/join/${token}`, {})).toEqual({ slug: g.slug });
    expect(await ok(bob, `/games/${g.slug}`)).toMatchObject({ private: true, invited: true });
    expect(await ok(bob, '/shared')).toMatchObject([{ slug: g.slug, invited: true }]);
    expect(await ok(ada, '/shared')).toMatchObject([{ slug: g.slug }]);
    expect((await ok(ada, `/games/${g.slug}/invites`)).players).toMatchObject([{ name: 'Bob' }]);
    expect(await status(bob, `/games/${g.slug}/invites`)).toBe(403);

    await ok(ada, `/games/${g.slug}/invites/${bob.id}/remove`, {});
    expect(await status(bob, `/games/${g.slug}`)).toBe(404);
    expect(await status(bob, `/join/${token}`, {})).toBe(404);
    const next = await link(g.slug);
    expect(await status(bob, `/join/${token}`)).toBe(404);
    await ok(bob, `/join/${next}`, {});
    await ok(ada, `/games/${g.slug}/invites/link`, { on: false });
    expect(await status(undefined, `/join/${next}`)).toBe(404);
    await ok(bob, `/shared/${g.slug}/leave`, {});
    expect(await ok(bob, '/shared')).toEqual([]);
  });

  it('hold a limited number of players', async () => {
    const g = await release();
    const token = await link(g.slug);
    for (let i = 0; i < REVIEW_LIMITS.players; i++)
      await s.app.store.run(
        'INSERT INTO review_players (game, player, owner, at) VALUES (?, ?, ?, 0)',
        g.slug,
        `p${i}`,
        ada.id,
      );
    expect((await ok(bob, `/join/${token}`)).full).toBe(true);
    expect(await status(bob, `/join/${token}`, {})).toBe(409);
    expect(
      await status(undefined, `/join/${token}/guest`, { name: 'Gus', terms: TERMS_VERSION }),
    ).toBe(409);
  });

  it('admit guests, who may report and keep access after signing in', async () => {
    const g = await release();
    const token = await link(g.slug);
    const gus = await guest(token);
    expect((await ok(gus, `/games/${g.slug}`)).invited).toBe(true);
    expect((await ok(ada, `/games/${g.slug}/invites`)).players[0].guest).toBe(true);
    await ok(gus, '/reports', { target: { kind: 'game', game: g.slug }, reason: 'spam' });

    const { cookie } = await signInFrom(s, 'bob', gus.headers.cookie);
    expect((await ok({ id: bob.id, headers: { cookie } }, `/games/${g.slug}`)).invited).toBe(true);

    await ok(bob, `/blocks/${ada.id}`, { blocked: true });
    expect(await status(bob, `/games/${g.slug}`)).toBe(404);
    expect(await status(bob, `/join/${token}`)).toBe(404);
  });

  it('keep tables among invited players and offer recent opponents', async () => {
    const g = await release(duel);
    const token = await link(g.slug);
    const t = await ok(ada, '/tables', { game: g.slug });
    expect(await status(bob, `/tables/${t.id}`)).toBe(404);
    await ok(bob, `/join/${token}`, {});
    const on = await ok(bob, `/tables/${t.id}/join`, {});
    for (const [seq, who] of [ada, bob].entries())
      await ok(who, `/matches/${on.match.id}/moves`, { move: ['tap'], seq });

    const other = await release();
    expect((await ok(ada, `/games/${other.slug}/invites`)).partners).toMatchObject([
      { id: bob.id },
    ]);
    expect(await status(ada, `/games/${other.slug}/invites`, { player: mod.id })).toBe(404);
    await ok(ada, `/games/${other.slug}/invites`, { player: bob.id });
    await ok(bob, `/games/${other.slug}`);

    const third = await release({ ...duel, 'rules.md': 'Another.' });
    const t2 = await ok(ada, '/tables', { game: third.slug });
    await ok(ada, `/tables/${t2.id}/invite`, { player: bob.id });
    await ok(bob, `/tables/${t2.id}/join`, {});
    await ok(ada, `/games/${third.slug}/invites/${bob.id}/remove`, {});
    await expect.poll(async () => (await ok(ada, `/tables/${t2.id}`)).players.length).toBe(1);
  });
});

describe('review', () => {
  it('lists the exact version approved and clears test results', async () => {
    const changes: [string, boolean][] = [];
    const listings = s.app.services.get(LISTINGS);
    listings.onChange(async (slug, listed) => {
      s.app.store.afterCommit(() => void changes.push([slug, listed]));
    });

    const g = await release();
    await finish(ada, g.slug);
    expect((await ok(ada, `/games/${g.slug}/boards/best`)).rows).toHaveLength(1);

    const sub = await submit(g, {
      note: 'Have fun',
      layout: [{ id: 'board', title: 'x', status: 'warn', detail: 'Small' }, { id: 'nope' }],
    });
    expect(sub).toMatchObject({ number: 1, status: 'open', update: false, kind: 'game' });
    expect(await status(ada, at(g, '/submit'), { seq: g.seq })).toBe(409);
    await save(g, game('Tapper Two'));
    await ok(ada, at(g, '/publish'), { seq: g.seq });

    expect(await status(ada, '/review')).toBe(403);
    expect((await ok(mod, '/review')).open).toMatchObject([{ id: sub.id, name: 'Tapper' }]);
    const d = await ok(mod, `/review/${sub.id}`);
    expect(d).toMatchObject({ live: 2, listed: false, note: 'Have fun' });
    expect(d.detail.version).toBe(g.version);
    expect(d.layout).toEqual([
      { id: 'board', title: 'Board is drawn', status: 'warn', detail: 'Small' },
    ]);
    expect(d.checks.find((c: any) => c.id === 'seeds').status).toBe('pass');
    expect(d.files['rules.md']).toBe('Tap until you win.');
    expect((await fetch(s.url + d.detail.frame)).status).toBe(200);
    const scan = await ok(mod, `/review/${sub.id}/scan`, {});
    expect(await (await fetch(s.url + scan.frame)).text()).toContain('data-probe-seat');

    expect(await status(mod, `/review/${sub.id}`, { decision: 'approved', checked: [] })).toBe(400);
    expect(await status(mod, `/review/${sub.id}`, { decision: 'declined' })).toBe(400);
    await decide(sub.id);
    expect(changes).toEqual([[g.slug, true]]);
    expect(await listings.listedAt(g.slug)).toBeGreaterThan(0);
    expect(await ok(undefined, '/games')).toMatchObject([{ slug: g.slug, version: g.version }]);
    expect((await ok(undefined, `/games/${g.slug}/boards/best`)).rows).toEqual([]);
    expect((await fetch(`${s.url}/f/${g.version}`)).status).toBe(200);
    expect(await status(mod, `/review/${sub.id}`, { decision: 'approved', checked })).toBe(409);
    expect((await ok(ada, '/maker/reviews'))[g.id].status).toBe('approved');
  });

  it('keeps the approved version live while an update waits', async () => {
    const d = await make();
    const first = await submit(d);
    await decide(first.id);
    const slug = first.slug;
    expect((await ok(ada, at(d, '/review'))).current).toBe(true);
    expect(await status(ada, at(d, '/submit'), { seq: d.seq })).toBe(409);

    await save(d, game('Tapper', "bot: () => ['tap'],", 4));
    expect(await status(ada, at(d, '/publish'), { seq: d.seq })).toBe(409);
    const second = await submit(d);
    expect(second).toMatchObject({ number: 2, update: true });
    expect((await ok(ada, at(d))).live).toBe(1);
    expect(await status(ada, at(d, '/versions/2/live'), {})).toBe(409);
    await decide(second.id, 'changes', 'Too long');
    expect((await ok(ada, at(d, '/review'))).latest).toMatchObject({
      status: 'changes',
      reply: 'Too long',
    });

    const third = await submit(d);
    expect(third.number).toBe(2);
    expect((await ok(mod, `/review/${third.id}`)).earlier).toHaveLength(2);
    await decide(third.id);
    expect((await ok(ada, at(d))).live).toBe(2);
    await ok(ada, at(d, '/versions/1/live'), {});

    expect(await status(mod, `/games/${slug}/delist`, {})).toBe(400);
    await ok(mod, `/games/${slug}/delist`, { reply: 'Broken' });
    expect(await ok(undefined, '/games')).toEqual([]);
    expect((await ok(ada, at(d, '/review'))).latest).toMatchObject({ status: 'delisted' });
    expect((await ok(ada, at(d, '/versions'))).every((v: any) => !v.approved)).toBe(true);

    await decide((await submit(d, { number: 1 })).id);
    expect((await ok(ada, at(d, '/unlist'), {})).listed).toBe(false);
    expect(await status(bob, `/games/${slug}`)).toBe(404);
  });

  it('orders submissions made in the same millisecond', async () => {
    const sub = await submit(await make());
    await decide(sub.id);
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      await s.app.store.run('UPDATE review_submissions SET submitted = ?, decided = ?', now, now);
      const gone = await ok(mod, `/games/${sub.slug}/delist`, { reply: 'Broken' });
      expect((await ok(ada, '/maker/reviews'))[sub.game].id).toBe(gone.id);
    } finally {
      clock.mockRestore();
    }
  });

  it('limits open submissions and lets makers withdraw', async () => {
    const [a, b, c] = [await make(game('One')), await make(game('Two')), await make(game('Three'))];
    await submit(a);
    await submit(b);
    expect(await status(ada, at(c, '/submit'), { seq: c.seq })).toBe(409);
    await ok(ada, at(a, '/withdraw'), {});
    expect((await ok(ada, at(a, '/review'))).latest).toBe(null);
    await submit(c);
    await ok(ada, at(b, '/delete'), {});
    expect((await ok(mod, '/review')).open).toHaveLength(1);
  });

  it('blocks clear failures and asks for a playthrough without a bot', async () => {
    const bare = await make(templateFor('blank')!.files);
    const r = await ok(ada, at(bare, '/submit'), { seq: bare.seq });
    expect(r).toMatchObject({ ok: false, playthrough: true });
    expect(r.report.checks.find((c: any) => c.id === 'listing').status).toBe('fail');

    const d = await make(game('Manual', ''));
    const config = { seed: newSeed(), day: platformDay(), seats: [{ name: 'Ada', bot: null }] };
    const moves = Array.from({ length: 3 }, () => ({ seat: 0, move: ['tap'] }));
    const short = await ok(ada, at(d, '/submit'), {
      seq: d.seq,
      playthrough: { config, moves: moves.slice(1) },
    });
    expect(short).toMatchObject({ ok: false, playthrough: true });
    const sub = await submit(d, { playthrough: { config, moves } });
    expect((await ok(mod, `/review/${sub.id}`)).playthrough.moves).toHaveLength(3);
    await decide(sub.id, 'changes', 'Add more');
    // The same playthrough serves the next submission.
    await submit(d);
  });

  it('holds daily content for listed games', async () => {
    const daily = "bot: () => ['tap'], daily: { content: 'authored' },";
    const g = await release(game('Daily', daily));
    const today = platformDay();
    const [d1, d2, d3] = [1, 2, 3].map((n) => addDays(today, n));
    const live = async (day: string) => s.app.services.get(MATCHES).content.get(g.slug, day);
    await put(g.slug, today, 'one');
    await finish(ada, g.slug);

    const sub = await submit(g);
    await put(g.slug, d1, 'later');
    await decide(sub.id);
    expect(await live(today)).toBe('one');
    expect(await live(d1)).toBe(null);

    const [held] = (await ok(mod, '/review')).open;
    expect(held).toMatchObject({ kind: 'content', slug: g.slug });
    const stale = (await ok(mod, `/review/${held.id}`)).stamp;
    expect(await put(g.slug, d2, 'two')).toMatchObject({ held: true });
    expect(await ok(ada, `/games/${g.slug}/content`)).toMatchObject([
      { day: today },
      { day: d1, held: true },
      { day: d2, held: true },
    ]);
    expect(await status(mod, `/review/${held.id}`, { decision: 'approved', stamp: stale })).toBe(
      409,
    );
    await decide(held.id);
    expect(await live(d2)).toBe('two');

    await put(g.slug, d3, 'three');
    await decide((await ok(mod, '/review')).open[0].id, 'declined', 'No');
    expect(await live(d3)).toBe(null);
    expect((await ok(ada, at(g, '/review'))).held).toBe(0);

    await put(g.slug, d3, 'three');
    await ok(ada, at(g, '/unlist'), {});
    expect(await live(d3)).toBe('three');
    expect((await ok(mod, '/review')).open).toEqual([]);
  });

  it('limits daily content in bytes as well as characters', async () => {
    const g = await release(game('Daily', "bot: () => ['tap'], daily: { content: 'authored' },"));
    const { content } = s.app.services.get(MATCHES);
    // 360,000 characters, which take over 1 MB in UTF-8.
    const wide = '界'.repeat(60_000);
    const days = [1, 2, 3, 4, 5, 6].map((n) => addDays(platformDay(), n));
    for (const day of days) await content.put(g.slug, day, wide);
    expect(await status(ada, at(g, '/submit'), { seq: g.seq })).toBe(413);

    for (const day of days) await content.remove(g.slug, day);
    await s.app.services.get(LISTINGS).approve(g.id, 1);
    for (const day of days.slice(0, 5))
      expect(await put(g.slug, day, wide)).toMatchObject({ held: true });
    expect(JSON.stringify(await put(g.slug, days[5], wide))).toContain('too much daily content');
  });

  it('reviews backfilled days together and keeps them through a first listing', async () => {
    await s.close();
    await boot([archive]);
    const daily = "bot: () => ['tap'], daily: { content: () => 'own' },";
    const g = await release(game('Daily', daily));
    const { content } = s.app.services.get(MATCHES);
    const fill = (...list: string[]) =>
      ok(ada, `/games/${g.slug}/backfill`, {
        source: 'upload',
        confirm: true,
        entries: list.map((c) => ({ content: c, title: c.toUpperCase() })),
      });

    const [one, two] = (await fill('one', 'two')).keys;
    const sub = await submit(g);
    expect((await ok(mod, `/review/${sub.id}`)).content).toMatchObject([
      { day: one, title: 'ONE', backfill: true },
      { day: two, backfill: true },
    ]);
    const [three] = (await fill('three')).keys;
    await decide(sub.id);
    expect(await content.get(g.slug, one)).toBe('one');
    expect(await content.get(g.slug, three)).toBe(null);

    const r = await fill('four', 'five');
    expect(r).toMatchObject({ held: true });
    expect(r.keys).toEqual([addDays(three, -1), addDays(three, -2)]);
    // A held day that has passed goes; backfilled days stay.
    await s.app.store.run(
      "INSERT INTO review_held (game, key, content) VALUES (?, ?, '1')",
      g.slug,
      addDays(platformDay(), -1),
    );
    const queue = (await ok(mod, '/review')).open;
    expect(queue).toHaveLength(1);
    expect((await ok(mod, `/review/${queue[0].id}`)).content).toHaveLength(3);
    await decide(queue[0].id);
    expect(await content.get(g.slug, three)).toBe('three');
    expect(await content.get(g.slug, r.keys[1])).toBe('five');
    expect((await ok(ada, `/games/${g.slug}/backfill`)).first).toBe(r.keys[1]);
    const page = await ok(bob, `/games/${g.slug}/archive?before=${addDays(one, 1)}`);
    expect(page.days[0]).toEqual({ day: one, title: 'ONE', backfill: true });
  });
});

describe('catalog listings', () => {
  it('are confirmed with the approval and hidden while the game is private', async () => {
    await s.close();
    await boot([stats, usageFeature({ shortest: 0 }), discovery]);
    const g = await release();
    const propose = (meta: object) => ok(ada, `/discovery/games/${g.id}`, { meta });
    const first = { category: 'logic', length: 'quick' };
    await propose(first);
    await ok(bob, `/join/${await link(g.slug)}`, {});
    await finish(bob, g.slug);
    await ok(bob, `/games/${g.slug}/rating`, { up: true });
    const usage = s.app.services.get(USAGE);
    expect(await usage.ratings(g.slug)).toMatchObject({ up: 0, testing: { up: 1 } });

    const sub = await submit(g);
    const d = await ok(mod, `/review/${sub.id}`);
    expect(d.listing).toMatchObject({ meta: {}, proposed: first });
    const next = { ...first, tags: ['relaxing'] };
    await propose(next);
    const approve = { decision: 'approved', checked, stamp: d.stamp };
    expect(await status(mod, `/review/${sub.id}`, { ...approve, seen: first })).toBe(409);
    expect(await ok(undefined, '/games')).toEqual([]);
    await ok(mod, `/review/${sub.id}`, { ...approve, seen: next });
    expect(await ok(undefined, '/games')).toMatchObject([{ slug: g.slug, meta: next }]);
    expect(await ok(bob, `/games/${g.slug}/rating`)).toMatchObject({ can: false, rating: null });

    const later = { category: 'cards' };
    await propose(later);
    await save(g, game('Tapper', undefined, 4));
    const update = await submit(g);
    const u = await ok(mod, `/review/${update.id}`);
    expect(u.listing).toMatchObject({ meta: next, proposed: later });
    await ok(mod, `/review/${update.id}`, { ...approve, stamp: u.stamp, seen: later });
    expect((await ok(undefined, `/games/${g.slug}`)).meta).toEqual(later);

    await ok(ada, at(g, '/unlist'), {});
    expect(await ok(undefined, '/games')).toEqual([]);
    const hidden = await ok(ada, `/games/${g.slug}`);
    expect(hidden.private).toBe(true);
    expect(hidden.meta).toBeUndefined();
    expect(hidden.listedAt).toBeUndefined();
  });
});
