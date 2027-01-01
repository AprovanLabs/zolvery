// Code generators the build shipped, each run in a worker of its own for as
// long as one request needs it.
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { Json } from 'zolvery/runtime';
import { BUDGET } from '../core/config';
import {
  createMaker,
  infoOf,
  type Made,
  type Maker,
  type MakerInfo,
  type MakerLimits,
  type MakerSource,
} from './maker';
import type { FromMaker, MakerData, ToMaker } from './maker-worker';

/** Where the build puts `<slug>.mjs` for each code generator, and `index.json`. */
export const MAKERS_DIR = 'makers';
export const MAKERS_INDEX = 'index.json';

export interface MakerHost extends MakerInfo {
  open(): Promise<Maker>;
}
export type Makers = Record<string, MakerHost>;

const R = BUDGET.requests;
export const MAKER_LIMITS: MakerLimits = {
  draws: R.draws,
  attempts: R.attempts,
  chars: BUDGET.generate.contentChars,
};

/** The generator failed at one instance and can make another. */
export class Refused extends Error {}

/** The server has too little memory to spare for a generator now. */
export class Crowded extends Error {}

export interface WorkerLimits {
  cpuMs: number;
  wallMs: number;
  heapMb: number;
  sliceMs: number;
  rest: number;
  stopBytes: number;
}

/** Memory the server holds that the system can't drop, which is what a container's limit counts. */
function held(): number {
  try {
    const anon = /^RssAnon:\s+(\d+)/m.exec(readFileSync('/proc/self/status', 'utf8'));
    if (anon) return Number(anon[1]) * 1024;
  } catch {}
  return process.memoryUsage.rss();
}

const ms = (u: NodeJS.CpuUsage) => (u.user + u.system) / 1000;

/** Starts the generator bundled at `file`. */
export async function openWorker(
  file: string,
  limits: Partial<WorkerLimits> = {},
): Promise<Maker & { info: MakerInfo }> {
  const L: WorkerLimits = { ...R, ...limits };
  const data: MakerData = {
    limits: MAKER_LIMITS,
    sliceMs: L.sliceMs,
    rest: L.rest,
    heapMb: L.heapMb,
  };
  const w = new Worker(pathToFileURL(file), {
    workerData: data,
    // Generators get none of the server's settings or secrets.
    env: {},
    argv: [],
    stdout: true,
    stderr: true,
    resourceLimits: { maxOldGenerationSizeMb: L.heapMb, maxYoungGenerationSizeMb: 8 },
  });
  w.stdout.resume();
  w.stderr.resume();

  let spent = 0;
  let dead: Error | null = null;
  let waiting: ((m: FromMaker | Error) => void) | null = null;
  const gone = new Promise<void>((ok) => w.once('exit', () => ok()));
  const end = (e: Error) => {
    dead ??= e;
    void w.terminate();
    waiting?.(dead);
  };
  // A worker that ends itself says why first.
  let said: string | null = null;
  w.on('message', (m: FromMaker) => {
    said = 'error' in m ? m.error : null;
    waiting?.(m);
  });
  w.on('error', (e: Error & { code?: string }) =>
    end(
      new Error(
        e.code === 'ERR_WORKER_OUT_OF_MEMORY'
          ? `The generator used more than ${L.heapMb} MB`
          : e.message,
      ),
    ),
  );
  w.on('exit', () => end(new Error(said ?? 'The generator stopped')));

  const used = async () => {
    try {
      spent = ms(await w.cpuUsage());
    } catch {}
    return spent;
  };

  const answer = async <T>(send?: ToMaker): Promise<T> => {
    if (dead) throw dead;
    const from = spent;
    const began = Date.now();
    let watch: NodeJS.Timeout | undefined;
    try {
      const got = new Promise<FromMaker | Error>((ok) => {
        waiting = ok;
      });
      const late = () => end(new Error(`The generator took longer than ${L.cpuMs / 1000} seconds`));
      watch = setInterval(() => {
        if (held() > L.stopBytes)
          end(new Crowded('The server is short of memory'));
        else if (Date.now() - began > L.wallMs) late();
        else
          void used().then((u) => {
            if (u - from > L.cpuMs && waiting) late();
          });
      }, 100);
      if (send) w.postMessage(send);
      const m = await got;
      if (m instanceof Error) throw m;
      await used();
      if ('error' in m) throw dead ? new Error(m.error) : new Refused(m.error);
      return m.ok as T;
    } finally {
      clearInterval(watch);
      waiting = null;
    }
  };

  const info = await answer<MakerInfo>();
  return {
    info,
    know: async (list: readonly Json[]) => {
      if (list.length) await answer({ know: list as unknown[] });
    },
    make: (make) => answer<Made>({ make }),
    spent: used,
    close: async () => {
      end(new Error('The generator was closed'));
      await gone;
    },
  };
}

/** The code generators in a build, or none. Nothing is loaded until one opens. */
export async function loadMakers(dist: string): Promise<Makers> {
  const dir = join(dist, MAKERS_DIR);
  let index: Record<string, MakerInfo>;
  try {
    index = JSON.parse(await readFile(join(dir, MAKERS_INDEX), 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw e;
  }
  return Object.fromEntries(
    Object.entries(index).map(([slug, info]) => [
      slug,
      {
        ...info,
        open: async () => {
          if (held() > R.startBytes)
            throw new Crowded('The server is short of memory');
          return openWorker(join(dir, `${slug}.mjs`));
        },
      },
    ]),
  );
}

/** A generator run in this thread, for tests. */
export const localMaker = (source: MakerSource): MakerHost => ({
  ...infoOf(source.supply),
  open: async () => {
    const m = createMaker(source, MAKER_LIMITS);
    return {
      ...m,
      make: (ask) =>
        m.make(ask).catch((e) => {
          throw new Refused(String(e?.message ?? e));
        }),
    };
  },
});
