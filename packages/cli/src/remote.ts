// Credentials and calls to a Zolvery server.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { CliError } from './folder';

export interface Credentials {
  server: string;
  token: string;
}

const file = (env: NodeJS.ProcessEnv) =>
  join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'zolvery', 'credentials.json');

/** Normalizes a server address. Tokens travel only over HTTPS or to this machine. */
export function serverOf(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new CliError(`"${raw}" is not a server address`);
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))
    throw new CliError('The server address must start with https://');
  return url.origin;
}

export async function loadCredentials(env: NodeJS.ProcessEnv): Promise<Credentials | null> {
  if (env.ZOLVERY_TOKEN) {
    if (!env.ZOLVERY_SERVER) throw new CliError('Set ZOLVERY_SERVER along with ZOLVERY_TOKEN');
    return { server: serverOf(env.ZOLVERY_SERVER), token: env.ZOLVERY_TOKEN };
  }
  const text = await readFile(file(env), 'utf8').catch(() => null);
  return text ? JSON.parse(text) : null;
}

export async function saveCredentials(env: NodeJS.ProcessEnv, c: Credentials | null) {
  const path = file(env);
  if (!c) return rm(path, { force: true });
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await rm(path, { force: true });
  await writeFile(path, JSON.stringify(c), { mode: 0o600 });
}

export class RemoteError extends CliError {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type Remote = <T>(path: string, body?: unknown) => Promise<T>;

export function remote({ server, token }: Credentials): Remote {
  return async (path, body) => {
    for (let tries = 0; ; tries++) {
      let res: Response;
      try {
        res = await fetch(`${server}/api${path}`, {
          method: body === undefined ? 'GET' : 'POST',
          redirect: 'error',
          headers: {
            authorization: `Bearer ${token}`,
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch {
        throw new CliError(`Can't reach ${server}`);
      }
      if (res.status === 503 && tries < 3) {
        await new Promise((r) => setTimeout(r, 1500 * (tries + 1)));
        continue;
      }
      const data: any = await res.json().catch(() => null);
      if (!res.ok)
        throw new RemoteError(res.status, data?.error ?? `${server} answered ${res.status}`);
      return data;
    }
  };
}
