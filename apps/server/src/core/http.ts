import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import {
  type Action,
  type Actor,
  can,
  type Entitlement,
  type ErrorCode,
  needsPlan,
  needsTerms,
  planNeeded,
  type Resource,
  TERMS_NEEDED,
} from 'zolvery/platform';
import { BUDGET } from './config';

export class HttpError extends Error {
  readonly status: number;
  readonly code?: ErrorCode;
  constructor(status: number, message: string, code?: ErrorCode) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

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

/** A file on disk, sent without a private copy per response. */
export interface FileBody {
  path: string;
  size: number;
  /** True when the contents at `path` never change. */
  immutable: boolean;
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
/** Drops the shared copy of a file that is being removed. */
export function evict(path: string) {
  cached -= cache.get(path)?.size ?? 0;
  cache.delete(path);
}
function shared({ path, size }: FileBody): Promise<Buffer> {
  let entry = cache.get(path);
  if (entry) cache.delete(path);
  else {
    entry = { data: readFile(path), size };
    cached += size;
    entry.data.catch(() => evict(path));
  }
  cache.set(path, entry);
  for (const old of cache.keys()) {
    if (cached <= BUDGET.fileCacheBytes) break;
    evict(old);
  }
  return entry.data;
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
export type Upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer, actor: Actor) => void;

export interface RouteOptions {
  /** False answers 404 before anything else is checked, as for a feature not released. */
  shown?: (actor: Actor) => boolean;
  /** Checked before the handler runs. */
  allow?: Action;
  /** Admits API tokens. Their scope still limits `can()`. Other routes refuse them. */
  token?: boolean;
  bodyBytes?: number;
}

export interface Route {
  method: string;
  pattern: RegExp;
  keys: string[];
  handler: Handler;
  options: RouteOptions;
}

export function compileRoute(spec: string, handler: Handler, options: RouteOptions = {}): Route {
  const [method, path] = spec.split(' ');
  if (!path?.startsWith('/')) throw new Error(`Bad route "${spec}"`);
  const keys: string[] = [];
  const source = path.replace(/:(\w+)/g, (_, k) => {
    keys.push(k);
    return '([^/]+)';
  });
  return { method, pattern: new RegExp(`^${source}$`), keys, handler, options };
}

export function requireCan(actor: Actor, action: Action, resource?: Resource) {
  if (can(actor, action, resource)) return;
  if (needsTerms(actor, action, resource)) throw new HttpError(403, TERMS_NEEDED, 'terms');
  if (actor.id === null) throw new HttpError(401, 'Sign in first');
  if (needsPlan(actor, action, resource))
    throw new HttpError(403, planNeeded(action as Entitlement), 'plan');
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

export function send(res: ServerResponse, { body, headers, status }: Reply) {
  const file = typeof body === 'string' || Buffer.isBuffer(body) ? null : body;
  res.writeHead(status, {
    'content-length': String(file ? file.size : Buffer.byteLength(body as string | Buffer)),
    ...headers,
  });
  if (!file) return void res.end(body);
  if (res.req.method === 'HEAD') return void res.end();
  if (file.immutable && file.size <= BUDGET.fileCacheBytes / 4) {
    shared(file).then(
      (data) => res.end(data),
      () => res.destroy(),
    );
    return;
  }
  const stream = createReadStream(file.path, { highWaterMark: 32 * 1024 });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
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
