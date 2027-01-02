// Bundles capture code and specs into WORK/build, and records missing takes.
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { KIT, REPO, WORK, dir, json } from './env.mjs';
import { runs } from './runs.mjs';

const B = `${WORK}/build`;
export const gameSpecs = () => readdirSync(`${KIT}/specs/games`).filter((f) => f.endsWith('.ts')).map((f) => f.slice(0, -3)).sort();
export const sets = () => readdirSync(`${KIT}/specs`).filter((d) => d !== 'games' && statSync(`${KIT}/specs/${d}`).isDirectory()).sort();

const setFiles = () => sets().flatMap((s) => readdirSync(`${KIT}/specs/${s}`).filter((f) => f.endsWith('.ts')).map((f) => `${s}/${f.slice(0, -3)}`));
/** Single-game videos kept in other sets, such as watch-games/<slug>. Their file exports a video by default. */
export const setVideos = () => setFiles().filter((id) => /^export default /m.test(readFileSync(`${KIT}/specs/${id}.ts`, 'utf8')));

const specFile = (slug) => `${KIT}/specs/games/${slug}.ts`;
/** Game specs this run loads, and why others could not load. */
let only = [];
const broken = {};

function specsModule() {
  const games = only.filter((g) => !broken[g]);
  const ids = setFiles(), files = ids.map((id) => `${KIT}/specs/${id}.ts`);
  return [
    ...games.map((g, i) => `import g${i} from ${JSON.stringify(`${KIT}/specs/games/${g}.ts`)};`),
    ...files.map((f, i) => `import * as f${i} from ${JSON.stringify(f)};`),
    `export const specs = {${games.map((g, i) => `${JSON.stringify(g)}: g${i}`).join(',')}};`,
    `export const sets = [${files.map((_, i) => `f${i}.takes ?? {}`).join(',')}];`,
    `export const videos = {${ids.map((id, i) => `${JSON.stringify(id)}: f${i}.default`).join(',')}};`,
  ].join('\n');
}

let built;
/** Bundles once per run with only these game specs, each checked alone so one broken spec stops only itself. */
export const bundle = (games = []) => (built ??= (async () => {
  dir(B);
  rmSync(`${WORK}/node_modules`, { force: true, recursive: false });
  symlinkSync(`${REPO}/node_modules`, `${WORK}/node_modules`, 'dir');
  const { build } = createRequire(`${REPO}/package.json`)('esbuild');
  const plugin = { name: 'paths', setup(b) {
    b.onResolve({ filter: /^repo\// }, (a) => b.resolve('./' + a.path.slice(5), { resolveDir: REPO, kind: a.kind }));
    b.onResolve({ filter: /^kit$/ }, () => ({ path: `${KIT}/capture/index.ts` }));
    b.onResolve({ filter: /^specs$/ }, () => ({ path: 'specs', namespace: 'specs' }));
    b.onLoad({ filter: /.*/, namespace: 'specs' }, () => ({ contents: specsModule(), resolveDir: KIT, loader: 'ts' }));
  } };
  const common = { bundle: true, nodePaths: [`${REPO}/node_modules`], plugins: [plugin], logLevel: 'error', jsx: 'automatic',
    loader: { '.txt': 'text', '.css': 'empty', '.svg': 'text', '.woff2': 'empty', '.mp3': 'empty' }, define: { 'process.env.NODE_ENV': '"production"', __KIT__: JSON.stringify(KIT) } };
  only = gameSpecs().filter((g) => games.includes(g));
  await Promise.all(only.map((g) => build({ ...common, entryPoints: [specFile(g)], write: false, format: 'esm', platform: 'node', packages: 'external', external: ['kit'], logLevel: 'silent' })
      .catch((e) => { broken[g] = `specs/games/${g}.ts: ${e.errors?.map((x) => `${x.location ? `line ${x.location.line}: ` : ''}${x.text}`).join('; ') ?? e.message}`; })));
  const tools = readdirSync(`${KIT}/tools`).filter((f) => f.endsWith('.ts'));
  await Promise.all([
    build({ ...common, entryPoints: [`${KIT}/capture/host.ts`], outfile: `${B}/host.js`, format: 'iife', platform: 'browser' }),
    build({ ...common, stdin: { contents: "import { roomAround } from './apps/web/src/app/room'; window.__room = roomAround;", resolveDir: REPO }, outfile: `${B}/room.js`, format: 'iife', platform: 'browser' }),
    build({ ...common, entryPoints: { run: `${KIT}/capture/run.ts`, pack: `${KIT}/capture/pack.ts`, ...Object.fromEntries(tools.map((f) => [`tool-${f.slice(0, -3)}`, `${KIT}/tools/${f}`])) },
      outdir: B, outExtension: { '.js': '.mjs' }, format: 'esm', platform: 'node', external: ['@playwright/test', 'playwright', 'playwright-core', 'esbuild', '@aprovan/rules-sandbox/host'],
      banner: { js: "import {createRequire as __cr} from 'module';const require=__cr(import.meta.url);" } }),
  ]);
})());

/** Runs a bundle. A stuck capture is stopped after `limit` seconds so it can't stall a batch. */
export const node = (name, args, limit = 0) => new Promise((ok) => spawn(process.execPath, [`${B}/${name}.mjs`, ...args], { stdio: 'inherit', ...(limit ? { timeout: limit * 1000, killSignal: 'SIGKILL' } : {}) }).on('close', (c) => ok(c ?? 1)));

/** Compiles games from recorded AI runs when they or the kit changed. */
export async function pack() {
  const all = runs();
  if (!Object.keys(all).length) return;
  const stamp = createHash('sha1').update(JSON.stringify(all)).update(String(statSync(`${REPO}/dist/kit.json`).mtimeMs)).digest('hex');
  const f = `${WORK}/games/stamp`;
  if (existsSync(f) && readFileSync(f, 'utf8') === stamp) return;
  await bundle();
  console.log('Compiling games from recorded AI runs…');
  if (await node('pack', [])) throw new Error('Could not compile the recorded AI games');
  writeFileSync(f, stamp);
}

/** Which capture makes each take or still, and the plans for single-game videos. */
export async function index(slugs = []) {
  await bundle(slugs);
  const ok = slugs.filter((s) => !broken[s]);
  if (await node('run', ['index', ...ok])) throw new Error('Could not read the capture specs');
  const ix = json(`${B}/index.json`);
  for (const s of slugs) if (broken[s]) ix.plans[s] = { error: broken[s] };
  return ix;
}

export const cached = (name) => existsSync(`${WORK}/takes/${name}/meta.json`) || existsSync(`${WORK}/stills/${name}.png`);

/** Runs fn over a list, `jobs` at a time, and returns the items that failed. */
export async function each(list, jobs, fn) {
  const q = [...list], failed = [];
  await Promise.all(Array.from({ length: Math.min(jobs, q.length) }, async () => {
    while (q.length) {
      const x = q.shift();
      try { if (await fn(x)) failed.push(x); } catch (e) { console.error(x, 'FAILED', e.stack ?? e.message); failed.push(x); }
    }
  }));
  return failed;
}

/** Records whatever in `names` isn't cached. Returns the names that are still missing. */
export async function capture(names, ix, { jobs = 3, force = false } = {}) {
  // Imported device captures refresh themselves when their file changes.
  // A single-game take goes stale when the code that records it changes.
  const stale = (n) => ix.stamps?.[n] && cached(n) && json(`${WORK}/takes/${n}/meta.json`).stamp !== ix.stamps[n];
  const want = [...new Set(names)].filter((n) => (force && !n.startsWith('device-')) || !cached(n) || stale(n));
  const unknown = want.filter((n) => !ix.makes[n]);
  if (unknown.length) throw new Error(`No capture script makes: ${unknown.join(', ')}`);
  const ids = [...new Set(want.map((n) => ix.makes[n]))];
  if (!ids.length) return [];
  if (ids.some((id) => !id.includes('.'))) await pack();
  console.log(`Recording ${ids.length} capture${ids.length > 1 ? 's' : ''}: ${ids.join(' ')}`);
  const limit = +(process.env.MARKETING_LIMIT ?? 900);
  const inApp = ids.filter((id) => ix.app.includes(id));
  const [bad, appBad] = await Promise.all([
    each(ids.filter((id) => !ix.app.includes(id)), jobs, (id) => node('run', [id], limit)),
    inApp.length ? node('run', inApp, limit * inApp.length) : 0,
  ]);
  return want.filter((n) => !cached(n) || ((bad.includes(ix.makes[n]) || (appBad && inApp.includes(ix.makes[n])))));
}
