// A full server with paid plans on. The shared test server keeps them off.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type APIRequestContext, expect } from '@playwright/test';
import type { Plan } from 'zolvery/platform';

/** Settings for `billingServer` that configure paid plans. */
export const planConfig = (plans: object) => ({
  ZOLVERY_CONFIG: JSON.stringify({ 'zolvery-plans': plans }),
});

export async function billingServer(env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'billing-'));
  const probe = createServer();
  await new Promise<void>((ok) => probe.listen(0, '127.0.0.1', ok));
  const { port } = probe.address() as AddressInfo;
  await new Promise((ok) => probe.close(ok));
  const url = `http://127.0.0.1:${port}`;
  const launch = (more: Record<string, string>) =>
    spawn(process.execPath, ['dist/server.mjs'], {
      stdio: ['ignore', 'ignore', 'inherit'],
      env: {
        PATH: process.env.PATH,
        PORT: String(port),
        HOST: '127.0.0.1',
        ORIGIN: url,
        DATA_DIR: dir,
        ZOLVERY_DEV: '1',
        ZOLVERY_MODERATOR: 'e2e-mod@example.test',
        ZOLVERY_FLAGS: 'zolvery-billing',
        ...env,
        ...more,
      },
    });
  let server = launch({});
  const stop = async () => {
    if (server.exitCode === null) {
      const gone = new Promise((ok) => server.once('exit', ok));
      server.kill();
      await gone;
    }
  };
  const close = async () => {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  };
  const ready = async () => {
    try {
      await expect
        .poll(
          () =>
            fetch(`${url}/health`).then(
              (r) => r.ok,
              () => false,
            ),
          { timeout: 20_000 },
        )
        .toBe(true);
    } catch (e) {
      await close();
      throw e;
    }
  };
  await ready();
  return {
    url,
    close,
    /** Starts again on the same data with other settings. */
    async restart(more: Record<string, string>) {
      await stop();
      server = launch(more);
      await ready();
    },
    /** Sets the plan of whoever `api` is signed in as. */
    async subscribe(api: APIRequestContext, plan: Plan = 'pro') {
      const r = await api.post(`${url}/api/dev/plan`, { data: { plan } });
      expect(r.ok()).toBe(true);
    },
  };
}
