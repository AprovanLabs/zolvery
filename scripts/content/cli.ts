import { resolve } from 'node:path';
import { creditOf, stored } from '../puzzles/facts/bank';
import { exportContent } from './export';
import { contentFolder } from './folder';

const USAGE = `Usage: pnpm export-content <backup.tar.gz> [options] [--yes]
  --out <dir>               Private folder. Default: $ZOLVERY_CONTENT or ~/zolvery-content
  --game <id>               Also copy this editor game. Repeat for more.
  --approve <game>:<day>    Sample a hand-uploaded day, or <game>:all. Repeat for more.
  --skip <game>             Leave this game out of the public sample.
  --private                 Write no public sample.`;

const VALUED = ['out', 'game', 'approve', 'skip'];
const FLAGS = ['yes', 'private', 'help'];

export async function main(args: string[]) {
  const opts: Record<string, string[]> = { out: [], game: [], approve: [], skip: [] };
  const flags = new Set<string>();
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') continue;
    const m = /^--([a-z]+)(?:=(.*))?$/.exec(a);
    if (!m) {
      rest.push(a);
      continue;
    }
    const [, name, inline] = m;
    if (FLAGS.includes(name) && inline === undefined) flags.add(name);
    else if (VALUED.includes(name)) {
      // Game ids may begin with a dash.
      const v = inline ?? args[++i];
      if (!v) throw new Error(`--${name} needs a value`);
      opts[name].push(v);
    } else throw new Error(`Unknown option ${a}\n${USAGE}`);
  }
  if (flags.has('help')) return console.log(USAGE);
  if (rest.length !== 1) throw new Error(USAGE);

  let credits: Map<string, string> | undefined;
  await exportContent({
    archive: resolve(rest[0]),
    folder: contentFolder(opts.out.at(-1)),
    games: resolve('games'),
    datasets: flags.has('private') ? null : resolve('datasets'),
    take: opts.game,
    approve: opts.approve,
    skip: opts.skip,
    credit: (id) => {
      credits ??= new Map(stored().map((f) => [f.id, `${creditOf(f)} (${f.license})`]));
      return credits.get(id);
    },
    write: flags.has('yes'),
  });
}
