import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import {
  type Action,
  type Actor,
  type Allowance,
  allowanceSpec,
  CLIENT_HEADER,
  can,
  type Entitlement,
  type ErrorCode,
  type FlagClient,
  INTERNAL_CHANNEL,
  IOS_AGENT,
  internalAgent,
  moreWithPlan,
  needsPlan,
  needsTerms,
  planNeeded,
  type Resource,
  readClient,
  TERMS_NEEDED,
  UNKNOWN_CLIENT,
  usedUpWords,
  versionIn,
} from 'zolvery/platform';
import { BUDGET } from './config';
import { fileSender } from './sender';

export class HttpError extends Error {
  readonly status: number;
  readonly code?: ErrorCode;
  readonly entitlement?: Entitlement;
  constructor(status: number, message: string, code?: ErrorCode, entitlement?: Entitlement) {
    super(message);
    this.status = status;
    this.code = code;
    this.entitlement = entitlement;
  }
}

/** Refuses more of an allowance the actor has used up. */
export const usedUp = (
  e: Allowance,
  most: number,
  message = usedUpWords(e, most),
  status = allowanceSpec(e).per ? 429 : 409,
) => new HttpError(status, message, 'limit', e);

/** Refuses more of a bounded allowance, naming it when a higher plan gives the actor more. */
export const noRoom = (actor: Actor, e: Allowance, most: number, message = usedUpWords(e, most)) =>
  moreWithPlan(actor, e) ? usedUp(e, most, message) : new HttpError(409, message);

export interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  params: Record<string, string>;
  actor: Actor;
  /** The parsed JSON body. */
  body<T = any>(): Promise<T>;
  /** The body as sent, for checking a signature over it. */
  raw(): Promise<Buffer>;
  /** Throws 401 or 403 unless `can(actor, action, resource)`. */
  require(action: Action, resource?: Resource): void;
}

/** Stored files can't be reached right now. Unlike a missing file, this may pass. */
export class StorageError extends Error {}

/** A stored file, sent without a private copy per response. */
export interface FileBody {
  /** Where the file is on disk, or the name it is cached under when `load` is set. */
  path: string;
  size: number;
  /** True when the contents at `path` never change. */
  immutable: boolean;
  /** Reads a file kept elsewhere. Such files are always served from the shared cache. */
  load?: () => Promise<Buffer>;
}
export type Body = string | Buffer | FileBody;

export const IMMUTABLE = 'public, max-age=31536000, immutable';

export async function fileBody(path: string, immutable = true): Promise<FileBody | null> {
  const s = await stat(path).catch(() => null);
  return s?.isFile() ? { path, size: s.size, immutable } : null;
}

// Concurrent responses share one buffer. Oldest use is evicted first.
const cache = new Map<string, { data: Promise<Buffer>; size: number }>();
let cached = 0;
// Remote files being fetched, so that concurrent readers share one fetch.
const fetching = new Map<string, Promise<Buffer | null>>();
/** Drops the shared copy of a file that is being removed. */
export function evict(path: string) {
  fetching.delete(path);
  cached -= cache.get(path)?.size ?? 0;
  cache.delete(path);
}
function keep(path: string, size: number, data: Promise<Buffer>) {
  evict(path);
  const entry = { data, size };
  cached += size;
  data.catch(() => {
    if (cache.get(path) === entry) evict(path);
  });
  cache.set(path, entry);
  for (const old of cache.keys()) {
    if (cached <= BUDGET.fileCacheBytes) break;
    evict(old);
  }
  return entry;
}
function hit(path: string) {
  const entry = cache.get(path);
  if (entry) {
    cache.delete(path);
    cache.set(path, entry);
  }
  return entry;
}
function shared({ path, size, load }: FileBody): Promise<Buffer> {
  return (hit(path) ?? keep(path, size, load ? load() : readFile(path))).data;
}

/**
 * The contents of an immutable file kept elsewhere, through the shared cache.
 * `fetch` resolves to null when the file is missing.
 */
export function cachedFile(path: string, fetch: () => Promise<Buffer | null>) {
  const entry = hit(path);
  if (entry) return entry.data;
  let next = fetching.get(path);
  if (!next) {
    const mine: Promise<Buffer | null> = fetch()
      .then((data) => {
        // A file removed meanwhile stays out of the cache.
        if (data && fetching.get(path) === mine) keep(path, data.length, Promise.resolve(data));
        return data;
      })
      .finally(() => {
        if (fetching.get(path) === mine) fetching.delete(path);
      });
    fetching.set(path, mine);
    next = mine;
  }
  return next;
}

/** A raw response. Any other return value is sent as JSON. */
export class Reply {
  constructor(
    readonly body: Body,
    readonly headers: Record<string, string>,
    readonly status = 200,
  ) {}
}

/** An image that can run nothing when opened on its own. */
export function imageReply(
  body: Body | null | undefined,
  type: string,
  cache: string,
  /** True for pictures meant only for this site's own pages. */
  own = false,
): Reply {
  if (!body) throw new HttpError(404, 'Not found');
  return new Reply(body, {
    'content-type': type,
    'cache-control': cache,
    'content-security-policy':
      type === 'image/svg+xml'
        ? "default-src 'none'; style-src 'unsafe-inline'; sandbox"
        : "default-src 'none'; sandbox",
    ...(own ? { 'cross-origin-resource-policy': 'same-origin' } : {}),
    'x-content-type-options': 'nosniff',
  });
}

/** A game's icon. */
export const iconReply = (icon: { type: string; data: Body }, cache: string) =>
  imageReply(icon.data, icon.type, cache);

export type Handler = (ctx: Ctx) => unknown | Promise<unknown>;
export type Upgrade = (
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  actor: Actor,
) => Promise<void>;

/**
 * Where a request comes from, for release flags limited to some platforms. The iOS app's
 * user agent outweighs what the header claims, and only that agent can say an iOS build is
 * an internal one. Callers can claim anything, so this keeps features out of the apps and
 * guards nothing secret.
 */
export function clientOf(req: IncomingMessage): FlagClient {
  const said = readClient(req.headers[CLIENT_HEADER]);
  const agent = req.headers['user-agent'] ?? '';
  if (agent.includes(IOS_AGENT)) {
    if (said.platform === 'other' && req.headers[CLIENT_HEADER] !== undefined) return said;
    const version =
      versionIn(/(?:^|\s)Zolvery\/(\S+)/.exec(agent)?.[1]) ??
      (said.platform === 'ios' ? said.version : undefined);
    return {
      platform: 'ios',
      ...(version ? { version } : {}),
      ...(internalAgent(agent) ? { channel: INTERNAL_CHANNEL } : {}),
    };
  }
  if (said.platform === 'ios') delete said.channel;
  return /zolvery/i.test(agent) && said.platform === 'web' ? UNKNOWN_CLIENT : said;
}

export interface RouteOptions {
  /** False answers 404 before anything else is checked, as for a feature not released. */
  shown?: (actor: Actor, req: IncomingMessage) => boolean;
  /** Checked before the handler runs. */
  allow?: Action;
  bodyBytes?: number;
}

export interface Route {
  method: string;
  /** The address as registered, such as `/api/things/:id`. */
  path: string;
  /** The feature that registered it. */
  feature: string;
  pattern: RegExp;
  keys: string[];
  handler: Handler;
  options: RouteOptions;
}

export function compileRoute(
  spec: string,
  handler: Handler,
  options: RouteOptions = {},
  feature = 'core',
): Route {
  const [method, path] = spec.split(' ');
  if (!path?.startsWith('/')) throw new Error(`Bad route "${spec}"`);
  const keys: string[] = [];
  const source = path.replace(/:(\w+)/g, (_, k) => {
    keys.push(k);
    return '([^/]+)';
  });
  return { method, path, feature, pattern: new RegExp(`^${source}$`), keys, handler, options };
}

export function requireCan(actor: Actor, action: Action, resource?: Resource) {
  if (can(actor, action, resource)) return;
  if (needsTerms(actor, action, resource)) throw new HttpError(403, TERMS_NEEDED, 'terms');
  if (actor.id === null) throw new HttpError(401, 'Sign in first');
  if (needsPlan(actor, action, resource))
    throw new HttpError(
      403,
      planNeeded(action as Entitlement, actor),
      'plan',
      action as Entitlement,
    );
  if (actor.guest && can({ ...actor, guest: undefined, terms: undefined }, action, resource))
    throw new HttpError(403, 'Create an account to do that');
  throw new HttpError(403, "You can't do that here");
}

export async function readJson(req: IncomingMessage, max: number): Promise<any> {
  if (!req.headers['content-type']?.startsWith('application/json')) {
    throw new HttpError(415, 'Send JSON');
  }
  const raw = await readRaw(req, max);
  try {
    return JSON.parse(raw.toString());
  } catch {
    throw new HttpError(400, 'That is not valid JSON');
  }
}

export async function readRaw(req: IncomingMessage, max: number): Promise<Buffer> {
  if (Number(req.headers['content-length'] ?? 0) > max)
    throw new HttpError(413, 'That is too large');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > max) throw new HttpError(413, 'That is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The text of an answer from another service. Throws past `max` bytes. */
export async function readCapped(res: Response, max: number): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body?.getReader();
  for (;;) {
    const next = await reader?.read();
    if (!next || next.done) break;
    size += next.value.byteLength;
    if (size > max) {
      await reader!.cancel();
      throw new Error('The answer was too large');
    }
    chunks.push(next.value);
  }
  return Buffer.concat(chunks).toString();
}

const sendFile = fileSender();

export function send(res: ServerResponse, { body, headers, status }: Reply) {
  const file = typeof body === 'string' || Buffer.isBuffer(body) ? null : body;
  res.writeHead(status, {
    'content-length': String(file ? file.size : Buffer.byteLength(body as string | Buffer)),
    ...headers,
  });
  if (!file) return void res.end(body);
  if (res.req.method === 'HEAD') return void res.end();
  if (file.load || (file.immutable && file.size <= BUDGET.fileSend.cachedBytes)) {
    shared(file).then(
      (data) => res.end(data),
      () => res.destroy(),
    );
    return;
  }
  void sendFile(res, file.path, file.size);
}

export const json = (value: unknown, status = 200) =>
  new Reply(
    JSON.stringify(value ?? null),
    {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
    status,
  );
