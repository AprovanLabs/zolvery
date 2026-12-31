// Serves the editor over a local folder, answering the same maker API as the server.
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { KitBuild } from 'zolvery/compile';
import {
  checkGame,
  decodeSource,
  localCrossCheck,
  previewGame,
  type ScanOptions,
  TEST_TICKS,
  traceUpload,
} from 'zolvery/maker';
import {
  type Actor,
  type Draft,
  GUEST,
  guessName,
  type PreviewResult,
  type SaveDraft,
  type Saved,
  type SourceFiles,
  sourceProblem,
  type TraceUpload,
} from 'zolvery/platform';
import type { Executor } from 'zolvery/runtime';
import { createApp, defineFeature } from '../../../apps/server/src/core/app';
import { BUDGET, loadConfig } from '../../../apps/server/src/core/config';
import { fileBody, HttpError, Reply } from '../../../apps/server/src/core/http';
import { inProcess } from '../../../apps/server/src/core/queue';
import routes from '../../../apps/server/src/core/routes';
import { diskStorage } from '../../../apps/server/src/core/storage';
import { openStore } from '../../../apps/server/src/core/store';
import { openPreviews } from '../../../apps/server/src/publish/catalog';
import { readFolder, readSource, sameFiles, writeFolder } from './folder';

export interface Tools {
  /** Build output holding `web/`, `kit.json`, and `types.json`. */
  dist: string;
  kit(): Promise<KitBuild>;
  executor(): Promise<Executor>;
}

export const buildLocally = async (tools: Tools, files: SourceFiles, scan?: ScanOptions) => {
  const executor = await tools.executor();
  return checkGame(decodeSource(files), await tools.kit(), executor, {
    testExecutor: { run: (p, a) => executor.run(p, a, { ticks: TEST_TICKS }) },
    frameBytes: BUDGET.compile.frameBytes,
    extra: [localCrossCheck(executor)],
    ...(scan && { scan: { ticks: BUDGET.rules.ticks, ms: BUDGET.review.scanMs, ...scan } }),
  });
};
export const checkLocally = async (tools: Tools, files: SourceFiles) =>
  (await buildLocally(tools, files)).report;

/** The sample run a server compares with its own replay of a real-time game. */
export async function traceLocally(tools: Tools, files: SourceFiles): Promise<TraceUpload | null> {
  if (!Object.values(files).some((f) => typeof f === 'string' && f.includes('realtime')))
    return null;
  const game = await previewGame(decodeSource(files), await tools.kit(), await tools.executor());
  return 'ok' in game ? null : traceUpload(game);
}

const ME: Actor = { id: 'local', name: 'You', maker: true, moderator: false };

export async function startDev(dir: string, tools: Tools, port: number) {
  let files = (await readSource(dir)).files;
  let seq = 1;
  let updatedAt = Date.now();
  let name = guessName(files) ?? basename(dir);

  const adopt = (next: SourceFiles) => {
    files = next;
    seq++;
    updatedAt = Date.now();
    name = guessName(files) ?? name;
  };
  const sync = async () => {
    // An editor elsewhere may be midway through writing.
    const now = await readFolder(dir).catch(() => null);
    if (now && !sameFiles(now.files, files)) adopt(now.files);
  };
  const draft = (): Draft => ({
    id: 'local',
    name,
    ownerId: ME.id!,
    slug: null,
    icon: null,
    hidden: false,
    updatedAt,
    live: null,
    changed: true,
    parent: null,
    seq,
    files,
    local: true,
  });

  const data = await mkdtemp(join(tmpdir(), 'zolvery-dev-'));
  const previews = await openPreviews(
    diskStorage(data).folder('previews'),
    BUDGET.compile.previews,
  );
  const [kit, executor] = await Promise.all([tools.kit(), tools.executor()]);
  const hosts = new Set<string>();

  // One request at a time touches the folder.
  let turn: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = turn.then(work);
    turn = next.catch(() => {});
    return next;
  };

  const local = defineFeature({
    name: 'local',
    setup(app) {
      // Checking the Host header keeps other sites out through DNS rebinding.
      app.identify = (req) => (hosts.has(req.headers.host ?? '') ? ME : GUEST);
      const allow = 'game.create' as const;
      const at = '/api/maker/games/local';
      app.route('GET /', () => new Reply('', { location: '/make/local' }, 302));
      app.route('GET /make', () => new Reply('', { location: '/make/local' }, 302));
      app.route('GET /api/maker/me', () => ME, { allow });
      app.route('GET /api/maker/games', () => [draft()], { allow });
      app.route(
        'GET /api/maker/types',
        async () => {
          const body = await fileBody(join(tools.dist, 'types.json'), false);
          if (!body) throw new HttpError(404, 'Not found');
          return new Reply(body, { 'content-type': 'application/json' });
        },
        { allow },
      );
      app.route(
        `GET ${at}`,
        () =>
          serial(async () => {
            await sync();
            return draft();
          }),
        { allow },
      );
      app.route(
        `POST ${at}`,
        async (ctx) => {
          const body = await ctx.body<SaveDraft>();
          const bad = sourceProblem(body?.files);
          if (bad) throw new HttpError(400, bad);
          return serial(async (): Promise<Saved> => {
            await sync();
            if (body.seq !== seq)
              throw new HttpError(409, 'The files on disk changed. Reload to see them.');
            await writeFolder(dir, files, body.files);
            adopt(body.files);
            return { seq, updatedAt, changed: true };
          });
        },
        { allow, bodyBytes: BUDGET.compile.bodyBytes },
      );
      app.route(
        `POST ${at}/preview`,
        async (): Promise<PreviewResult> => {
          const bad = sourceProblem(files);
          if (bad) return { ok: false, problems: [{ message: bad }] };
          const built = await previewGame(decodeSource(files), kit, executor);
          if ('ok' in built) return built;
          await previews.put(built.frame.hash, built.frame.html, built.frame.headers);
          return {
            ok: true,
            manifest: built.manifest,
            frame: `/f/${built.frame.hash}`,
            rules: built.rules,
          };
        },
        { allow },
      );
      app.route(`POST ${at}/check`, () => checkLocally(tools, files), { allow });
      app.route(`GET ${at}/versions`, () => [], { allow });
    },
  });

  const config = loadConfig({ DATA_DIR: data, ORIGIN: 'http://127.0.0.1' }, tools.dist);
  const made = await createApp(config, [routes, local], {
    store: openStore(':memory:'),
    catalog: {
      list: async () => [],
      get: async () => null,
      rules: async () => null,
      frame: previews.get,
      icon: async () => null,
    },
    spawn: () => inProcess(executor),
  });
  const close = async () => {
    await made.close();
    await rm(data, { recursive: true, force: true });
  };
  try {
    await new Promise<void>((ok, no) => {
      made.server.once('error', no);
      made.server.listen(port, '127.0.0.1', ok);
    });
  } catch (e) {
    await close();
    throw e;
  }
  const bound = (made.server.address() as AddressInfo).port;
  hosts.add(`127.0.0.1:${bound}`).add(`localhost:${bound}`);
  config.origin = `http://127.0.0.1:${bound}`;
  return { url: `${config.origin}/make/local`, close };
}
