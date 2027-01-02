// Stored files in an S3 bucket, over a small signed HTTP client.
import http, { type IncomingMessage } from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import { type AwsCredentials, canonicalQuery, presign, sha256, sign, uriEncode } from '../aws';
import { BUDGET } from '../config';
import { cachedFile, StorageError } from '../http';
import { slots } from '../limit';
import { type Backend, parsePath } from './blobs';

export interface S3Config {
  bucket: string;
  region: string;
  /** Put before every key, ending in `/`, or empty. */
  prefix: string;
  /** An S3-compatible service, addressed by path. Null for AWS. */
  endpoint: string | null;
  credentials: AwsCredentials;
}

type Limits = typeof BUDGET.s3;
const EMPTY = sha256('');
const AGAIN = new Set([429, 500, 502, 503, 504]);

interface Answer {
  status: number;
  body: Buffer;
}
class Passing extends StorageError {}

const tag = (xml: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1];
const unxml = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    if (e[0] === '#')
      return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e] ?? '';
  });

function collect(res: IncomingMessage, max: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const length = res.headers['content-length'];
    const size = length === undefined ? -1 : Number(length);
    if (size > max) {
      res.destroy();
      return reject(new StorageError(`S3 sent more than ${max} bytes`));
    }
    // One buffer of the announced size, so a file is held once.
    const whole = size >= 0 ? Buffer.allocUnsafe(size) : null;
    const parts: Buffer[] = [];
    let got = 0;
    res.on('data', (c: Buffer) => {
      if (got + c.length > (whole ? size : max)) {
        res.destroy();
        return reject(new StorageError(`S3 sent more than ${max} bytes`));
      }
      if (whole) c.copy(whole, got);
      else parts.push(c);
      got += c.length;
    });
    res.on('error', (e) => reject(new Passing(`S3 broke off: ${e.message}`)));
    res.on('close', () => {
      if (!res.complete || (whole && got !== size)) reject(new Passing('S3 broke off'));
      else resolve(whole ?? Buffer.concat(parts));
    });
  });
}

export interface S3Object {
  key: string;
  size: number;
  modified: number;
}

/** Objects of one bucket under its prefix. Keys are relative to the prefix. */
export function s3Client(c: S3Config, limits: Limits = BUDGET.s3) {
  const base = new URL(c.endpoint ?? `https://${c.bucket}.s3.${c.region}.amazonaws.com`);
  const root = c.endpoint ? `${base.pathname.replace(/\/$/, '')}/${c.bucket}` : '';
  const net = base.protocol === 'https:' ? https : http;
  const agent = new net.Agent({ keepAlive: true, maxSockets: limits.calls });
  const slot = slots(limits.calls, limits.queue, () => new StorageError('Too many calls to S3'));

  const pathOf = (key: string) =>
    `${root}/${key && (c.prefix + key).split('/').map(uriEncode).join('/')}`;

  const once = (
    method: string,
    key: string,
    query: Record<string, string>,
    max: number,
    body?: Buffer,
    payload = EMPTY,
  ) =>
    new Promise<Answer>((resolve, reject) => {
      const path = pathOf(key);
      const q = canonicalQuery(query);
      const headers = sign(
        {
          method,
          path,
          query: q,
          headers: { host: base.host, 'x-amz-content-sha256': payload },
          payload,
        },
        c.credentials,
        c.region,
        's3',
      );
      if (body) headers['content-length'] = String(body.length);
      const req = net.request(
        {
          protocol: base.protocol,
          hostname: base.hostname.replace(/^\[|\]$/g, ''),
          port: base.port,
          method,
          path: q ? `${path}?${q}` : path,
          headers,
          agent,
        },
        (res) => {
          const status = res.statusCode ?? 0;
          collect(res, status < 300 ? max : 16 * 1024).then(
            (body) => resolve({ status, body }),
            reject,
          );
        },
      );
      const timer = setTimeout(() => req.destroy(new Error('timed out')), limits.callMs);
      req.on('close', () => clearTimeout(timer));
      req.on('error', (e) => reject(new Passing(`S3 is unreachable: ${e.message}`)));
      req.end(body);
    });

  const call = (
    method: string,
    key: string,
    o: { query?: Record<string, string>; max?: number; body?: Buffer; payload?: string } = {},
  ) =>
    slot(async () => {
      // Every call here may safely be repeated.
      for (let n = 1; ; n++) {
        let failure: StorageError;
        try {
          const a = await once(method, key, o.query ?? {}, o.max ?? 16 * 1024, o.body, o.payload);
          if (a.status < 300) return a;
          const code = tag(a.body.toString(), 'Code') ?? '';
          if (a.status === 404 && code !== 'NoSuchBucket' && key && method !== 'PUT') return null;
          const what = `S3 answered ${a.status}${code ? ` ${code}` : ''} to ${method} ${key || '/'}`;
          if (!AGAIN.has(a.status)) throw new StorageError(what);
          failure = new StorageError(what);
        } catch (e) {
          if (!(e instanceof Passing)) throw e;
          failure = e;
        }
        if (n >= limits.tries) throw failure;
        await new Promise((r) =>
          setTimeout(r, limits.pauseMs * 3 ** (n - 1) * (0.5 + Math.random())),
        );
      }
    });

  const page = async (prefix: string, most: number, after?: string) => {
    const a = await call('GET', '', {
      max: limits.listBytes,
      query: {
        'list-type': '2',
        prefix: c.prefix + prefix,
        'max-keys': String(most),
        ...(after ? { 'continuation-token': after } : {}),
      },
    });
    const xml = a!.body.toString();
    if (!xml.includes('<ListBucketResult')) throw new StorageError('S3 sent no listing');
    const objects: S3Object[] = [];
    for (const [, item] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = unxml(tag(item, 'Key') ?? '');
      if (!key.startsWith(c.prefix)) continue;
      objects.push({
        key: key.slice(c.prefix.length),
        size: Number(tag(item, 'Size')),
        modified: Date.parse(tag(item, 'LastModified') ?? ''),
      });
    }
    const more = tag(xml, 'IsTruncated') === 'true';
    const next = more ? unxml(tag(xml, 'NextContinuationToken') ?? '') : '';
    if (more && (!next || next === after)) throw new StorageError('S3 cut a listing short');
    return { objects, next };
  };

  return {
    async get(key: string, max = limits.objectBytes): Promise<Buffer | null> {
      return (await call('GET', key, { max }))?.body ?? null;
    },
    /** `hash` is the SHA-256 of `data` in hex, which S3 checks. */
    async put(key: string, data: Buffer, hash = sha256(data)) {
      await call('PUT', key, { body: data, payload: hash });
    },
    /** A presigned address that fetches `key` for `seconds`, answered as `type`. */
    link(key: string, seconds: number, type: string, now = new Date()): string {
      const path = pathOf(key);
      const query = presign(
        base.host,
        path,
        { 'response-content-type': type },
        c.credentials,
        c.region,
        's3',
        seconds,
        now,
        'UNSIGNED-PAYLOAD',
      );
      return `${base.origin}${path}?${query}`;
    },
    async delete(key: string) {
      await call('DELETE', key);
    },
    async *list(prefix = ''): AsyncGenerator<S3Object> {
      let after = '';
      do {
        const { objects, next } = await page(prefix, limits.page, after);
        yield* objects;
        after = next;
      } while (after);
    },
    check: async () => void (await page('', 1)),
    close: () => agent.destroy(),
  };
}
export type S3Client = ReturnType<typeof s3Client>;

// Keeps the caches of two clients in one process apart.
let clients = 0;

export function s3Backend(c: S3Config, limits: Limits = BUDGET.s3): Backend {
  const s3 = s3Client(c, limits);
  const id = `s3:${++clients}/${c.bucket}/${c.prefix}`;
  const cacheKey = (path: string) => id + path;
  const fetch = async (path: string, hash: string) => {
    const data = await s3.get(path);
    if (data && sha256(data) !== hash) throw new StorageError(`S3 object ${path} is damaged`);
    return data;
  };
  return {
    parallel: limits.calls,
    async write(path, data, hash) {
      if (data.length > limits.objectBytes)
        throw new Error(`A file of ${data.length} bytes is too large to store`);
      await s3.put(path, data, hash);
    },
    read: (path, hash) => cachedFile(cacheKey(path), () => fetch(path, hash)),
    async file(path, hash) {
      const data = await cachedFile(cacheKey(path), () => fetch(path, hash));
      if (!data) return null;
      return {
        path: cacheKey(path),
        size: data.length,
        immutable: true,
        load: async () => {
          const again = await fetch(path, hash);
          if (!again) throw new StorageError(`S3 object ${path} is gone`);
          return again;
        },
      };
    },
    // Read whole, within the size limit, so that it is verified and holds no connection.
    async open(path, hash) {
      const data = await fetch(path, hash);
      return data && Readable.from([data]);
    },
    link: s3.link,
    cacheKey,
    remove: (path) => s3.delete(path),
    async *list(folder) {
      for await (const o of s3.list(folder ? `${folder}/` : '')) {
        const at = parsePath(o.key);
        if (at) yield { ...at, size: o.size, modified: o.modified };
      }
    },
    check: s3.check,
    close: s3.close,
  };
}
