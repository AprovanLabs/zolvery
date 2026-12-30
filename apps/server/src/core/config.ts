import { resolve } from 'node:path';

/** Resource budget for a container of about 200 MB on a shared host. */
export const BUDGET = {
  /** Open sockets, including WebSockets. */
  connections: 200,
  /** Requests being handled at once. */
  inFlight: 64,
  bodyBytes: 256 * 1024,
  requestMs: 15_000,
  sqliteCacheKb: 8 * 1024,
  /** Shared copies of immutable files being served. */
  fileCacheBytes: 8 * 1024 * 1024,
  rules: {
    /** Rules run one at a time in a single worker. */
    queue: 64,
    waitMs: 5_000,
    /** Wall-clock backstop; the sandbox's own budget normally stops a run first. */
    killMs: 5_000,
    ticks: 2000,
    memoryBytes: 24 * 1024 * 1024,
    workerHeapMb: 32,
    /** The worker exits after this long idle. */
    idleMs: 60_000,
  },
};

export interface Config {
  port: number;
  host: string;
  /** Where the database and blobs live. */
  dataDir: string;
  /** Build output: web/, games/, and worker files. */
  distDir: string;
  /** Public origin of the app, such as https://zolvery.com. */
  origin: string;
  /** Separate origin for frames, if any. */
  frameOrigin: string | null;
  /** Enables the fake issuer. Never in production. */
  dev: boolean;
  env: NodeJS.ProcessEnv;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, distDir = 'dist'): Config {
  const port = Number(env.PORT ?? 3700);
  const dev = env.ZOLVERY_DEV === '1';
  if (dev && env.NODE_ENV === 'production')
    throw new Error('ZOLVERY_DEV cannot be set in production');
  return {
    port,
    host: env.HOST ?? (dev ? '127.0.0.1' : '0.0.0.0'),
    dataDir: resolve(env.DATA_DIR ?? '.data'),
    distDir: resolve(distDir),
    origin: new URL(env.ORIGIN ?? `http://localhost:${port}`).origin,
    frameOrigin: env.FRAME_ORIGIN ? new URL(env.FRAME_ORIGIN).origin : null,
    dev,
    env,
  };
}
