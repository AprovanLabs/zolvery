import { type AwsCredentials, awsCredentials, presign } from '../aws';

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
  const credentials = awsCredentials(env);
  if (!credentials)
    throw new Error('ZOLVERY_DB=dsql needs AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY');
  return {
    kind,
    endpoint,
    region,
    user: user || 'zolvery',
    schema: schema || 'zolvery',
    credentials,
  };
}

/** The password for one new connection to DSQL, good for 15 minutes. */
export function dsqlToken(c: DsqlConfig, now = new Date()): string {
  const Action = c.user === 'admin' ? 'DbConnectAdmin' : 'DbConnect';
  return `${c.endpoint}/?${presign(c.endpoint, '/', { Action }, c.credentials, c.region, 'dsql', 900, now)}`;
}
