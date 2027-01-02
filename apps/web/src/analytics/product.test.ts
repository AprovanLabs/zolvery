import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { traitsOf } from 'zolvery/browse';
import {
  actionOf,
  endingOf,
  type GameSummary,
  GUEST,
  opponentsOf,
  segmentOf,
  type Table,
} from 'zolvery/platform';
import type { MatchHost } from 'zolvery/runtime';
import { pacing, toldShared } from '../app/progress';
import { erase } from './consent';
import { EVENTS } from './events';
import { gate } from './gate';
import { AWAY_MS, browsedAt, linkKind, product, type Send } from './product';

const O = 'https://z.test';
const game = {
  slug: 'chess',
  ownerId: null,
  liked: 80,
  meta: { category: 'board', tags: ['capture', 'classic'], length: 'long' },
  manifest: {
    seats: { min: 2, max: 2 },
    hasBot: true,
    daily: null,
    boards: [{ kind: 'score', source: 'score' }],
  },
} as unknown as GameSummary;
const known = {
  origin: O,
  game: (s: string) => s === 'chess',
  topic: () => true,
  traits: (s: string) => (s === 'chess' ? traitsOf(game) : undefined),
};
const ann = { ...GUEST, id: 'ann-id', name: 'Ann' };
const table = {
  id: 'table-secret',
  game: 'chess',
  pace: 'unhurried',
  casual: true,
  direct: false,
  bots: null,
  players: [{ id: 'ann-id' }, { id: 'bob-id' }],
} as unknown as Table;

let store: Map<string, string>;
let sent: { event: string; props: Record<string, any> }[];
let clock: number;
let made: ReturnType<typeof product>[];
const at = { pathname: '/', search: '' };

function make() {
  const send: Send = (event, props) => {
    // Every property sent is declared.
    for (const k of Object.keys(props)) expect(EVENTS[event] as readonly string[]).toContain(k);
    sent.push({ event, props });
  };
  const p = product(send, known, { now: () => clock, at: () => at });
  made.push(p);
  return p;
}
const named = (e: string) => sent.filter((x) => x.event === e).map((x) => x.props);

beforeEach(() => {
  store = new Map();
  sent = [];
  made = [];
  clock = 1e12;
  Object.assign(at, { pathname: '/', search: '' });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
});
afterEach(() => {
  for (const p of made) p.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function host(more: object = {}) {
  const seen: any = {
    me: 0,
    seq: 0,
    result: null,
    seats: [
      { seat: 0, name: 'Ann', bot: false, local: true },
      { seat: 1, name: 'Bobby', bot: true, local: false },
    ],
  };
  const h = { get: () => seen, match: { seats: [{ bot: null }, { bot: 'hard' }] }, ...more };
  return { h: h as unknown as MatchHost, seen };
}

it('describes players, games, and matches in fixed words', () => {
  expect(segmentOf(GUEST)).toEqual({ account: 'anonymous', plan: 'none', paid: false });
  expect(segmentOf({ ...ann, guest: { until: 1 } }).account).toBe('guest');
  expect(segmentOf({ ...ann, plan: 'pro' })).toEqual({
    account: 'account',
    plan: 'pro',
    paid: true,
  });
  expect(traitsOf(game)).toMatchObject({
    category: 'board',
    tag: 'capture',
    tags: ['capture', 'classic'],
    styles: ['classic'],
    players: 'multiplayer',
    has_leaderboard: true,
    leaderboard: 'score',
    has_bots: true,
    liked_band: '75-89',
  });
  expect(opponentsOf({ seats: 1, bots: 0 })).toBe('solo');
  expect(opponentsOf({ seats: 4, bots: 2 })).toBe('mixed');
  expect(opponentsOf({ seats: 2, bots: 0, shared: true })).toBe('shared');
  expect(endingOf({ winners: [0] }, 0, 2)).toBe('won');
  expect(endingOf({ winners: [] }, 0, 1)).toBe('lost');
  expect(endingOf({ winners: [] }, 0, 2)).toBe('draw');
  expect(endingOf({ winners: [0, 2] }, 2, 4, 2)).toBe('won');
  expect(endingOf({ winners: [1], forfeit: 0 }, 0, 2)).toBe('forfeited');
  expect(actionOf('POST', '/api/tables/t1/join')).toEqual({
    action: 'table.joined',
    params: { id: 't1' },
  });
  expect(actionOf('GET', '/api/tables')).toBeNull();
});

it('follows visits across reloads and forgets them', () => {
  const p = make();
  p.visitor(GUEST, false);
  p.page();
  p.page();
  expect(named('visit started')).toEqual([{ visits: 1 }]);
  expect(p.context()).toMatchObject({ account: 'anonymous', platform: 'web', tenure: 'new' });
  p.stop();
  expect(store.size).toBe(0);

  const q = make();
  q.page();
  // Signing in reloads the page.
  const r = make();
  r.visitor({ ...ann, plan: 'free' }, false);
  r.page();
  expect(named('visit started')).toHaveLength(2);
  expect(named('signed in')).toEqual([{ from: 'anonymous' }]);
  r.visitor({ ...ann, plan: 'pro' }, false);
  expect(named('plan changed')).toEqual([{ from: 'free' }]);
  clock += 3 * 86_400_000 + AWAY_MS;
  r.page();
  expect(named('visit started')[2]).toMatchObject({ visits: 2, days_away: 3 });
  expect(r.context().tenure).toBe('week');
  expect([...store.values()].join()).not.toContain('ann');
  erase();
  expect(store.size).toBe(0);
});

it('describes a match from start to finish', () => {
  vi.useFakeTimers();
  const p = make();
  const { h, seen } = host();
  p.play({ kind: 'open', game, mode: 'local', host: h, since: performance.now() });
  pacing()!.shown();
  clock += 4000;
  p.play({ kind: 'start', host: h, seen });
  pacing()!.move(true, 100);
  pacing()!.move(true, 1500);
  pacing()!.move(false, 100);
  clock += 60_000;
  p.play({ kind: 'finish', host: h, seen: { ...seen, result: { winners: [0] } } });
  p.play({ kind: 'closed', host: h });
  vi.runAllTimers();
  const about = { game: 'chess', mode: 'local', opponents: 'bots', bots: 1, bot_strength: 'hard' };
  expect(named('game started')[0]).toMatchObject({ ...about, first_move_s: 4, again: false });
  expect(named('game started')[0].open_ms).toBeTypeOf('number');
  expect(named('game finished')[0]).toMatchObject({
    ...about,
    outcome: 'won',
    seconds: 60,
    moves: 2,
    move_ms: 800,
    slow_moves: 1,
  });
  expect(named('game left')).toEqual([]);

  const next = host();
  p.play({ kind: 'open', game, mode: 'local', host: next.h });
  p.play({ kind: 'start', host: next.h, seen: next.seen });
  p.play({ kind: 'closed', host: next.h });
  expect(named('game left')[0]).toMatchObject({ again: true, moves: 0 });
  expect(JSON.stringify(sent)).not.toMatch(/Ann|Bobby/);
});

it('describes tables, actions, and shared links without ids', () => {
  const p = make();
  pacing()!.request('/tables', 'POST', 200, 5, { game: 'chess' }, table);
  pacing()!.request('/tables/table-secret/invite', 'POST', 200, 5, { player: 'bob-id' }, table);
  pacing()!.request('/matches/m1/moves', 'POST', 200, 5, {}, {});
  pacing()!.request('/games/chess/feedback', 'POST', 200, 5, { text: 'private' }, {});
  for (let i = 0; i < 9; i++) pacing()!.request('/friends', 'GET', 503, 5);
  toldShared(
    { url: `${O}/t/table-secret/x`, title: 'T', table: { id: table.id, match: 'm' } },
    'sent',
  );
  toldShared({ url: `${O}/play/chess`, title: 'T' }, 'copied');
  const { h, seen } = host({ live: { ranked: false } });
  seen.seats[1].bot = false;
  p.play({ kind: 'open', game, mode: 'online', host: h, table });
  p.play({ kind: 'resume', host: h, seen });

  expect(named('action').map((a) => a.action)).toEqual([
    'table.opened',
    'table.invited',
    'feedback.sent',
  ]);
  expect(named('action')[1]).toMatchObject({ game: 'chess', pace: 'turn_based', seats: 2 });
  expect(named('request failed')).toHaveLength(5);
  expect(named('link shared')).toMatchObject([
    { kind: 'turn', how: 'sent', game: 'chess' },
    { kind: 'game', how: 'copied', game: 'chess' },
  ]);
  expect(named('game resumed')[0]).toMatchObject({
    mode: 'online',
    opponents: 'people',
    pace: 'turn_based',
    hosting: 'server',
  });
  expect(linkKind({ url: `${O}/t/abc`, title: '' }, known)).toEqual({
    kind: 'invite',
    table: 'abc',
  });
  expect(linkKind({ url: `${O}/t/abc/xyz1`, title: '' }, known).kind).toBe('turn');
  expect(JSON.stringify(sent)).not.toMatch(/secret|bob-id|private/);
});

it('notes browsing without search text', () => {
  vi.useFakeTimers();
  expect(browsedAt('/', '')).toBeNull();
  expect(browsedAt('/account', '?q=x')).toBeNull();
  expect(browsedAt('/browse/board', '?daily=1')).toEqual({
    searched: false,
    category: 'board',
    ways: ['daily'],
  });
  const p = make();
  at.search = '?q=hid';
  p.moved();
  at.search = '?q=hidden&favorites=1';
  p.moved();
  vi.runAllTimers();
  expect(named('browsed')).toEqual([{ searched: true, scope: 'favorites' }]);
});

it('adds game traits at the gate and stays quiet once stopped', () => {
  const e = (event: string, path: string, more = {}) => ({
    event,
    properties: { $current_url: O + path, ...more } as Record<string, any>,
  });
  const out = gate(
    e('game finished', '/table/x', { game: 'chess', outcome: 'won', x: 1 }),
    known,
    {},
    () => true,
  );
  expect(out?.properties).toMatchObject({ game: 'chess', outcome: 'won', has_leaderboard: true });
  expect(out?.properties).not.toHaveProperty('x');
  expect(gate(e('$pageview', '/play/chess'), known, {}, () => true)?.properties.category).toBe(
    'board',
  );
  expect(
    gate(e('$autocapture', '/play/chess'), known, {}, () => true)?.properties,
  ).not.toHaveProperty('category');
  const p = make();
  at.pathname = '/widget/chess';
  p.page();
  at.pathname = '/';
  p.stop();
  p.page();
  expect(pacing()).toBeNull();
  expect(sent).toEqual([]);
});
