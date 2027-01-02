// Tries a code generator as the server will run it: pnpm puzzles <slug> --supply [--count N]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { buildKit, packGame, readData, readGame, stopCompiler } from 'zolvery/compile';
import { LISTING_FILE } from 'zolvery/platform';
import { type Json, loaderOf, newSeed } from 'zolvery/runtime';
import { BUDGET } from '../apps/server/src/core/config';
import { requestProblem } from '../apps/server/src/generate/config';
import { checkers } from './game-checks';
import { bundleMaker, dayAfter, openForCheck, optsIn, tryMaker } from './makers';

const slug = process.argv[2];
const at = process.argv.indexOf('--count');
const count = at < 0 ? 3 : Number(process.argv[at + 1]);
if (!(Number.isInteger(count) && count > 0)) throw new Error('--count takes a number');
if (!optsIn(await readFile(`scripts/puzzles/${slug}.ts`, 'utf8'))) {
  console.error(`scripts/puzzles/${slug}.ts has no \`export const supply = {...}\``);
  process.exit(1);
}

const dir = resolve('node_modules/.cache/zolvery/makers');
await mkdir(dir, { recursive: true });
const file = join(dir, `${slug}.mjs`);
await writeFile(file, await bundleMaker(slug));

const rules = (await checkers())();
let failed = 0;
try {
  const source = await readGame(join('games', slug));
  delete source[LISTING_FILE];
  const data = readData(join('games', slug));
  const g = await packGame(source, await buildKit(resolve('packages/kit/src')), rules, { data });
  await stopCompiler();
  const bad = requestProblem(g.manifest);
  if (bad) throw new Error(bad);
  const play = rules.rules(g.rules, loaderOf(data));
  let maker = await openForCheck(file, 1);
  const made: Json[] = [];
  try {
    for (let i = 0; i < count; i++) {
      const day = dayAfter(i, maker.info);
      const before = await maker.spent();
      try {
        const c = await tryMaker(maker, play, g.manifest, day, made, newSeed());
        made.unshift(c);
        made.length = Math.min(made.length, BUDGET.generate.recent);
        const text = typeof c === 'string' ? c : JSON.stringify(c);
        console.log(`${day}: ${Math.round((await maker.spent()) - before)} ms CPU`);
        console.log(`  ${text.length > 300 ? `${text.slice(0, 300)}…` : text}`);
      } catch (e) {
        failed++;
        console.error(`${day}: failed. ${(e as Error).message}`);
        await maker.close();
        maker = await openForCheck(file, 1);
        await maker.know(made);
      }
    }
  } finally {
    await maker.close();
  }
} finally {
  rules.close();
  await stopCompiler();
}
console.log(`${count - failed} of ${count} passed. Nothing written.`);
if (failed) process.exitCode = 1;
