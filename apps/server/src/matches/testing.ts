// A server with in-process games and players signed in by name.

import { createGuest, createMini, createSummary, createWidget } from 'zolvery/guest';
import { CLIENT_HEADER, type GameDetail } from 'zolvery/platform';
import {
  directRules,
  type Game,
  type Mini,
  markMini,
  markWidget,
  type Summarizer,
  type Widget,
  withSummary,
} from 'zolvery/runtime';
import { auth, cookieFrom, signIn, visit } from '../auth/testing';
import boards from '../boards';
import type { Feature } from '../core/app';
import type { Catalog } from '../core/catalog';
import type { Store, StoreOptions } from '../core/db/store';
import { testServer } from '../core/testing';
import matches from '.';

export async function arena(
  games: Record<string, Game>,
  names: string[],
  more: Feature[] = [],
  env?: NodeJS.ProcessEnv,
  limitClients = false,
  db?: StoreOptions,
  store?: Store,
) {
  const guests = new Map<string, ReturnType<typeof createGuest>>();
  const list = new Map<string, GameDetail>();
  const summaries = new Map<string, (input: any) => unknown>();
  const widgets = new Set<string>();
  const minis = new Map<string, boolean>();
  let n = 0;
  const ids: Record<string, string> = {};
  const cookies: Record<string, string> = {};
  const publish = async (
    slug: string,
    game: Game,
    summary?: Summarizer,
    widget?: Widget,
    mini?: Mini,
  ) => {
    const version = (++n).toString(16).padStart(32, '0');
    guests.set(version, createGuest(game));
    const own = summary && (widget ? createWidget(summary, widget) : createSummary(summary));
    if (mini) {
      summaries.set(version, createMini(mini, summary, own));
      minis.set(version, !summary);
    } else if (own) summaries.set(version, own);
    if (widget) widgets.add(version);
    const detail: GameDetail = {
      slug,
      version,
      author: 'Maker',
      ownerId: ids.maker ?? null,
      icon: null,
      manifest: await directRules(game).call('describe', {}),
      frame: `/f/${version}`,
      rules: `/g/${version}/rules.js`,
      guide: null,
    };
    list.set(slug, detail);
    return detail;
  };
  const marked = (v: string, s: string) => (minis.has(v) ? markMini(s, minis.get(v)) : s);
  const catalog: Catalog = {
    list: async () => [...list.values()],
    get: async (slug) => list.get(slug) ?? null,
    rules: async (v) =>
      !guests.has(v)
        ? null
        : summaries.has(v)
          ? withSummary(
              `${v};globalThis.__run;`,
              marked(v, widgets.has(v) ? markWidget(`summary:${v}`) : `summary:${v}`),
            )
          : v,
    frame: async () => null,
    icon: async () => null,
  };
  const clone = (v: unknown) => JSON.parse(JSON.stringify(v));
  const s = await testServer([auth, matches, boards, ...more], {
    catalog,
    env,
    limitClients,
    db,
    store,
    executor: {
      run: (p, args) =>
        clone(
          args.length === 1
            ? summaries.get(p.slice(-32))!(clone(args[0]))
            : guests.get(p.slice(0, 32))!(args[0] as any, clone(args[1])),
        ),
    },
  });
  for (const name of ['maker', 'mod', ...names]) {
    const p = await signIn(s, name, {
      name: name[0].toUpperCase() + name.slice(1),
      maker: name === 'maker',
      moderator: name === 'mod',
    });
    ids[name] = p.id;
    cookies[name] = p.cookie;
  }
  for (const [slug, g] of Object.entries(games)) await publish(slug, g);
  /** Headers every request carries. Requests come from the website unless a test changes this. */
  const headers: Record<string, string> = { [CLIENT_HEADER]: 'web' };
  const send = (id: string | null, path: string, body?: unknown, method?: string) =>
    fetch(`${s.url}/api${path}`, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        'content-type': 'application/json',
        ...headers,
        ...(id ? { cookie: cookies[id] } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const as = (id: string | null) => async (path: string, body?: unknown, method?: string) => {
    const res = await send(id, path, body, method);
    return { status: res.status, body: (await res.json()) as any };
  };
  /** Deletes an account the way its owner would. */
  const remove = async (name: string) => {
    const res = await send(name, '/account/delete', {});
    const state = new URL((await res.json()).to, s.url).searchParams.get('state');
    const jar = `${cookieFrom(res, 'flow')}; ${cookies[name]}`;
    const done = await visit(s, `/api/auth/callback?state=${state}&code=${name}`, jar);
    if (!done.headers.get('location')?.includes('deleted')) throw new Error('Not deleted');
  };
  /** Starts a daily match as someone new without an account, known here as `key`. */
  const visitor = async (key: string, game: string) => {
    const res = await send(null, '/matches', { game, daily: true });
    const body = await res.json();
    const cookie = cookieFrom(res, 'session');
    if (!cookie) throw new Error(JSON.stringify(body));
    cookies[key] = cookie;
    return body;
  };
  /** Starts a match and plays `moves` in it. */
  const play = async (id: string, game: string, ...moves: unknown[]) => {
    const call = as(id);
    let { body: m } = await call('/matches', { game, fresh: true });
    for (const move of moves) {
      const r = await call(`/matches/${m.id}/moves`, { move, seq: m.observation.seq });
      if (!r.body.ok) throw new Error(JSON.stringify(r.body));
      m = r.body.match;
    }
    return m;
  };
  const unpublish = (slug: string) => list.delete(slug);
  return { ...s, ids, cookies, headers, as, play, visitor, publish, unpublish, remove };
}
