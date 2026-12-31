import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { TEMPLATES, templateFor } from 'zolvery/maker';
import {
  type Actor,
  type CheckReport,
  can,
  type Draft,
  guessName,
  type MakerGame,
  needsPlaythrough,
  needsTerms,
  type PublishResult,
  type ReviewState,
  restartedBoards,
  restartNote,
  type Saved,
  type SourceFiles,
  type SubmitResult,
  submitPath,
  TERMS_PATH,
  TOKEN_PREFIX,
} from 'zolvery/platform';
import { buildLocally, checkLocally, startDev, type Tools, traceLocally } from './dev';
import {
  CliError,
  type Link,
  readFolder,
  readLink,
  readSource,
  sameFiles,
  writeFolder,
  writeLink,
  writeTypes,
} from './folder';
import {
  loadCredentials,
  type Remote,
  RemoteError,
  remote,
  saveCredentials,
  serverOf,
} from './remote';

export interface Io {
  cwd: string;
  env: NodeJS.ProcessEnv;
  tools: Tools;
  out(line: string): void;
  err(line: string): void;
  /** Reads a secret without echoing it. */
  secret(prompt: string): Promise<string>;
  open(url: string): void;
  /** Resolves when the user stops a long-running command. */
  stopped(): Promise<void>;
}

const HELP = `zolvery: make Zolvery games from a local folder

  zolvery new <folder> [--template ${TEMPLATES.map((t) => t.id).join('|')}]
                          Start a game
  zolvery dev [folder] [--port 3800] [--no-open]
                          Open the editor on a local folder
  zolvery test [folder] [--submit] [--json]
                          Run the publish checks, or with --submit the review checks
  zolvery push [folder] [--game <id>] [--force] [--yes]
                          Save the folder as a draft on Zolvery
      --publish [--note <text>] [--reset]
                          Also publish it privately. --reset starts leaderboards fresh
      --submit [--note <text>] [--reset]
                          Also submit it for review and public listing
  zolvery pull [id] [folder] [--force]
                          Copy a draft from Zolvery
  zolvery list            List your games on Zolvery
  zolvery login --server <url>
                          Save an API token created on the My games page
  zolvery logout          Forget the saved token

push only shows what it would do unless you add --yes.
Set ZOLVERY_SERVER and ZOLVERY_TOKEN to skip login.`;

const OPTIONS = {
  help: { type: 'boolean', short: 'h' },
  template: { type: 'string' },
  port: { type: 'string' },
  'no-open': { type: 'boolean' },
  json: { type: 'boolean' },
  game: { type: 'string' },
  force: { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  publish: { type: 'boolean' },
  submit: { type: 'boolean' },
  note: { type: 'string' },
  reset: { type: 'boolean' },
  server: { type: 'string' },
} as const;

const MARK = { pass: '✓', warn: '!', fail: '✗', skip: '-' };

export function formatReport(r: CheckReport): string {
  const lines = r.checks.map(
    (c) => `${MARK[c.status]} ${c.title}${c.detail ? `: ${c.detail}` : ''}`,
  );
  for (const p of r.problems) {
    const at = p.file ? `${p.file}${p.line ? `:${p.line}:${(p.column ?? 0) + 1}` : ''}: ` : '';
    lines.push(`  ${at}${p.message}`);
  }
  return lines.join('\n');
}

function changes(before: SourceFiles, after: SourceFiles) {
  const out: string[] = [];
  for (const k of Object.keys(after).sort()) {
    if (!Object.hasOwn(before, k)) out.push(`  + ${k}`);
    else if (!sameFiles({ [k]: before[k] }, { [k]: after[k] })) out.push(`  ~ ${k}`);
  }
  for (const k of Object.keys(before).sort()) if (!Object.hasOwn(after, k)) out.push(`  - ${k}`);
  return out;
}

const at = (id: string) => `/maker/games/${encodeURIComponent(id)}`;

async function addTypes(io: Io, dir: string) {
  const text = await readFile(join(io.tools.dist, 'types.json'), 'utf8').catch(() => null);
  if (text) await writeTypes(dir, JSON.parse(text));
}

async function empty(dir: string) {
  const list = await readdir(dir).catch(() => []);
  if (list.some((f) => !f.startsWith('.'))) throw new CliError(`${dir} is not empty`);
}

/** Runs one command and returns its exit code. */
export async function main(argv: string[], io: Io): Promise<number> {
  try {
    return await run(argv, io);
  } catch (e) {
    if (e instanceof CliError || String((e as any)?.code).startsWith('ERR_PARSE_ARGS')) {
      io.err((e as Error).message);
      return 1;
    }
    throw e;
  }
}

/** Game ids are base64url and may begin with a dash. No option is that long. */
const DASHED_ID = /^-[\w-]{11}$/;

async function run(argv: string[], io: Io): Promise<number> {
  const dashed = argv[0] === 'pull' ? argv.find((a) => DASHED_ID.test(a)) : undefined;
  const { values: o, positionals } = parseArgs({
    args: dashed ? argv.map((a) => (a === dashed ? 'id' : a)) : argv,
    options: OPTIONS,
    allowPositionals: true,
  });
  const [command, ...args] = positionals;
  const dir = resolve(io.cwd, args[0] ?? '.');
  const { out } = io;

  const connect = async (): Promise<{ server: string; call: Remote }> => {
    const c = await loadCredentials(io.env);
    if (!c) throw new CliError('Log in first with `zolvery login --server <url>`');
    return { server: c.server, call: remote(c) };
  };
  const linked = async (folder: string, server: string): Promise<Link | null> => {
    const l = await readLink(folder);
    return l?.server === server ? l : null;
  };
  const source = async () => {
    const f = await readSource(dir);
    if (f.skipped.length && !o.json) io.err(`Left out: ${f.skipped.join(', ')}`);
    return f.files;
  };
  const report = (r: CheckReport) => {
    out(o.json ? JSON.stringify(r, null, 2) : formatReport(r));
    return r.ok ? 0 : 1;
  };

  if (o.help || !command || command === 'help') {
    out(HELP);
    return 0;
  }

  switch (command) {
    case 'new': {
      if (!args[0]) throw new CliError('Name a folder: zolvery new my-game');
      const t = templateFor(o.template ?? 'dice');
      if (!t) throw new CliError(`Choose a template: ${TEMPLATES.map((x) => x.id).join(', ')}`);
      await empty(dir);
      await writeFolder(dir, {}, t.files);
      await addTypes(io, dir);
      out(`Created ${args[0]}. Run \`zolvery dev ${args[0]}\` to play it.`);
      return 0;
    }

    case 'dev': {
      const port = Number(o.port ?? 3800);
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new CliError('Bad port');
      await source();
      if (!existsSync(join(io.tools.dist, 'web', 'index.html')))
        throw new CliError('The editor is not built. Run `pnpm build` first.');
      await addTypes(io, dir);
      const dev = await startDev(dir, io.tools, port).catch((e) => {
        if (e.code === 'EADDRINUSE') throw new CliError(`Port ${port} is in use. Try --port.`);
        throw e;
      });
      out(`Editing ${dir} at ${dev.url}\nPress Ctrl+C to stop.`);
      if (!o['no-open']) io.open(dev.url);
      await io.stopped();
      await dev.close();
      return 0;
    }

    case 'test':
      return report(
        o.submit
          ? (await buildLocally(io.tools, await source(), { known: false })).report
          : await checkLocally(io.tools, await source()),
      );

    case 'login': {
      const raw = o.server ?? io.env.ZOLVERY_SERVER;
      if (!raw) throw new CliError('Give the server: zolvery login --server https://…');
      const server = serverOf(raw);
      out(`Create a token at ${server}/make/tokens`);
      const token = (await io.secret('Token: ')).trim();
      if (!token.startsWith(TOKEN_PREFIX)) throw new CliError("That isn't a Zolvery token");
      const me = await remote({ server, token })<Actor>('/maker/me');
      await saveCredentials(io.env, { server, token });
      out(`Logged in to ${server} as ${me.name}.`);
      return 0;
    }

    case 'logout':
      await saveCredentials(io.env, null);
      out('Forgot the saved token. Revoke it on Zolvery to end it for good.');
      return 0;

    case 'list': {
      const { call } = await connect();
      const games = await call<MakerGame[]>('/maker/games');
      if (o.json) out(JSON.stringify(games, null, 2));
      else if (!games.length) out('No games yet.');
      else
        for (const g of games) {
          const where =
            g.listed === undefined
              ? ''
              : g.unlisted
                ? ' unlisted'
                : g.listed
                  ? ' listed'
                  : ' private';
          out(`${g.id}  ${g.name}  ${g.live ? `v${g.live}${where} /play/${g.slug}` : 'draft'}`);
        }
      return 0;
    }

    case 'pull': {
      const { server, call } = await connect();
      const folder = resolve(io.cwd, args[1] ?? '.');
      const link = await linked(folder, server);
      const id = dashed ?? args[0] ?? link?.id;
      if (!id) throw new CliError('Give a game id. `zolvery list` shows them.');
      const draft = await call<Draft>(at(id));
      const here = existsSync(folder) ? (await readFolder(folder)).files : {};
      const diff = changes(here, draft.files);
      if (Object.keys(here).length && diff.length && !o.force)
        throw new CliError(
          `Pulling would change local files:\n${diff.join('\n')}\nAdd --force to replace them.`,
        );
      await writeFolder(folder, here, draft.files);
      await writeLink(folder, { server, id: draft.id, seq: draft.seq });
      await addTypes(io, folder);
      out(`Pulled ${draft.name} into ${folder}.`);
      return 0;
    }

    case 'push': {
      const { server, call } = await connect();
      const files = await source();
      if (o.publish && o.submit) throw new CliError('Choose either --publish or --submit');
      const action = o.submit ? 'game.submit' : o.publish ? 'game.publish' : null;
      if (o.reset && !action) throw new CliError('--reset goes with --publish or --submit');
      const me = await call<Actor>('/maker/me');
      if (action && needsTerms(me, action, { ownerId: me.id }))
        throw new CliError(`Accept the terms of use at ${server}${TERMS_PATH}, then try again.`);
      if (action && !can(me, action, { ownerId: me.id }))
        throw new CliError('This token can only save drafts. Create one that may publish.');

      const link = await linked(dir, server);
      const id = o.game ?? link?.id;
      let draft: Draft | null = null;
      if (id) {
        draft = await call<Draft>(at(id)).catch((e) => {
          if (e instanceof RemoteError && e.status === 404)
            throw new CliError(
              `Game ${id} is not on ${server}. Remove .zolvery/link.json to start a new one.`,
            );
          throw e;
        });
      }
      const diff = changes(draft?.files ?? {}, files);
      const known = draft && link?.id === draft.id && link.seq === draft.seq;
      if (draft && diff.length && !known && !o.force)
        throw new CliError(
          `The draft on ${server} has changes this folder hasn't seen:\n${diff.join('\n')}\n` +
            'Run `zolvery pull` to get them, or add --force to overwrite them.',
        );

      const name = guessName(files) ?? draft?.name ?? 'this game';
      const willPublish = !!o.publish && (!!diff.length || !!draft?.changed || !draft || !!o.reset);
      if (willPublish && draft?.listed)
        throw new CliError('This game is listed, so updates need review. Use --submit.');
      if (o.submit && draft) {
        const state = await call<ReviewState>(`${at(draft.id)}/review`);
        if (state.latest?.status === 'open' && state.latest.kind === 'game')
          throw new CliError(
            `Version ${state.latest.number} is already waiting for review. Withdraw it at ${server}/make/${draft.id} to submit another.`,
          );
        if (state.current && !diff.length) {
          await writeLink(dir, { server, id: draft.id, seq: draft.seq });
          out(`Version ${state.number} is already listed.`);
          return 0;
        }
      }
      if (draft && !diff.length && !willPublish && !o.submit) {
        await writeLink(dir, { server, id: draft.id, seq: draft.seq });
        out('Nothing to push.');
        return 0;
      }

      if (!o.yes) {
        const built = await buildLocally(
          io.tools,
          files,
          o.submit ? { known: false, remix: !!draft?.parent } : undefined,
        );
        const code = report(built.report);
        out(
          draft ? `Would update ${draft.name} on ${server}` : `Would create ${name} on ${server}`,
        );
        for (const d of diff) out(d);
        if (willPublish)
          out(`Would publish it${o.reset && draft?.live ? ' and reset its leaderboards' : ''}.`);
        if (o.submit) {
          out(
            `Would submit it for review${o.reset && draft?.listed ? ' and reset its leaderboards once approved' : ''}.`,
          );
          if (built.game && needsPlaythrough(built.game.manifest))
            out('Without an earlier playthrough that still works, you finish in the browser.');
        }
        if ((willPublish || (o.submit && draft?.listed)) && !o.reset && draft?.boards && built.game)
          for (const b of restartedBoards(draft.boards, built.game.manifest.boards))
            out(restartNote(b));
        out(code ? 'Fix these problems first.' : 'Dry run. Add --yes to push.');
        return code;
      }

      let seq: number;
      if (!draft) {
        draft = await call<Draft>('/maker/games', { files });
        seq = draft.seq;
      } else if (diff.length) {
        seq = (await call<Saved>(at(draft.id), { seq: draft.seq, files })).seq;
      } else seq = draft.seq;
      await writeLink(dir, { server, id: draft.id, seq });
      out(`Saved draft: ${server}/make/${draft.id}`);
      if (o.submit) {
        const r = await call<SubmitResult>(`${at(draft.id)}/submit`, {
          seq,
          note: o.note,
          reset: !!o.reset,
        });
        const code = report(r.report);
        if (r.ok)
          out(`Submitted version ${r.submission.number} for review: ${server}/make/${draft.id}`);
        else if (r.playthrough)
          out(`Play one full match and submit it at ${server}${submitPath(draft.id)}`);
        return code;
      }
      if (!willPublish) {
        if (o.publish) out('Nothing has changed since the live version.');
        return 0;
      }
      const trace = await traceLocally(io.tools, files);
      if (trace) await call('/replay/traces', trace);
      const r = await call<PublishResult>(`${at(draft.id)}/publish`, {
        seq,
        note: o.note,
        reset: !!o.reset,
      });
      const code = report(r.report);
      if (r.ok) {
        out(`Published version ${r.version.number}: ${server}/play/${r.slug}`);
        if (r.version.approved === false)
          out(
            `It's private. Invite players at ${server}/make/${draft.id}, or use --submit to list it publicly.`,
          );
        if (r.version.reset) out('Its leaderboards started fresh.');
        for (const b of r.restarted ?? []) out(restartNote(b, true));
      }
      return code;
    }

    default:
      throw new CliError(`Unknown command "${command}". Run \`zolvery help\`.`);
  }
}
