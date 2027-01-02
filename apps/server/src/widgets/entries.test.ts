import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/guest';
import {
  LATEST_WIDGET,
  type Table,
  tableWidget,
  WIDGET_CONTRACT,
  WIDGET_LEVEL_HEADER,
  type WidgetListing,
  type WidgetState,
} from 'zolvery/platform';
import { joinSentences, type Summarizer, type Widget } from 'zolvery/runtime';
import { rewrite } from '../auth/testing';
import { BUDGET } from '../core/config';
import { ALL } from '../flags/contract';
import { switchable } from '../flags/testing';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import previews from '../previews';
import privacy from '../privacy';
import tables from '../tables';
import { atTable, rally } from '../tables/testing';
import widgetkeys from '../widgetkeys';
import widgets from '.';
import { endingFor, type Played, titleFor } from './choose';

const FLAG = 'zolvery-widget-matches';
interface V {
  n: number[];
  mine: string | null;
}
const summary: Summarizer<V> = (v) => ({ scores: v.n });
const widget: Widget<V> = {
  scored: true,
  view: (v, { me }) => ({
    board: {
      rows: 1,
      cols: 3,
      cells: [{ label: v.mine ? `hand ${me}` : 'public' }, null, null],
    },
    moves: [{ to: 0, move: ['go'] }],
    scores: v.n,
    flip: me === 1,
  }),
};

let a: Awaited<ReturnType<typeof arena>>;
let t: ReturnType<typeof atTable>;
let flags: ReturnType<typeof switchable>;
const keys: Record<string, string> = {};

const admit = async (slug: string, game: any = rally, s?: Summarizer, w?: Widget) =>
  Object.assign(await a.publish(slug, game, s, w), { ownerId: null, app: {} });
const head = (who: string | null, level = '2'): Record<string, string> => ({
  [WIDGET_LEVEL_HEADER]: level,
  ...(who ? { authorization: `Bearer ${keys[who]}` } : {}),
});
const call = (who: string | null, body: object = {}, id = LATEST_WIDGET, level?: string) =>
  a.call(`/api/widgets/${id}`, body, head(who, level));
const ask = async (who: string | null, body: object = {}, id?: string): Promise<WidgetState> => {
  const r = await call(who, body, id);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
};
const list = async (who: string | null, level?: string): Promise<WidgetListing[]> =>
  (await a.call('/api/widgets', undefined, head(who, level))).body.games;
const tick = (ms = 1000) => vi.setSystemTime(Date.now() + ms);
const seq = async (x: Table) => (await t.see('ann', x)).match!.observation.seq;
const tableIn = (s: WidgetState) => s.game.path.split('/')[2].split('?')[0];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  flags = switchable({ [FLAG]: ALL });
  a = await arena(
    {},
    ['ann', 'bob', 'cy'],
    [tables, moderation, previews, privacy, flags.feature, widgetkeys, widgets],
  );
  t = atTable(a);
  await admit('rally', rally, summary, widget);
  for (const who of ['ann', 'bob']) keys[who] = (await a.as(who)('/widget-key', {})).body.key;
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await a.close();
});

it('stays out of sight while the flag is off and for older clients', async () => {
  await t.started();
  expect((await list('ann', '1')).map((g) => g.slug)).toEqual(['rally']);
  expect((await list('ann', '1'))[0].section).toBeUndefined();
  expect((await call('ann', {}, LATEST_WIDGET, '1')).status).toBe(404);
  expect((await call('ann', {}, '_other')).status).toBe(404);

  flags.some(FLAG, [a.ids.ann]);
  expect((await list('ann'))[0].slug).toBe(LATEST_WIDGET);
  expect((await call('bob')).status).toBe(401);
  expect((await call(null)).status).toBe(404);
  expect(
    (await a.call(`/api/widgets/${LATEST_WIDGET}`, {}, { ...head(null), cookie: a.cookies.cy }))
      .status,
  ).toBe(404);
  expect((await list(null)).map((g) => g.slug)).toEqual(['rally']);

  flags.off(FLAG);
  expect((await call('ann')).status).toBe(401);
  expect((await call(null)).status).toBe(404);
  expect((await a.call('/api/privacy')).body.widgets).toBeUndefined();
});

it('lists entries with their picker fields', async () => {
  const x = await t.started();
  await a.publish('made', rally, summary, widget);
  await t.started({ game: 'made' });
  const all = await list('ann', '3');
  expect(all).toMatchObject([
    { slug: LATEST_WIDGET, name: 'Latest game', section: 'Your games', path: '/tables' },
    {
      slug: tableWidget(x.id),
      name: 'Rally with Bob',
      subtitle: 'Your turn',
      strong: true,
      section: 'Your games',
      path: `/table/${x.id}`,
    },
    { slug: 'rally', section: 'Against the computer' },
  ]);
  for (const g of all) expect(g.icon).toMatch(/^\/preview\/tile\//);
  expect(all[0].strong).toBeUndefined();
  const theirs = (await list('bob'))[1];
  expect(theirs.subtitle).toBe('Waiting for Ann');
  expect(theirs.strong).toBeUndefined();
  expect([all[0].turn, theirs.turn]).toEqual([undefined, undefined]);
  expect(all[1].turn).toBeTruthy();
  expect((await list('ann', '3'))[1].turn).toBe(all[1].turn);
  await t.move('ann', x);
  await t.move('bob', x);
  const next = (await list('ann', '3'))[1];
  expect(next.strong).toBe(true);
  expect(next.turn).toBeTruthy();
  expect(next.turn).not.toBe(all[1].turn);
  expect((await a.call('/api/privacy')).body.widgets).toBe(true);
});

it('shows cards to visitors and to players without games', async () => {
  const out = await ask(null);
  expect(out).toMatchObject({ card: { icon: 'signin' }, action: null, rows: 1, cols: 1 });
  expect(out.game).toMatchObject({ slug: LATEST_WIDGET, path: '/tables' });
  expect(out.game.icon).toContain('latest');
  const none = await ask('ann');
  expect(none.card).toMatchObject({ icon: 'play', title: 'No games going' });
  expect(await ask('ann', { token: none.token })).toMatchObject({ v: 1, same: true });
  await t.started();
  expect((await ask('ann', { token: none.token })).card).toBeUndefined();
});

it('plays a match from both seats', async () => {
  const x = await t.started();
  const s = await ask('ann', { room: [300, 320], picker: true, later: { any: 1 } });
  expect(s).toMatchObject({
    game: { slug: LATEST_WIDGET, name: 'Rally' },
    title: 'vs Bob',
    status: 'Your turn against Bob, 0 to 0',
    up: 0,
    taps: [0],
    action: null,
  });
  expect(s.game.subtitle).toBeUndefined();
  expect(s.game.icon).toContain('/latest-');
  expect((await ask('ann', {}, tableWidget(x.id))).game.icon).not.toContain('/latest-');
  expect(s.labels[0]).toBe('hand 0');
  expect(s.pieces).toHaveLength(2);
  expect(s.refresh).toBeGreaterThanOrEqual(WIDGET_CONTRACT.refreshMin);
  expect(JSON.stringify(s)).not.toContain('hidden-hand');

  const same = (await call('ann', { token: s.token, room: [1, 2] })).body;
  expect(same).toEqual({ v: 1, same: true, refresh: expect.any(Number) });

  const b = await ask('bob');
  expect(b).toMatchObject({ title: 'vs Ann', up: 1, taps: [] });
  expect(b.labels[2]).toBe('hand 1');
  expect(b.pieces).toEqual([s.pieces![1], s.pieces![0]]);

  // Another player's token, or nonsense, plays nothing.
  expect((await ask('bob', { token: s.token, cell: 0 })).up).toBe(1);
  expect((await ask('ann', { token: 'nonsense', cell: 0 })).up).toBe(0);
  expect((await ask('ann', { token: 7, cell: 'x', action: {} })).up).toBe(0);
  expect((await ask('ann', { token: s.token, cell: 5000 })).up).toBe(0);
  expect(await seq(x)).toBe(0);

  const moved = await ask('ann', { token: s.token, cell: 0 });
  expect(moved).toMatchObject({ up: 1, scores: [1, 0], status: 'Waiting for Bob, 1 to 0' });
  expect(moved.refresh).toBeLessThan(2100);
  // A retry of the same tap succeeds quietly.
  const again = await ask('ann', { token: s.token, cell: 0 });
  expect(again.note).toBeUndefined();
  expect(await seq(x)).toBe(1);

  const theirs = await ask('bob', { token: b.token });
  expect(theirs).toMatchObject({ up: 0, taps: [2], scores: [0, 1] });
  await t.move('bob', x);
  const stale = await ask('bob', { token: theirs.token, cell: 2 });
  expect(stale.note).toBe('Board updated');
  expect(stale.status).toMatch(/^Board updated\. Waiting for Ann/);
  expect((await ask('bob', { token: stale.token })).note).toBeUndefined();

  for (const who of ['ann', 'bob', 'ann']) await t.move(who, x);
  const lost = await ask('bob', { token: stale.token });
  expect(lost).toMatchObject({
    over: true,
    won: false,
    result: 'Ann won',
    winner: 1,
    action: { id: 'rematch', icon: 'again', strong: true },
  });
  expect(lost.title).toBeUndefined();
  const asked = await ask('bob', { token: lost.token, action: 'rematch' });
  expect(asked.action).toBeNull();
  expect(asked.status).toContain('Waiting for a rematch');
  expect(asked).toMatchObject({ result: 'Rematch asked', winner: 1 });
  const won = await ask('ann');
  expect(won).toMatchObject({
    won: true,
    result: 'Rematch?',
    winner: 0,
    action: { id: 'rematch', label: 'Accept rematch' },
  });
  expect(won.status).toMatch(/^You won! 3 to 2\. /);
  expect(won.status).toContain('Bob wants a rematch');
  expect(joinSentences(['Ready?', '', 'Go!', 'Now', undefined, 'Done.'])).toBe(
    'Ready? Go! Now. Done.',
  );
  const next = await ask('ann', { token: won.token, action: 'rematch' });
  expect(next.over).toBe(false);
  expect((await t.see('ann', x)).match!.id).not.toBe(x.match!.id);
});

it('follows the match that needs the player and switches on request', async () => {
  await admit('second', defineGame({ ...rally, name: 'Second' } as any), summary, widget);
  const one = await t.started();
  tick();
  const two = await t.started({ game: 'second' });
  let s = await ask('ann');
  expect(tableIn(s)).toBe(two.id);
  expect(s.action).toEqual({ id: 'next', icon: 'next', label: 'Next game' });

  // The move just made stays until the next refresh.
  s = await ask('ann', { token: s.token, cell: 0 });
  expect(tableIn(s)).toBe(two.id);
  s = await ask('ann', { token: s.token });
  expect(tableIn(s)).toBe(one.id);
  s = await ask('ann', { token: s.token, action: 'next' });
  expect(tableIn(s)).toBe(two.id);
  s = await ask('ann', { token: s.token, action: 'next' });
  expect(tableIn(s)).toBe(one.id);

  const pinned = await ask('ann', {}, tableWidget(two.id));
  expect(tableIn(pinned)).toBe(two.id);
  expect(pinned.action).toBeNull();
  expect((await ask('ann', { token: pinned.token }, tableWidget(two.id))) as any).toMatchObject({
    same: true,
  });

  tick();
  await t.act('bob', one, 'forfeit', { match: one.match!.id });
  s = await ask('ann', { token: s.token });
  expect(s).toMatchObject({ result: 'You won', action: { id: 'rematch' } });
  expect(s.status).toContain('Bob forfeited');
  tick(BUDGET.widgetMatches.endedMs + 1000);
  s = await ask('ann', { token: s.token });
  expect(tableIn(s)).toBe(two.id);
  expect((await ask('ann', {}, tableWidget(one.id))).card?.title).toBe('This game has ended');
  expect((await ask('ann', {}, tableWidget('nothing'))).card?.icon).toBe('info');

  await a.app.services.get(MATCHES).close(two.match!.id);
  expect((await ask('ann', { token: s.token })).card?.icon).toBe('play');
});

it('opens the app for whatever the widget cannot play', async () => {
  const ranked = defineGame({
    ...rally,
    boards: { wins: { title: 'Wins', keep: 'sum', score: () => 1 } },
  } as any);
  await admit('ranked', ranked, summary, widget);
  const r = await t.started({ game: 'ranked', casual: false });
  const s = await ask('ann', {}, tableWidget(r.id));
  expect(s).toMatchObject({ opens: true, taps: [], holding: false, note: 'Ranked game' });
  expect(s.labels[0]).toBe('public');
  await ask('ann', { token: s.token, cell: 0 }, tableWidget(r.id));
  expect(await seq(r)).toBe(0);

  await admit('plain');
  const p = await t.started({ game: 'plain' });
  const g = await ask('ann', {}, tableWidget(p.id));
  expect(g).toMatchObject({ opens: true, rows: 1, cols: 1, up: 0 });
  expect(g.pieces).toHaveLength(2);
  expect(Buffer.from(g.image, 'base64').readUInt32BE(16)).toBe(720);

  await admit('sketch', rally, (v: V) => ({
    scores: v.n,
    board: { rows: 2, cols: 2, cells: [null, null, null, null] },
  }));
  const k = await t.started({ game: 'sketch' });
  expect(await ask('bob', {}, tableWidget(k.id))).toMatchObject({
    opens: true,
    rows: 2,
    up: 1,
    scores: [0, 0],
  });

  await admit('stuck', rally, summary, { view: (v, c) => ({ ...widget.view(v, c), moves: [] }) });
  const u = await t.started({ game: 'stuck' });
  const stuck = await ask('ann', {}, tableWidget(u.id));
  expect(stuck).toMatchObject({ opens: true, note: 'Open to play' });
  expect(stuck.labels[0]).toBe('public');

  vi.spyOn(console, 'error').mockImplementation(() => {});
  await admit('broken', rally, summary, {
    view: () => {
      throw new Error('no');
    },
  });
  const f = await t.started({ game: 'broken' });
  expect(await ask('ann', {}, tableWidget(f.id))).toMatchObject({ opens: true, rows: 1 });

  const x = await t.started();
  const before = await ask('ann', {}, tableWidget(x.id));
  await rewrite(a, 'UPDATE players SET terms = -1 WHERE id = ?', a.ids.ann);
  const due = await ask('ann', { token: before.token, cell: 0 }, tableWidget(x.id));
  expect(due).toMatchObject({ opens: true, note: 'Open to play' });
  expect((await t.see('bob', x)).match!.observation.seq).toBe(0);
});

it('serves newer clients and two devices sharing one key', async () => {
  const x = await t.started();
  const phone = { room: [334, 368], push: { transport: 'apns', endpoint: 'ab'.repeat(32) } };
  const watch = { room: [150, 130], surface: 'watch' };
  const on = async (body: object) => (await call('ann', body, LATEST_WIDGET, '3')).body;
  const p: WidgetState = await on(phone);
  const w: WidgetState = await on(watch);
  expect(p).toMatchObject({ title: 'vs Bob', taps: [0] });
  expect(p.stage).toBeUndefined();
  expect((await on({ ...watch, token: w.token })).same).toBe(true);
  expect((await on({ ...watch, token: w.token, cell: 0 })).up).toBe(1);
  expect((await on({ ...phone, token: p.token })).up).toBe(1);
  expect(await seq(x)).toBe(1);
  expect((await a.call('/api/widgets?surface=watch', undefined, head('ann', '3'))).status).toBe(
    200,
  );
});

it('takes the browser session and limits each key', async () => {
  await t.started();
  const web = await a.call(
    `/api/widgets/${LATEST_WIDGET}`,
    {},
    {
      ...head(null),
      cookie: a.cookies.ann,
    },
  );
  expect(web.body.title).toBe('vs Bob');
  const s = await ask('ann');
  let last = 200;
  for (let i = 0; i < BUDGET.widgetMatches.perKeyMinute && last === 200; i++)
    last = (await call('ann', { token: s.token })).status;
  expect(last).toBe(429);
  expect((await call('bob')).status).toBe(200);
});

it('fits long names in the bar', () => {
  const m = {
    seats: [
      { player: 'a', name: 'Ann', bot: false },
      { player: 'b', name: 'Bartholomew Featherstonehaugh', bot: false },
    ],
    turn: [0],
    winners: [1],
  } as unknown as Played;
  expect(titleFor(m, 0)).toHaveLength(WIDGET_CONTRACT.line);
  expect(endingFor(m, 0).short).toMatch(/^Bartholomew.*… won$/);
  expect(endingFor({ ...m, winners: [] }, 0).short).toBe('Draw');
  expect(endingFor({ ...m, coop: true, outcome: 'won', winners: [0, 1] }, 0)).toMatchObject({
    short: 'You won together',
    won: true,
  });
});
