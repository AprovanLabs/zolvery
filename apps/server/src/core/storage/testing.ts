// A stand-in for S3 that runs inside tests.
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { canonicalQuery, presign, sha256, sign } from '../aws';
import type { S3Config } from './s3';

export async function all<T>(items: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const i of items) out.push(i);
  return out;
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export async function fakeS3(page = 1000) {
  const credentials = { keyId: 'test-key', secret: 'test-secret', token: 'test/token+=' };
  const objects = new Map<string, { data: Buffer; at: Date }>();
  const fake = {
    objects,
    calls: [] as string[],
    /** Answers this status instead, or drops the connection with 0. */
    fail: null as number | null,
    /** How many more calls fail. */
    failures: Infinity,
  };

  const dateOf = (stamp: string) => {
    const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(stamp);
    return m && new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`);
  };
  const presigned = (req: IncomingMessage, url: URL) => {
    const q = Object.fromEntries(url.searchParams);
    const at = dateOf(q['X-Amz-Date'] ?? '');
    const seconds = Number(q['X-Amz-Expires']);
    if (!at || req.method !== 'GET' || Date.now() > at.getTime() + seconds * 1000) return false;
    const extra = Object.fromEntries(Object.entries(q).filter(([k]) => !k.startsWith('X-Amz-')));
    const host = String(req.headers.host);
    const again = presign(
      host,
      url.pathname,
      extra,
      credentials,
      'us-east-2',
      's3',
      seconds,
      at,
      'UNSIGNED-PAYLOAD',
    );
    return req.url === `${url.pathname}?${again}`;
  };

  const genuine = (req: IncomingMessage, url: URL, body: Buffer) => {
    if (url.searchParams.has('X-Amz-Signature')) return presigned(req, url);
    const auth = req.headers.authorization ?? '';
    const names = /SignedHeaders=([^,]+)/.exec(auth)?.[1].split(';') ?? [];
    const stamp = String(req.headers['x-amz-date'] ?? '');
    const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(stamp);
    if (!m || req.headers['x-amz-content-sha256'] !== sha256(body)) return false;
    const headers = Object.fromEntries(names.map((n) => [n, String(req.headers[n])]));
    const again = sign(
      {
        method: req.method!,
        path: url.pathname,
        query: canonicalQuery(Object.fromEntries(url.searchParams)),
        headers,
        payload: sha256(body),
      },
      credentials,
      'us-east-2',
      's3',
      new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`),
    );
    return again.authorization === auth;
  };

  const server = createServer(async (req, res) => {
    const body = Buffer.concat(await all<Buffer>(req));
    const url = new URL(req.url!, 'http://s3');
    const error = (status: number, code: string) =>
      res.writeHead(status).end(`<Error><Code>${code}</Code></Error>`);
    fake.calls.push(`${req.method} ${url.pathname}`);
    if (fake.fail !== null && fake.failures-- > 0) {
      if (fake.fail === 0) return void req.socket.destroy();
      return void error(fake.fail, 'Injected');
    }
    if (!genuine(req, url, body)) return void error(403, 'SignatureDoesNotMatch');
    const [, bucket, ...rest] = decodeURIComponent(url.pathname).split('/');
    if (bucket !== 'test-bucket') return void error(404, 'NoSuchBucket');
    const key = rest.join('/');
    if (!key) {
      const q = url.searchParams;
      const most = Math.min(page, Number(q.get('max-keys') ?? 1000));
      const after = q.get('continuation-token') ?? '';
      const keys = [...objects.keys()]
        .filter((k) => k.startsWith(q.get('prefix') ?? '') && k > after)
        .sort();
      const shown = keys.slice(0, most);
      const more = keys.length > most;
      return void res.end(
        `<ListBucketResult><IsTruncated>${more}</IsTruncated>${shown
          .map((k) => {
            const o = objects.get(k)!;
            return `<Contents><Key>${xml(k)}</Key><LastModified>${o.at.toISOString()}</LastModified><Size>${o.data.length}</Size></Contents>`;
          })
          .join(
            '',
          )}${more ? `<NextContinuationToken>${xml(shown.at(-1)!)}</NextContinuationToken>` : ''}</ListBucketResult>`,
      );
    }
    if (req.method === 'PUT') {
      objects.set(key, { data: body, at: new Date() });
      return void res.end();
    }
    if (req.method === 'DELETE') {
      objects.delete(key);
      return void res.writeHead(204).end();
    }
    const o = objects.get(key);
    if (!o) return void error(404, 'NoSuchKey');
    const type = url.searchParams.get('response-content-type');
    res
      .writeHead(200, {
        'content-length': o.data.length,
        ...(type ? { 'content-type': type } : {}),
      })
      .end(o.data);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const config: S3Config = {
    bucket: 'test-bucket',
    region: 'us-east-2',
    prefix: 'some/prefix/',
    endpoint,
    credentials,
  };
  return Object.assign(fake, {
    config,
    env: {
      ZOLVERY_STORAGE: 's3',
      ZOLVERY_S3_BUCKET: config.bucket,
      ZOLVERY_S3_REGION: config.region,
      ZOLVERY_S3_PREFIX: 'some/prefix',
      ZOLVERY_S3_ENDPOINT: endpoint,
      AWS_ACCESS_KEY_ID: credentials.keyId,
      AWS_SECRET_ACCESS_KEY: credentials.secret,
      AWS_SESSION_TOKEN: credentials.token,
    },
    close() {
      server.closeAllConnections();
      return new Promise((r) => server.close(r));
    },
  });
}
