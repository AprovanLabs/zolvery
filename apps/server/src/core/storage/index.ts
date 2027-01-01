// Chooses where stored files live.
import { awsCredentials } from '../aws';
import { type Storage, storageOver } from './blobs';
import { localBackend } from './local';
import { type S3Config, s3Backend } from './s3';

export * from './blobs';
export { isPartialBlob } from './local';

/** The bucket `ZOLVERY_STORAGE` selects, or null for local files. */
export function s3ConfigOf(env: NodeJS.ProcessEnv): S3Config | null {
  const kind = env.ZOLVERY_STORAGE?.trim() || 'local';
  const bucket = env.ZOLVERY_S3_BUCKET?.trim() ?? '';
  const region = env.ZOLVERY_S3_REGION?.trim() ?? '';
  const prefix = (env.ZOLVERY_S3_PREFIX?.trim() ?? '').replace(/^\/+|\/+$/g, '');
  const endpoint = env.ZOLVERY_S3_ENDPOINT?.trim() ?? '';
  if (kind === 'local') {
    if (bucket || region || prefix || endpoint)
      throw new Error('ZOLVERY_S3_* settings need ZOLVERY_STORAGE=s3');
    return null;
  }
  if (kind !== 's3') throw new Error('ZOLVERY_STORAGE must be local or s3');
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket))
    throw new Error('ZOLVERY_S3_BUCKET must be a bucket name without dots');
  if (!/^[a-z0-9-]{1,40}$/.test(region))
    throw new Error('ZOLVERY_S3_REGION must be a region such as us-east-2');
  if (prefix && !/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/.test(prefix))
    throw new Error('ZOLVERY_S3_PREFIX may hold only letters, digits, -, _ and /');
  if (endpoint) {
    const url = URL.parse(endpoint);
    if (!url || !/^https?:$/.test(url.protocol) || url.search || url.username)
      throw new Error('ZOLVERY_S3_ENDPOINT must be an http(s) address');
  }
  const credentials = awsCredentials(env);
  if (!credentials)
    throw new Error('ZOLVERY_STORAGE=s3 needs AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY');
  return {
    bucket,
    region,
    prefix: prefix && `${prefix}/`,
    endpoint: endpoint || null,
    credentials,
  };
}

/** Files in folders inside `dir`. */
export const diskStorage = (dir: string, retryMs?: number): Storage =>
  storageOver(localBackend(dir), dir, retryMs);

/** The storage `env` selects. `dataDir` holds local files and the backup lock. */
export function openStorage(env: NodeJS.ProcessEnv, dataDir: string): Storage {
  return storageAt(s3ConfigOf(env), dataDir);
}

/** Files in the bucket `s3`, or inside `dataDir` without one. */
export const storageAt = (s3: S3Config | null, dataDir: string): Storage =>
  s3 ? storageOver(s3Backend(s3), dataDir) : diskStorage(dataDir);
