// Chooses the browser tests a change needs. Anything this can't place runs them all.
// Node runs this file directly, before dependencies are installed.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Specs that look across the whole catalog, so any change to a game can break them. */
export const CATALOG = ['discovery', 'home', 'play', 'server'];

/** Changed files no browser test can notice. */
const UNSEEN = [
  /^docs\//,
  /^\.agents\//,
  /^marketing\//,
  /^[^/]+\.md$/,
  /^LICENSE$/,
  /^(apps|deploy)\/(.+\/)?README\.md$/,
  /\.test\.tsx?$/,
  // Generators write into `games/`, where their output shows up as a change. The
  // build tries those the server runs.
  /^scripts\/puzzles(\/|\.mjs$)/,
  // Only its own spec runs it.
  /^scripts\/seed-review-account\.mjs$/,
  /^apps\/android\//,
  /^apps\/ios\//,
];

export interface Tree {
  /** Slugs of the games present. */
  games: string[];
  /** Source of each file in `e2e/`, by file name. */
  e2e: Record<string, string>;
  /** Display name of a game, when known. */
  title?: (slug: string) => string | null;
  /** Whether shared code outside `games/` and `e2e/` uses this game's files. */
  shared?: (slug: string) => boolean;
}

export type Selection = { all: true; why: string } | { all: false; specs: string[]; why: string };

const SPEC = /^([a-z0-9-]+)\.spec\.ts$/;
const all = (why: string): Selection => ({ all: true, why });
const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether source names a game by its slug, in a string or a path. */
export const names = (source: string, slug: string) =>
  new RegExp(`['"\`/]${literal(slug)}(?=['"\`/?#])`).test(source);

export function select(changed: string[], tree: Tree): Selection {
  if (!changed.length) return all('no changed files found');
  const games = new Set(tree.games);
  const specs = Object.keys(tree.e2e).filter((f) => SPEC.test(f));
  const helpers = Object.keys(tree.e2e).filter((f) => !SPEC.test(f));
  const odd = helpers.find((f) => /\.(spec|test)\./.test(f));
  if (odd) return all(`e2e/${odd} has an unexpected name`);
  const chosen = new Set<string>();
  const touched = new Set<string>();

  const using = (test: (source: string) => boolean) => specs.filter((f) => test(tree.e2e[f]));

  for (const file of changed) {
    const game = /^games\/([^/]+)\//.exec(file)?.[1];
    if (game) {
      if (/\.test\.tsx?$/.test(file)) continue;
      if (!games.has(game)) return all(`${game} was removed`);
      touched.add(game);
      continue;
    }
    const spec = /^e2e\/(.+)$/.exec(file)?.[1];
    if (spec) {
      if (!SPEC.test(spec)) return all(`${file} is shared by browser tests`);
      const stem = spec.replace(/\.ts$/, '');
      if (Object.values(tree.e2e).some((s) => s.includes(`./${stem}`)))
        return all(`${file} is shared by browser tests`);
      if (spec in tree.e2e) chosen.add(spec);
      continue;
    }
    if (!UNSEEN.some((r) => r.test(file))) return all(`${file} may affect any test`);
    // A test may read a file that is otherwise unseen.
    const reads = (s: string) => s.includes(file) || s.includes(file.replace(/\.tsx?$/, ''));
    if (helpers.some((f) => reads(tree.e2e[f]))) return all(`e2e helpers read ${file}`);
    for (const f of using(reads)) chosen.add(f);
  }

  for (const game of touched) {
    if (tree.shared?.(game)) return all(`shared code uses ${game}`);
    if (helpers.some((f) => names(tree.e2e[f], game))) return all(`e2e helpers use ${game}`);
    const own = `${game}.spec.ts`;
    const covering = using((s) => names(s, game));
    if (own in tree.e2e && !covering.includes(own)) covering.push(own);
    if (!covering.length) return all(`no browser test covers ${game}`);
    for (const f of covering) chosen.add(f);
    const title = tree.title?.(game);
    if (title) {
      const said = new RegExp(`(^|[^\\w])${literal(title)}($|[^\\w])`);
      for (const f of using((s) => said.test(s))) chosen.add(f);
    }
  }
  if (touched.size)
    for (const c of CATALOG) {
      const f = `${c}.spec.ts`;
      if (!(f in tree.e2e)) return all(`${f} is missing`);
      chosen.add(f);
    }
  const list = [...chosen].sort();
  return {
    all: false,
    specs: list,
    why: list.length ? `${list.length} of ${specs.length} spec files` : 'nothing to test',
  };
}

/** The most spec files one job takes before the selection is split. */
export const PER_JOB = 30;

/** How many of `jobs` jobs run `selection`. */
export const jobsFor = (selection: Selection, jobs: number) =>
  selection.all ? jobs : Math.min(jobs, Math.ceil(selection.specs.length / PER_JOB));

const git = (...args: string[]) =>
  execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

function grep(...args: string[]) {
  try {
    return git('grep', ...args);
  } catch (e) {
    // `git grep` exits with 1 when nothing matches.
    if ((e as { status?: number }).status === 1) return '';
    throw e;
  }
}

const NAME = /\bname:\s*(['"])(.+?)\1/;

/** Guesses a game's display name from its source. */
export function titleIn(files: Record<string, string>) {
  const sources = Object.entries(files)
    .filter(([f]) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
    .sort(([a], [b]) => Number(b.startsWith('game.')) - Number(a.startsWith('game.')))
    .map(([, s]) => s);
  for (const s of sources) {
    const at = s.search(/defineGame\s*[<(]/);
    const m = at < 0 ? null : NAME.exec(s.slice(at));
    if (m) return m[2];
  }
  for (const s of sources) {
    const m = /^\s+name:\s*(['"])([A-Z].+?)\1/m.exec(s);
    if (m) return m[2];
  }
  return null;
}

export function readTree(): Tree {
  const games = readdirSync('games', { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const e2e: Record<string, string> = {};
  for (const f of readdirSync('e2e')) e2e[f] = readFileSync(`e2e/${f}`, 'utf8');
  let outside: string | undefined;
  return {
    games,
    e2e,
    title(slug) {
      const dir = `games/${slug}`;
      const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f));
      return titleIn(
        Object.fromEntries(files.map((f) => [f, readFileSync(`${dir}/${f}`, 'utf8')])),
      );
    },
    shared(slug) {
      outside ??= [
        grep(
          '-h',
          '-E',
          'games/[a-z0-9-]+/',
          '--',
          'apps/server',
          'apps/web',
          'packages',
          'scripts',
          ':!scripts/puzzles',
          ':!scripts/puzzles.mjs',
          ':!*.md',
          ':!*.test.ts',
          ':!*.test.tsx',
        ),
        // One game importing another's files.
        grep('-h', '-E', `from ['"][.][.]/`, '--', 'games', ':!*.test.ts', ':!*.test.tsx').replace(
          /(?:\.\.\/)+/g,
          'games/',
        ),
      ].join('\n');
      return outside.includes(`games/${slug}/`);
    },
  };
}

/** The Playwright arguments that run `selection` in job `job` of `jobs`, or `skip`. */
export function argsFor(selection: Selection, job: number, jobs: number, list: string) {
  const used = jobsFor(selection, jobs);
  if (job > used) return 'skip';
  if (selection.all) return `--shard=${job}/${jobs}`;
  return `--test-list=${list} --shard=${job}/${used}`;
}

function choose(base: string): Selection {
  if (!base) return all('this run tests everything');
  try {
    const changed = git('diff', '--name-only', '--no-renames', '-z', base, 'HEAD');
    return select(changed.split('\0').filter(Boolean), readTree());
  } catch (e) {
    return all(`selection failed: ${(e as Error).message}`);
  }
}

// `node scripts/select-e2e.ts <base> <job> <jobs> <list>` prints the Playwright
// arguments for one job, or `skip`. An empty base runs the full suite.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [base, job, jobs, list] = process.argv.slice(2);
  const selection = choose(base);
  if (!selection.all) writeFileSync(list, `${selection.specs.join('\n')}\n`);
  console.error(
    selection.all ? `Every browser test: ${selection.why}` : `Chosen: ${selection.why}`,
  );
  if (!selection.all) console.error(selection.specs.join(' '));
  console.log(argsFor(selection, Number(job), Number(jobs), list));
}
