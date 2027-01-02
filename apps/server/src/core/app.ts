import { createServer, IncomingMessage, type Server, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { join } from 'node:path';
import {
  type Actor,
  type Allowance,
  type AllowanceUsage,
  DEFAULT_PLANS,
  type Entitlement,
  GUEST,
  type PaidPlan,
  type Plan,
  type PlanConfig,
  type SignInProvider,
  type WebAnalytics,
} from 'zolvery/platform';
import { ExecError, RulesError } from 'zolvery/runtime';
import { SILENT, type Telemetry } from 'zolvery/telemetry';
import { fakeIssuer, type Identify, type Issuer } from './auth';
import { builtCatalog, type Catalog } from './catalog';
import { BUDGET, type Config } from './config';
import { isRemote, openData, type Placement, placementOf, scopesOf } from './db/remote';
import type { Step } from './db/store';
import {
  type Ctx,
  compileRoute,
  type Handler,
  HttpError,
  json,
  Reply,
  type Route,
  type RouteOptions,
  readJson,
  readRaw,
  requireCan,
  StorageError,
  send,
  type Upgrade,
} from './http';
import { clientKey, gauge, limiter, slotsPerKey, tooMany } from './limit';
import type { Fault, Observed, Observer } from './observe';
import { clientIp } from './proxy';
import { createRulesQueue, type RulesQueue, type WorkerHandle } from './queue';
import type { Ranking, Screening } from './ranking';
import { type Dress, dressAll, serveStatic } from './static';
import { type Blobs, openStorage, storageAt } from './storage';
import { isStoreError, type Store } from './store';

/** A typed key for a service one feature offers to others. */
export interface ServiceKey<T> {
  readonly name: string;
  readonly type?: T;
}
export const serviceKey = <T>(name: string): ServiceKey<T> => ({ name });

export interface Services {
  provide<T>(key: ServiceKey<T>, value: T): void;
  /** Throws when no feature provides it. */
  get<T>(key: ServiceKey<T>): T;
  /** For optional services. Look these up at request time. */
  find<T>(key: ServiceKey<T>): T | undefined;
}

function createServices(): Services {
  const map = new Map<string, unknown>();
  return {
    provide(key, value) {
      if (map.has(key.name)) throw new Error(`Service ${key.name} is already provided`);
      map.set(key.name, value);
    },
    get<T>(key: ServiceKey<T>) {
      if (!map.has(key.name)) throw new Error(`Service ${key.name} is missing`);
      return map.get(key.name) as T;
    },
    find: <T>(key: ServiceKey<T>) => map.get(key.name) as T | undefined,
  };
}

/**
 * Current display names, offered by the accounts feature under `PLAYERS`.
 * A missing id is a deleted or hidden player. Without this service, features
 * show the name they stored.
 */
/** Deletions of suspended players that wait for a moderator. */
export interface HeldSuspensions {
  since: number;
  count: number;
  /** When the latest of them was suspended. */
  through: number;
}

export interface Players {
  names(ids: readonly string[]): Promise<Map<string, string>>;
  /** The player with current roles, or null once deleted. */
  get(id: string): Promise<Actor | null>;
  /** The id of the player with this name, or null. */
  named(name: string): Promise<string | null>;
  /** When each of these accounts joined. Guests and hidden or deleted players are left out. */
  joined(ids: readonly string[]): Promise<Map<string, number>>;
  /** The same for at most `limit` accounts that joined in `[from, to)`, newest first. */
  joinedBetween(from: number, to: number, limit: number): Promise<Map<string, number>>;
  /**
   * Registers cleanup for deleted accounts. Call during setup, with `after: ['auth']`.
   * The hook runs inside the deleting transaction; throw an `HttpError` to refuse.
   * A function it returns runs after the deletion commits.
   * `drain` removes a player's bulk rows in batches. It must be safe to repeat, and
   * runs outside any transaction only when deleting at once exceeds a database limit.
   */
  onDelete(
    hook: (id: string) => Promise<void | (() => void | Promise<void>)>,
    o?: { drain?: (id: string) => Promise<void> },
  ): void;
  /** Hides or restores a player. False when there is no such player. */
  setHidden(id: string, hidden: boolean): Promise<boolean>;
  /** Runs inside the transaction that hides or restores a player. Suspension counts as hiding. */
  onHide(hook: (id: string, hidden: boolean) => Promise<void>): void;
  /**
   * Shuts a player out, or lets them back in. Suspending ends their sessions,
   * refuses sign-in, and hides them. Lifting it leaves a moderator's
   * hiding in place, and stays lifted after a restore from an older backup.
   * Moderators are never suspended. False when there is no such player or a
   * moderator was to be suspended.
   */
  setSuspended(id: string, suspended: boolean): Promise<boolean>;
  /**
   * Deletes up to `limit` players suspended at or before `before`, as their owners
   * would. One restored meanwhile stays. When that would pass `perDay` deletions in
   * 24 hours, none go and all wait until `releaseHeld()` or until none are left.
   * Returns how many went.
   */
  removeSuspended(before: number, limit: number, perDay: number): Promise<number>;
  /** The deletions `removeSuspended()` holds back, or null. */
  heldSuspensions(before: number): Promise<HeldSuspensions | null>;
  /**
   * Lets players suspended at or before `through` go regardless of the daily limit,
   * and ends the hold. False when nothing is held.
   */
  releaseHeld(through: number): Promise<boolean>;
  /** Suspended players, the latest first. */
  suspended(limit: number): Promise<{ id: string; name: string; guest: boolean; at: number }[]>;
}
export const PLAYERS = serviceKey<Players>('players');

/**
 * Guests who play under a name without an account, offered by the accounts
 * feature. Each is also a player in `PLAYERS`, whose actor has `guest` set.
 */
export interface Guests {
  /**
   * Creates a guest for the caller and runs `seat` with them. When that
   * succeeds the response carries the guest's session; otherwise the guest
   * is discarded.
   */
  admit<T>(
    ctx: Ctx,
    name: unknown,
    terms: unknown,
    seat: (guest: Actor) => Promise<T>,
    /** True when the guest comes to open a table of their own. */
    hosts?: boolean,
  ): Promise<T>;
  /**
   * The visitor behind a request whose actor has no id. A visitor is a guest
   * without a name, whom only features that ask here can see.
   */
  visitor(req: IncomingMessage): Promise<Actor | null>;
  /**
   * Creates a visitor for the caller and runs `seat` with them, as `admit`
   * does. Signing in or being admitted later takes over what they played.
   */
  visit<T>(ctx: Ctx, seat: (visitor: Actor) => Promise<T>): Promise<T>;
  /** Keeps a guest who just played for longer. Does nothing for accounts. */
  played(id: string): Promise<void>;
  /**
   * Runs inside the transaction in which a guest signs in to an account that
   * already existed. Move what the account should keep. The guest is deleted
   * right after. A function returned runs after the commit.
   */
  onMerge(
    hook: (guest: string, account: string) => Promise<void | (() => void | Promise<void>)>,
  ): void;
  /**
   * Runs like `onMerge`, and also when a guest becomes a new account, in
   * which case `guest` and `account` are the same id.
   */
  onJoin(hook: (guest: string, account: string) => Promise<void>): void;
}
export const GUEST_PLAYERS = serviceKey<Guests>('guests');

/**
 * Signed-in sessions, offered by the accounts feature, for what belongs to one
 * device. A session's id is opaque and useless for signing in.
 */
export interface Sessions {
  /** The session behind a request, or null. */
  of(req: IncomingMessage): Promise<string | null>;
  /** The player a session belongs to, or null once it has ended. */
  player(id: string): Promise<string | null>;
  /**
   * Who a live session signs in, under the checks its cookie passes, and when
   * it ends. Pass the request acting for it, or null for work in the background.
   */
  holder(
    id: string,
    req: IncomingMessage | null,
  ): Promise<{ actor: Actor; expires: number } | null>;
  /** Runs when a player signs out. Sessions that expire or are pushed out end silently. */
  onEnd(hook: (id: string) => Promise<void>): void;
  /**
   * Runs inside the transaction in which a guest signs in and the session `to`
   * of `player` takes the place of `from`.
   */
  onReplace(hook: (from: string, to: string, player: string) => Promise<void>): void;
}
export const SESSIONS = serviceKey<Sessions>('sessions');

/** Who was invited to private games, offered by the review feature. */
export interface Access {
  invited(slug: string, player: string): Promise<boolean>;
  /** Everyone invited to the game. */
  players(slug: string): Promise<string[]>;
  /** Whether the game's maker could invite `player` now. */
  canGrant(slug: string, by: Actor, player: string): Promise<boolean>;
  /** Lets `player` in on behalf of the maker. False when that isn't possible. */
  grant(slug: string, by: Actor, player: string): Promise<boolean>;
  /** Runs inside the transaction in which some players lose access to a game. */
  onLose(hook: (slug: string) => Promise<void>): void;
}
export const ACCESS = serviceKey<Access>('access');

/** The game as `actor` may reach it. Use this before asking `can()` about a game. */
export async function seenBy<G extends { slug: string; private?: true; invited?: true }>(
  app: App,
  actor: { id: string | null },
  game: G,
): Promise<G> {
  if (!game.private) return game;
  const { invited: _, ...rest } = game;
  const yes = !!actor.id && !!(await app.services.find(ACCESS)?.invited(game.slug, actor.id));
  return (yes ? { ...rest, invited: true } : rest) as G;
}

/** Players each viewer chose not to see, offered by the moderation feature. */
export interface Blocks {
  /** With `veiled`, also authors blocked from a ballot whose round is still open. */
  blocked(viewer: string, veiled?: boolean): Promise<ReadonlySet<string>>;
  /** True when either player blocked the other. */
  apart(a: string, b: string): Promise<boolean>;
  /** Everyone `player` is apart from, whichever side blocked. */
  apartFrom(player: string): Promise<ReadonlySet<string>>;
  /**
   * Runs inside the transaction in which `viewer` blocks `player`. With `late`,
   * also before a block of an anonymous author that has since taken effect is lifted.
   */
  onBlock(hook: (viewer: string, player: string) => Promise<void>, o?: { late?: boolean }): void;
}
export const BLOCKS = serviceKey<Blocks>('blocks');

/** Checks what players make before others see it. Absent when nothing is checked. */
export const SCREENING = serviceKey<Screening>('screening');

const NOBODY: ReadonlySet<string> = new Set();
/** The players `viewer` blocked. Boards pass `veiled` to include anonymous authors. */
export const blockedBy = async (
  app: App,
  viewer: string | null | undefined,
  veiled = false,
): Promise<ReadonlySet<string>> =>
  (viewer && (await app.services.find(BLOCKS)?.blocked(viewer, veiled))) || NOBODY;

/** A paid plan given to one account for a while. */
export interface Grant {
  player: string;
  plan: PaidPlan;
  /** Who gave it, such as `moderator` or a payment provider. Defaults to `grant`. */
  source?: string;
  /** Names the grant within its source. Granting the same one again replaces it. */
  ref?: string;
  /** When it ends, in ms. Null or absent lasts until revoked. */
  until?: number | null;
}

/** The release flags on for an actor that the browser may know about, offered by the flags feature. */
export const VISIBLE_FLAGS =
  serviceKey<(actor: Actor, req: IncomingMessage) => string[]>('visible-flags');

/** Outside providers the sender of a request may sign in with, offered by the auth feature. */
export const OFFERED_PROVIDERS =
  serviceKey<(req: IncomingMessage) => SignInProvider[]>('offered-providers');

/** Website analytics and the outside origins browsers reach for it, offered by the analytics feature. */
export const WEB_ANALYTICS = serviceKey<{
  config: WebAnalytics;
  connect: string[];
  /** The settings as they stand now, when they change while the server runs. */
  now?: () => WebAnalytics;
}>('web-analytics');

/** Measurements any feature may take, offered by the telemetry feature. */
export const TELEMETRY = serviceKey<Telemetry>('telemetry');
/** Telemetry, or a stand-in that measures nothing. Look this up at request time or in `onStart`. */
export const telemetry = (app: App): Telemetry => app.services.find(TELEMETRY) ?? SILENT;

/** What a feature says about an entitlement it enforces. */
export interface Provision {
  /** Whether it is provided now, to this actor when one is given. */
  on?(actor?: Actor, req?: IncomingMessage): boolean;
  /**
   * How much of an allowance the feature counts itself is used, or null when it doesn't
   * apply. Give `most` too when what was granted earlier differs.
   */
  used?(actor: Actor, most: number): Promise<number | AllowanceUsage | null> | number | null;
  /** Counts daily use with `spend`. */
  counted?: true;
}

/** Paid plans, offered by the billing feature. Ask `can()` about an actor's entitlements. */
export interface Billing {
  /** True while paid plans are on for everyone. */
  readonly enabled: boolean;
  /** True while paid plans are on for anyone. */
  readonly anyone: boolean;
  /** Whether this reader should see how paid plans handle data. */
  disclosed(actor: Actor): boolean;
  /** `free` while paid plans are off for the player. */
  plan(player: string): Promise<Plan>;
  /**
   * The actor with their current plan. Core and accounts apply it wherever actors are made.
   * With `req`, gates kept to some places apply only when the request comes from one.
   */
  entitle(actor: Actor, req?: IncomingMessage): Promise<Actor>;
  /** The plans in force. */
  readonly plans: PlanConfig;
  /** Returns the grant's id. */
  grant(g: Grant): Promise<string>;
  revoke(id: string): Promise<boolean>;
  /**
   * Runs `work` against the actor's allowance for today. Throws `usedUp` once
   * nothing is left. Work that fails isn't counted.
   */
  spend<T>(actor: Actor, kind: Allowance, work: () => Promise<T>, refusal?: string): Promise<T>;
  /** What is left of that allowance today, or null without a limit. */
  left(actor: Actor, kind: Allowance): Promise<{ left: number; most: number } | null>;
  /** The different games the actor started today, or null without a limit. */
  games(actor: Actor): Promise<AllowanceUsage | null>;
  /**
   * Runs `work` that starts `game`, counting it toward `games.daily`. Throws `usedUp`
   * when no more games may start. Work that fails isn't counted.
   */
  count<T>(actor: Actor, game: string, work: () => Promise<T>): Promise<T>;
  /** Hears that a player's grants changed. */
  onChange(fn: (player: string) => Promise<void>): () => void;
  /**
   * Says this server provides `what`, and how its use is counted. Entitlements marked
   * `provided` are offered only then, and plans outside `SOLD` go on sale once they
   * give more of one. Call in `onStart`.
   */
  provide(what: Entitlement, how?: Provision): void;
  /** How many accounts hold `plan` now. */
  holders(plan: PaidPlan): Promise<number>;
}
export const BILLING = serviceKey<Billing>('billing');

export const NO_BILLING: Billing = {
  enabled: false,
  anyone: false,
  disclosed: () => false,
  plan: async () => 'free',
  entitle: async (a) => a,
  plans: DEFAULT_PLANS,
  games: async () => null,
  count: (_, __, work) => work(),
  async grant() {
    throw new Error('Billing is off');
  },
  revoke: async () => false,
  spend: (_, __, work) => work(),
  left: async () => null,
  onChange: () => () => {},
  provide() {},
  holders: async () => 0,
};
/** Paid plans, or a stand-in that is off. Look this up at request time or in `onStart`. */
export const billing = (app: App): Billing => app.services.find(BILLING) ?? NO_BILLING;

/** What every feature receives. */
export interface App {
  config: Config;
  store: Store;
  /** Stored files in a folder of one feature's own, on disk or in S3. */
  blobs(folder: string): Blobs;
  rules: RulesQueue;
  services: Services;
  rankings: Map<string, Ranking>;
  /** Replaceable by a feature during setup. */
  catalog: Catalog;
  issuer: Issuer | null;
  identify: Identify;
  /** Hears about requests, jobs, and rules runs. Set by a feature during setup. */
  observer: Observer | null;
  /** The client's address, seen through `TRUSTED_PROXIES`. Works for routes and upgrades. */
  clientIp(req: IncomingMessage): string;
  /**
   * A rate limit per client address. The returned function throws a 429.
   * Off in development, where every browser shares one address.
   */
  clientLimit(max: number, windowMs: number): (req: IncomingMessage) => void;
  /** A cap on work held at once per client address. Null when full; otherwise call to release. */
  clientGauge(max: number): (req: IncomingMessage) => (() => void) | null;
  /** Registers a handler for `"GET /api/things/:id"`. */
  route(spec: string, handler: Handler, options?: RouteOptions): void;
  /**
   * Lets features rewrite the app's page for each address, whoever asks. Each builds on the
   * last. `read` answers a GET route as it would for a signed-out visitor.
   */
  dress(fn: (url: URL, read: <T>(path: string) => Promise<T>) => Dress): void;
  /** Registers a WebSocket upgrade handler. */
  upgrade(path: string, handler: Upgrade): void;
  /** Runs once every feature is set up, before the server takes requests. */
  onStart(fn: () => void | Promise<void>): void;
  /** Runs `fn` every `ms` until the server closes, skipping while it still runs and logging failures. */
  every(ms: number, fn: () => void | Promise<void>): void;
  onClose(fn: () => void | Promise<void>): void;
}

/** The default export of `src/<feature>/index.ts`. */
export interface Feature {
  name: string;
  /** Features that must be set up first. */
  after?: string[];
  /** Append-only SQL steps. */
  migrations?: Step[];
  setup(app: App): void | Promise<void>;
}

export const defineFeature = (f: Feature) => f;

export function order(features: Feature[]): Feature[] {
  const byName = new Map(features.map((f) => [f.name, f]));
  if (byName.size !== features.length) throw new Error('Two features share a name');
  const done = new Set<Feature>();
  const visiting = new Set<string>();
  const visit = (name: string) => {
    const f = byName.get(name);
    if (!f) throw new Error(`Missing feature ${name}`);
    if (done.has(f)) return;
    if (visiting.has(name)) throw new Error(`Feature cycle at ${name}`);
    visiting.add(name);
    for (const dep of f.after ?? []) visit(dep);
    done.add(f);
  };
  for (const name of [...byName.keys()].sort()) visit(name);
  return [...done];
}

/** Why handling failed, or null for a refusal the handler meant. */
function faultOf(e: unknown): Fault | null {
  if (e instanceof HttpError) return null;
  if (e instanceof StorageError || isStoreError(e, 'conflict', 'unavailable')) return 'storage';
  if (e instanceof ExecError && e.kind === 'busy') return 'busy';
  if (e instanceof RulesError || e instanceof ExecError) return 'rules';
  return 'unexpected';
}

function toReply(e: unknown, fault = faultOf(e)): Reply {
  if (e instanceof HttpError)
    return json({ error: e.message, code: e.code, entitlement: e.entitlement }, e.status);
  if (fault === 'storage') {
    console.error(e);
    return json({ error: 'Zolvery is busy right now. Try again in a moment.' }, 503);
  }
  if (fault === 'busy')
    return json({ error: 'Zolvery is busy right now. Try again in a moment.' }, 503);
  if (fault === 'rules') return json({ error: (e as Error).message }, 422);
  console.error(e);
  return json({ error: 'Something went wrong' }, 500);
}

export interface Overrides {
  store?: Store;
  /** Where data lives when no `store` is given. */
  placement?: Placement;
  catalog?: Catalog;
  spawn?: () => WorkerHandle;
  /** Enforces per-address limits in development too. */
  limitClients?: boolean;
}

export async function createApp(config: Config, features: Feature[], over: Overrides = {}) {
  const routes: Route[] = [];
  const seen = new Set<string>();
  const upgrades = new Map<string, Upgrade>();
  const closers: (() => void | Promise<void>)[] = [];
  const starters: (() => void | Promise<void>)[] = [];
  const dresses: Parameters<App['dress']>[0][] = [];
  const frameHost = config.frameOrigin ? new URL(config.frameOrigin).host : null;
  const limited = !config.dev || !!over.limitClients;
  const keyOf = (req: IncomingMessage) => clientKey(app.clientIp(req));

  const ordered = order(features);
  const placement = over.placement ?? placementOf(config.env);
  const storage = isRemote(placement)
    ? storageAt(placement.files, config.dataDir)
    : openStorage(config.env, config.dataDir);
  await storage.check();
  const catalog =
    over.catalog ?? (await builtCatalog(join(config.distDir, 'games'), config.frameOrigin));
  // Before any feature opens the journal, so that it shares the mirror.
  const data = over.store ? null : await openData(config.dataDir, placement, scopesOf(ordered));
  const closeStore = () => (data ? data.close() : app.store.close());
  /** The feature being set up or started. */
  let owner = 'core';
  const owners = new Map<() => void | Promise<void>, string>();

  const app: App = {
    config,
    store: over.store ?? data!.store,
    blobs: storage.folder,
    rules: createRulesQueue(
      over.spawn ??
        (() => {
          throw new Error('No rules worker configured');
        }),
      BUDGET.rules,
      () => app.observer?.rules,
    ),
    services: createServices(),
    rankings: new Map(),
    catalog,
    issuer: config.dev ? fakeIssuer() : null,
    identify: () => GUEST,
    observer: null,
    clientIp: (req) => clientIp(req, config.trusted),
    clientLimit(max, windowMs) {
      if (!limited) return () => {};
      const hit = limiter(max, windowMs);
      return (req) => hit(keyOf(req));
    },
    clientGauge(max) {
      if (!limited) return () => () => {};
      const hold = gauge(max);
      return (req) => hold(keyOf(req));
    },
    route(spec, handler, options) {
      const key = spec.replace(/:\w+/g, ':');
      if (seen.has(key)) throw new Error(`Duplicate route ${spec}`);
      seen.add(key);
      routes.push(compileRoute(spec, handler, options, owner));
    },
    dress: (fn) => void dresses.push(fn),
    upgrade: (path, handler) => void upgrades.set(path, handler),
    onStart(fn) {
      starters.push(fn);
      owners.set(fn, owner);
    },
    every(ms, fn) {
      let running = false;
      const feature = owner;
      const timer = setInterval(async () => {
        if (running) return;
        running = true;
        try {
          await (app.observer ? app.observer.job(feature, fn) : fn());
        } catch (e) {
          console.error(e);
        } finally {
          running = false;
        }
      }, ms).unref();
      closers.push(() => clearInterval(timer));
    },
    onClose: (fn) => void closers.push(fn),
  };

  try {
    for (const f of ordered) {
      if (f.migrations) await app.store.migrate(f.name, f.migrations);
      owner = f.name;
      await f.setup(app);
    }
    for (const fn of starters) {
      owner = owners.get(fn) ?? 'core';
      await fn();
    }
    owner = 'core';
  } catch (e) {
    await data?.close().catch(() => {});
    throw e;
  }

  const sameOrigin = (req: IncomingMessage) => {
    const origin = req.headers.origin;
    if (!origin) return true;
    if (origin === config.origin) return true;
    return config.dev && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  };

  let inFlight = 0;
  let healthy = 0;
  const pace = app.clientLimit(BUDGET.client.perMinute, 60_000);
  const C = BUDGET.client;
  const admit = limited
    ? slotsPerKey(C.inFlight, C.queue, C.queueInAll, tooMany, C.waitMs, { reserve: C.forApi })
    : null;
  const holdSocket = app.clientGauge(BUDGET.client.sockets);

  async function answer(
    r: Route,
    m: RegExpExecArray,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
    actor: Actor,
  ) {
    if (r.options.shown && !r.options.shown(actor, req)) throw new HttpError(404, 'Not found');
    if (r.options.allow) requireCan(actor, r.options.allow);
    let params: Record<string, string>;
    try {
      params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    } catch {
      throw new HttpError(400, 'Bad address');
    }
    const ctx: Ctx = {
      req,
      res,
      url,
      params,
      actor,
      body: () => readJson(req, r.options.bodyBytes ?? BUDGET.bodyBytes),
      raw: () => readRaw(req, r.options.bodyBytes ?? BUDGET.bodyBytes),
      require: (action, resource) => requireCan(actor, action, resource),
    };
    return r.handler(ctx);
  }

  /** What a GET route tells a signed-out visitor. */
  async function read<T>(path: string): Promise<T> {
    const url = new URL(path, config.origin);
    for (const r of routes) {
      const m = r.method === 'GET' ? r.pattern.exec(url.pathname) : null;
      if (!m) continue;
      const req = new IncomingMessage(new Socket());
      req.method = 'GET';
      req.url = path;
      const actor = await billing(app).entitle(GUEST);
      const out = await answer(r, m, url, req, new ServerResponse(req), actor);
      if (out instanceof Reply) throw new Error(`${path} answers with no plain value`);
      return out as T;
    }
    throw new HttpError(404, 'Not found');
  }

  async function handle(req: IncomingMessage, res: ServerResponse, seen?: Observed) {
    const url = URL.parse(req.url ?? '/', config.origin);
    if (!url) throw new HttpError(400, 'Bad address');
    const path = url.pathname;
    const method = req.method === 'HEAD' ? 'GET' : (req.method ?? 'GET');

    if (path === '/health') {
      if (Date.now() - healthy > BUDGET.db.healthMs) {
        await app.store.get('SELECT 1 AS ok');
        healthy = Date.now();
      }
      return send(res, json({ ok: true }));
    }
    // The frame origin serves frames and nothing else.
    if (frameHost && (req.headers.host === frameHost) !== path.startsWith('/f/')) {
      throw new HttpError(404, 'Not found');
    }

    for (const r of routes) {
      if (r.method !== method) continue;
      const m = r.pattern.exec(path);
      if (!m) continue;
      const work = async () => {
        if (method !== 'GET' && !sameOrigin(req))
          throw new HttpError(403, 'Cross-site request refused');
        const actor: Actor = await billing(app).entitle(await app.identify(req, res), req);
        if (seen) seen.actor = actor;
        return answer(r, m, url, req, res, actor);
      };
      if (seen) seen.route = r;
      const out = await (seen && app.observer
        ? app.observer.request(seen as Observed & { route: Route }, work)
        : work());
      if (res.headersSent || res.writableEnded) return;
      return send(res, out instanceof Reply ? out : json(out));
    }

    // Paths under /f/ never fall through to the app, which isn't sandboxed.
    if (method !== 'GET' || path.startsWith('/api/') || path.startsWith('/f/'))
      throw new HttpError(404, 'Not found');
    send(
      res,
      await serveStatic(
        config,
        path,
        dresses.length ? dressAll(dresses.map((d) => d(url, read))) : undefined,
        app.services.find(WEB_ANALYTICS)?.connect,
      ),
    );
  }

  function serve(req: IncomingMessage, res: ServerResponse) {
    inFlight++;
    // The slot is held until the work is done and the response has left.
    const sent = new Promise((r) => res.once('finish', r).once('close', r));
    const watch = req.url === '/health' ? null : app.observer;
    const seen: Observed | undefined = watch
      ? { req, route: null, actor: null, fault: null, since: performance.now() }
      : undefined;
    return handle(req, res, seen)
      .catch((e) => {
        const fault = faultOf(e);
        if (seen) seen.fault = fault;
        return res.headersSent ? res.destroy() : send(res, toReply(e, fault));
      })
      .then(() => {
        if (watch && seen) watch.end(seen, res.headersSent ? res.statusCode : 500);
        // Only now, since handling a request may take longer than this.
        if (!res.writableFinished && !res.destroyed) {
          res.setTimeout(BUDGET.stallMs, () => res.destroy());
          return sent.then(() => res.setTimeout(0));
        }
        return sent;
      })
      .finally(() => {
        inFlight--;
      });
  }

  function busy(res: ServerResponse) {
    app.observer?.turnedAway('busy');
    res.setHeader('retry-after', '2');
    send(res, json({ error: 'Zolvery is busy right now. Try again in a moment.' }, 503));
  }

  function refuse(res: ServerResponse, e: unknown) {
    app.observer?.turnedAway('limited');
    res.setHeader('retry-after', '10');
    send(res, toReply(e));
  }

  const server: Server = createServer(
    {
      maxHeaderSize: 8192,
      requestTimeout: BUDGET.requestMs,
      headersTimeout: 10_000,
      keepAliveTimeout: 5_000,
    },
    (req, res) => {
      if (req.url === '/health') return void serve(req, res);
      if (inFlight >= BUDGET.inFlight) return busy(res);
      try {
        pace(req);
      } catch (e) {
        return refuse(res, e);
      }
      if (!admit) return void serve(req, res);
      let waited = false;
      admit(
        keyOf(req),
        async () => {
          // Whoever waited may have left, or others may have filled the server meanwhile.
          if (waited) {
            if (res.destroyed || req.socket.destroyed) return;
            if (inFlight >= BUDGET.inFlight) return busy(res);
          }
          await serve(req, res);
        },
        {
          urgent: !!req.url?.startsWith('/api/'),
          onWait(leave) {
            waited = true;
            res.once('close', leave);
            return () => res.off('close', leave);
          },
        },
      ).catch((e) => {
        if (!res.destroyed) refuse(res, e);
      });
    },
  );
  server.maxConnections = BUDGET.connections;
  server.maxRequestsPerSocket = 500;

  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    try {
      const handler = upgrades.get(new URL(req.url ?? '/', config.origin).pathname);
      if (!handler || !sameOrigin(req) || (frameHost && req.headers.host === frameHost))
        return socket.destroy();
      pace(req);
      const release = holdSocket(req);
      if (!release) return socket.destroy();
      socket.once('close', release);
      if (app.observer) socket.once('close', app.observer.opened());
      const actor = await billing(app).entitle(await app.identify(req), req);
      await handler(req, socket, head, actor);
    } catch {
      socket.destroy();
    }
  });

  return {
    app,
    server,
    async close() {
      server.close();
      server.closeAllConnections();
      for (const fn of closers.reverse()) await fn();
      app.rules.close();
      await closeStore();
      storage.close();
    },
  };
}
