// AWS credentials and Signature Version 4, without the AWS SDK.
import { createHash, createHmac } from 'node:crypto';

export interface AwsCredentials {
  keyId: string;
  secret: string;
  /** Present for temporary credentials. */
  token?: string;
}

/** The credentials in the standard AWS variables, or null when none are set. */
export function awsCredentials(env: NodeJS.ProcessEnv): AwsCredentials | null {
  const keyId = env.AWS_ACCESS_KEY_ID?.trim();
  const secret = env.AWS_SECRET_ACCESS_KEY?.trim();
  const token = env.AWS_SESSION_TOKEN?.trim();
  if (!keyId && !secret) return null;
  if (!keyId || !secret) throw new Error('Set both AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY');
  return { keyId, secret, ...(token ? { token } : {}) };
}

export const sha256 = (data: string | Uint8Array) =>
  createHash('sha256').update(data).digest('hex');
const hmac = (key: string | Buffer, data: string) =>
  createHmac('sha256', key).update(data).digest();

/** Percent-encoding as Signature Version 4 wants it. */
export const uriEncode = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** A query string in the order and encoding that is signed. */
export const canonicalQuery = (query: Record<string, string>) =>
  Object.entries(query)
    .map(([k, v]) => [uriEncode(k), uriEncode(v)])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

export interface Signed {
  method: string;
  /** Already encoded. */
  path: string;
  /** From `canonicalQuery()`. */
  query: string;
  /** Every header to sign, with lowercase names. Must hold `host`. */
  headers: Record<string, string>;
  /** SHA-256 of the body, in hex. */
  payload: string;
}

const ALGORITHM = 'AWS4-HMAC-SHA256';

/** The time of a signature and the scope it is good for. */
function when(now: Date, region: string, service: string) {
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = stamp.slice(0, 8);
  return { stamp, day, scope: `${day}/${region}/${service}/aws4_request` };
}

function signature(
  req: Signed,
  secret: string,
  region: string,
  service: string,
  { stamp, day, scope }: ReturnType<typeof when>,
) {
  const names = Object.keys(req.headers).sort();
  const signed = names.join(';');
  const canonical = [
    req.method,
    req.path,
    req.query,
    names.map((n) => `${n}:${req.headers[n].trim()}\n`).join(''),
    signed,
    req.payload,
  ].join('\n');
  const key = [day, region, service, 'aws4_request'].reduce<string | Buffer>(hmac, `AWS4${secret}`);
  const value = hmac(key, [ALGORITHM, stamp, scope, sha256(canonical)].join('\n'));
  return { signed, value: value.toString('hex') };
}

/** The headers to send with a request, signed for `service` in `region`. */
export function sign(
  req: Signed,
  { keyId, secret, token }: AwsCredentials,
  region: string,
  service: string,
  now = new Date(),
): Record<string, string> {
  const at = when(now, region, service);
  const headers: Record<string, string> = {
    ...req.headers,
    'x-amz-date': at.stamp,
    ...(token ? { 'x-amz-security-token': token } : {}),
  };
  const { signed, value } = signature({ ...req, headers }, secret, region, service, at);
  headers.authorization = `${ALGORITHM} Credential=${keyId}/${at.scope}, SignedHeaders=${signed}, Signature=${value}`;
  return headers;
}

/** The query string of a GET signed in advance, good for `seconds`. The signature comes last. */
export function presign(
  host: string,
  path: string,
  query: Record<string, string>,
  { keyId, secret, token }: AwsCredentials,
  region: string,
  service: string,
  seconds: number,
  now = new Date(),
  payload = sha256(''),
): string {
  const at = when(now, region, service);
  const q = canonicalQuery({
    ...query,
    'X-Amz-Algorithm': ALGORITHM,
    'X-Amz-Credential': `${keyId}/${at.scope}`,
    'X-Amz-Date': at.stamp,
    'X-Amz-Expires': String(seconds),
    ...(token ? { 'X-Amz-Security-Token': token } : {}),
    'X-Amz-SignedHeaders': 'host',
  });
  const req = { method: 'GET', path, query: q, headers: { host }, payload };
  return `${q}&X-Amz-Signature=${signature(req, secret, region, service, at).value}`;
}
