// Starts a throwaway server for feature tests.
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Actor } from 'zolvery/platform';
import type { Executor } from 'zolvery/runtime';
import { createApp, type Feature, type Overrides } from './app';
import type { Catalog } from './catalog';
import { loadConfig } from './config';
import type { StoreOptions } from './db/store';
import { testStore } from './db/teststore';
import { inProcess } from './queue';
import routes from './routes';
import { DB_FILE } from './store';

const empty: Catalog = {
  list: async () => [],
  get: async () => null,
  rules: async () => null,
  frame: async () => null,
  icon: async () => null,
};

export async function testServer(
  features: Feature[],
  o: Overrides & {
    executor?: Executor;
    actor?: Actor;
    env?: NodeJS.ProcessEnv;
    /** Keeps data and the database in this folder, which outlives the server. */
    dataDir?: string;
    /** Options for the store, such as `onQuery` to count statements. */
    db?: StoreOptions;
  } = {},
) {
  const dir = o.dataDir ?? (await mkdtemp(join(tmpdir(), 'zolvery-')));
  const config = loadConfig({ ZOLVERY_DEV: '1', DATA_DIR: dir, ...o.env }, dir);
  const executor = o.executor ?? { run: () => Promise.reject(new Error('No executor')) };
  const made = await createApp(config, [routes, ...features], {
    store:
      o.store ??
      (o.placement
        ? undefined
        : await testStore(o.dataDir ? join(dir, DB_FILE) : ':memory:', o.db)),
    placement: o.placement,
    catalog: o.catalog ?? empty,
    limitClients: o.limitClients,
    spawn: o.spawn ?? (() => inProcess(executor)),
  });
  if (o.actor) made.app.identify = () => o.actor!;
  await new Promise<void>((r) => made.server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(made.server.address() as AddressInfo).port}`;
  return {
    ...made,
    url,
    async call(path: string, body?: unknown, headers: Record<string, string> = {}) {
      const res = await fetch(url + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, body: (await res.json()) as any };
    },
    async close() {
      await made.close();
      if (!o.dataDir) await rm(dir, { recursive: true, force: true });
    },
  };
}
