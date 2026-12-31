import { createHash, createHmac } from 'node:crypto';

export interface AwsCredentials {
  keyId: string;
  secret: string;
  token?: string;
}

export interface DsqlConfig {
  endpoint: string;
  region: string;
  user: string;
  schema: string;
  credentials: AwsCredentials;
}

export type DbConfig = { kind: 'sqlite' } | ({ kind: 'dsql' } & DsqlConfig);

/** Reads which database the environment selects. */
export function dbConfig(env: NodeJS.ProcessEnv): DbConfig {
  const kind = env.ZOLVERY_DB?.trim() || 'sqlite';
  const endpoint = env.ZOLVERY_DSQL_ENDPOINT?.trim();
  const user = env.ZOLVERY_DSQL_USER?.trim();
  const schema = env.ZOLVERY_DSQL_SCHEMA?.trim();
  if (kind === 'sqlite') {
    if (endpoint || user || schema) throw new Error('ZOLVERY_DSQL_* settings need ZOLVERY_DB=dsql');
    return { kind };
  }
  if (kind !== 'dsql') throw new Error('ZOLVERY_DB must be sqlite or dsql');
  const region = /^[a-z0-9]+\.dsql(?:-[a-z0-9]+)?\.([a-z0-9-]+)\.on\.aws$/.exec(
    endpoint ?? '',
  )?.[1];
  if (!endpoint || !region)
    throw new Error('ZOLVERY_DSQL_ENDPOINT must look like <id>.dsql.<region>.on.aws');
  for (const [name, v] of [
    ['ZOLVERY_DSQL_USER', user],
    ['ZOLVERY_DSQL_SCHEMA', schema],
  ])
    if (v && !/^[a-z_][a-z0-9_]{0,62}$/.test(v))
      throw new Error(`${name} must be a lowercase identifier`);
  const keyId = env.AWS_ACCESS_KEY_ID?.trim();
  const secret = env.AWS_SECRET_ACCESS_KEY?.trim();
  const token = env.AWS_SESSION_TOKEN?.trim();
  if (!keyId || !secret)
    throw new Error('ZOLVERY_DB=dsql needs AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY');
  return {
    kind,
    endpoint,
    region,
    user: user || 'zolvery',
    schema: schema || 'zolvery',
    credentials: { keyId, secret, ...(token ? { token } : {}) },
  };
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const hmac = (key: string | Buffer, s: string) => createHmac('sha256', key).update(s).digest();
const encode = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** A presigned GET as a query string, signature last. */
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
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = stamp.slice(0, 8);
  const scope = `${day}/${region}/${service}/aws4_request`;
  const all: Record<string, string> = {
    ...query,
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${keyId}/${scope}`,
    'X-Amz-Date': stamp,
    'X-Amz-Expires': String(seconds),
    ...(token ? { 'X-Amz-Security-Token': token } : {}),
    'X-Amz-SignedHeaders': 'host',
  };
  const q = Object.keys(all)
    .sort()
    .map((k) => `${encode(k)}=${encode(all[k])}`)
    .join('&');
  const canonical = ['GET', path, q, `host:${host}\n`, 'host', payload].join('\n');
  const key = [day, region, service, 'aws4_request'].reduce<string | Buffer>(hmac, `AWS4${secret}`);
  const signature = hmac(key, ['AWS4-HMAC-SHA256', stamp, scope, sha256(canonical)].join('\n'));
  return `${q}&X-Amz-Signature=${signature.toString('hex')}`;
}

/** The password for one new connection to DSQL, good for 15 minutes. */
export function dsqlToken(c: DsqlConfig, now = new Date()): string {
  const Action = c.user === 'admin' ? 'DbConnectAdmin' : 'DbConnect';
  return `${c.endpoint}/?${presign(c.endpoint, '/', { Action }, c.credentials, c.region, 'dsql', 900, now)}`;
}
